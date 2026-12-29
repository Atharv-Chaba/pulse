// Taking things back. Each message is compared with the state before it, so any change it made
// can be reversed, however it was made. Also remembers what "it" means next.
import type { ChatMessage, State } from '@/store/types';
import { actions, currentId, getState, workoutOf } from '@/store';
import { dayKey } from './dates';
import { ask, Entry, foodNames, isMeal, list } from './say';

/** What the last message was about, when that isn't an entry on a card. */
export type Focus = { kind: 'water'; ml: number; date: string } | { kind: 'weight'; date: string } | { kind: 'goal'; key: keyof State['goals'] } | null;
/** `cards`: made by the message. `open`: made or changed by it, so "yes" and "it" mean these. */
type Step = { back: () => boolean; cards: string[]; open: string[]; lost: Entry[] };

let account: string | null | undefined;
let steps: Step[] = [];
let focus: Focus = null;
/** Whether the very last message changed anything, and what it said. */
/** Cards whose save was undone: only a direct "yes" brings them back, never "save all". */
const shelved = new Set<string>();
export const isShelved = (m: ChatMessage) => shelved.has(m.id);

/** Puts back what the last "undo" took away. */
let redoing: Step | null = null;
/** Food just asked about ("can I fit 30 g chocolate?"), for "ok, log it". */
let considered: string | null = null;
let last: { said: string; changed: boolean; missed: boolean; deleted: boolean } | null = null;

/** Nothing carries over to a different account, or past a sign-out. */
function own(s: State) {
  if (account === s.accountId) return;
  account = s.accountId;
  steps = [];
  focus = null;
  last = null;
  redoing = null;
  considered = null;
}
export function focusOf(s: State): Focus {
  own(s);
  return focus;
}

const bare = (e: Entry) => JSON.stringify({ ...e, id: '', editedAt: 0, droppedSets: 0 });
const cardsOf = (s: State) => new Map(s.chat.filter((m) => m.card).map((m) => [m.id, m]));

/** Notes what one message changed. `said` is Coach's answer, not yet in the chat. */
export function remember(before: State, after: State, said: ChatMessage[], text: string) {
  own(after);
  redoing = null;
  const about = said.some((m) => /(?:That fits: |A smaller portion would fit|You’re already at today’s target, so it would)/.test(m.text ?? ''));
  considered = about ? ask(text).replace(/^(?:(?:can|could|should|may|will|would|do|if|what|is|it|ok|i|to|have|eat|fit|drink|get|in|still|want|wanna|a|also|about to|going)\s+)+/, '') : null;
  last = { said: text, changed: false, deleted: false, missed: said.some((m) => /I don’t know “|^I didn’t catch|^I can’t find|^There’s no /.test(m.text ?? '')) && !said.some((m) => m.card) };
  const lists: [Entry[], Entry[]][] = [[before.meals, after.meals], [before.workouts, after.workouts]];
  const lost = lists.flatMap(([a, b]) => a.filter((x) => !b.some((y) => y.id === x.id)));
  const added = lists.flatMap(([a, b]) => b.filter((x) => !a.some((y) => y.id === x.id)));
  const edited = lists.flatMap(([a, b]) => a.filter((x) => { const y = b.find((z) => z.id === x.id); return y && bare(x) !== bare(y); }));
  const days = [...new Set([...Object.keys(before.waterMl), ...Object.keys(after.waterMl)])].filter((d) => (before.waterMl[d] ?? 0) !== (after.waterMl[d] ?? 0));
  const weighed = after.weights.find((w) => before.weights.find((x) => x.date === w.date)?.kg !== w.kg) ?? (before.weights.length !== after.weights.length ? before.weights.at(-1) : undefined);
  const aimed = JSON.stringify(before.goals) !== JSON.stringify(after.goals);
  const answers = before.profile !== after.profile ? before.profile : null;
  // Cards that aren't saved yet live only in the chat.
  const now = cardsOf(after);
  const drafts = [...cardsOf(before).values()].filter((m) => !m.card!.saved && JSON.stringify(m.card) !== JSON.stringify(now.get(m.id)?.card));
  const cards = said.filter((m) => m.card).map((m) => m.id);

  if (days.length) {
    const by = (after.waterMl[days[0]] ?? 0) - (before.waterMl[days[0]] ?? 0);
    // "No, 750 ml" changes the drink, so the drink is now 750 and not the difference.
    const fixed = focus?.kind === 'water' && focus.date === days[0] && /^\s*(?:no|nope|sorry|actually|wait|oops|i meant|make it|it was|it's|change it|should be)\b/i.test(text);
    focus = { kind: 'water', ml: fixed && focus?.kind === 'water' ? focus.ml + by : Math.abs(by), date: days[0] };
  }
  if (!days.length && weighed) focus = { kind: 'weight', date: weighed.date };
  if (cards.length || lost.length || added.length || edited.length || drafts.length) focus = days.length && !cards.length && !edited.length ? focus : null;

  const goal = (Object.keys(after.goals) as (keyof State['goals'])[]).find((k) => before.goals[k] !== after.goals[k]);
  if (goal) focus = { kind: 'goal', key: goal };
  last.deleted = lost.length > 0 && !added.length && !edited.length;

  if (!(lost.length || added.length || edited.length || days.length || weighed || aimed || answers || drafts.length || cards.length)) return;
  // A new card changes nothing yet, and once it's saved a bare "cancel" shouldn't delete it.
  last.changed = !cards.length;
  steps.push({
    cards,
    lost,
    open: [...cards, ...drafts.map((m) => m.id)],
    back: () => {
      // The Undo button may already have put entries back.
      const here = [...getState().meals, ...getState().workouts].map(bare);
      const missing = lost.filter((e) => !here.includes(bare(e)));
      missing.forEach((e) => actions.restoreEntry(e));
      added.forEach((e) => actions.removeEntry(e.id));
      edited.forEach((e) => actions.updateEntry(e));
      for (const d of days) actions.addWater((before.waterMl[d] ?? 0) - (after.waterMl[d] ?? 0), d);
      if (weighed) actions.setWeights(before.weights);
      if (answers) actions.saveProfile(answers);
      if (aimed) actions.setGoals(before.goals);
      drafts.forEach((m) => { if (now.get(m.id)?.card?.saved) shelved.add(m.id); actions.putDraft(m); });
      return !!(missing.length || added.length || edited.length || days.length || weighed || aimed || answers || drafts.length);
    },
  });
  steps = steps.slice(-20);
}

const BACK = '(?:back|as it was|how it was)';
const UNDO = new RegExp(
  `^(?:(?:oops|oh no|no|nope|wait|sorry|actually|damn|shit|my bad|hang on)\\b[\\s,.!-]*)*(?:` +
    `(?:undo|undelete|revert|unsave)(?:\\s+(?:that|it|this|last|all that|(?:the |my )?(?:last |previous )?(?:delete|deletion|change|message|one|thing|edit|move|update|entry|action)))?|` +
    `(?:bring|put|get|change|move|switch|set|take)\\s+(?:it|that|them|this|everything|my \\w+|the \\w+|breakfast|lunch|dinner|snack|workout)\\s+${BACK}|(?:bring|get|put) back\\b.*|restore\\b.*|go back|` +
    `(?:i\\s+)?(?:didn't|didnt|did not) mean (?:that|it|to(?: (?:delete|remove|do|change|move|log|add|save|send|say|clear|edit)\\b.*)?))$`
);
export const wantsUndo = (text: string) => UNDO.test(ask(text)) || UNDO.test(text.toLowerCase().replace(/[’‘]/g, "'").replace(/[\s.!]+$/, '').trim());

/** Call after an undo, so it can be taken back itself. */
export function undone(before: State, text: string) {
  const had = steps.length;
  remember(before, getState(), [], text);
  redoing = steps.length > had || steps.length === 20 ? steps.pop()! : null;
}
/** "Redo", or "put it back" straight after an undo. */
export function redo(text: string): string | null {
  own(getState());
  const q = ask(text);
  if (!/^redo\b/.test(q) && !(redoing && wantsUndo(text) && !/^(?:undo|revert)/.test(q))) return null;
  if (!redoing) return 'There’s nothing to redo.';
  const step = redoing;
  redoing = null;
  const before = getState();
  step.back();
  remember(before, getState(), [], text);
  return 'Put it back.';
}
/** Whether the last message deleted something, so "delete that" has nothing more to mean. */
export function justDeleted(s: State) {
  own(s);
  return !!last?.deleted;
}
/** "Put lunch back": the lunch deleted last, or why there's none to bring back. */
export function bringBack(slot: string, s: State): string {
  own(s);
  if (s.meals.some((m) => m.date === dayKey() && m.slot === slot)) return `Your ${slot.toLowerCase()} is still logged, so there’s nothing to bring back.`;
  const gone = steps.findLast((x) => x.lost.some((e) => isMeal(e) && e.slot === slot))?.lost.filter((e) => isMeal(e) && e.slot === slot);
  if (!gone?.length) return `I haven’t deleted a ${slot.toLowerCase()} here, so there’s nothing to bring back.`;
  gone.forEach((e) => actions.restoreEntry(e));
  return `Your ${slot.toLowerCase()} is back.`;
}
export function consideredFood(s: State) {
  own(s);
  return considered;
}
/** What was typed last, for "what about yesterday?". */
export function lastSaid(s: State) {
  own(s);
  return last?.said ?? '';
}

export type Undone = { reply: string; remove?: Entry[] };

/** Reverses the latest message that still has something to reverse. */
export function undo(): Undone {
  const s = getState();
  own(s);
  focus = null;
  while (steps.length) {
    const step = steps.pop()!;
    const mine = s.chat.filter((m) => step.cards.map(currentId).includes(m.id) && m.card);
    const entries: Entry[] = [];
    const names: string[] = [];
    let trimmed = false;
    for (const { id, card } of mine) {
      if (!card!.saved) {
        actions.dropCard(id);
        names.push('that card');
      } else if (card!.kind === 'meal') {
        const { id: mealId } = card!.meal;
        const meal = s.meals.find((m) => m.id === mealId);
        if (meal) {
          entries.push(meal);
          names.push(`your ${meal.slot.toLowerCase()} (${foodNames(meal)})`);
        }
      } else {
        const told = card!.workout;
        const w = workoutOf(s, told);
        const ids = new Set(told.exercises.flatMap((e) => e.sets.map((x) => x.id)));
        const exercises = w?.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => !x.id || !ids.has(x.id)) })).filter((e) => e.sets.length) ?? [];
        const count = (es: typeof exercises) => es.reduce((n, e) => n + e.sets.length, 0);
        if (w && count(exercises) < count(w.exercises)) {
          names.push(list(told.exercises.map((e) => e.name)));
          if (exercises.length) {
            actions.updateEntry({ ...w, exercises });
            trimmed = true;
          } else entries.push(w);
        }
      }
    }
    const did = step.back();
    if (names.length) return { reply: `Took back ${list([...new Set(names)])}.`, remove: entries.length ? entries : undefined };
    if (did || trimmed) return { reply: 'Undone. It’s back as it was before that.' };
  }
  return { reply: 'There’s nothing I can still undo. To delete an entry, say which, such as “delete lunch”.' };
}

/** The last message, if it changed something: what "cancel" and "no, I meant breakfast" are about. */
export function lastChange(s: State): string | null {
  own(s);
  return last?.changed ? last.said : null;
}

/** Whether the last message wasn't understood, so "yes" can't be about it. */
export function missed(s: State) {
  own(s);
  return !!last?.missed;
}

/** Cards not saved yet from the latest message that left any; `now` for the very last change only. */
export function waiting(s: State, now = false): ChatMessage[] {
  own(s);
  const open = (step?: Step) => s.chat.filter((m) => step?.open.map(currentId).includes(m.id) && m.card && !m.card.saved);
  // After a reload only the chat is left: the cards from the latest message that made any.
  if (!steps.length) {
    const from = s.chat.slice(-8);
    const card = from.findLastIndex((m) => m.card && !m.card.saved);
    const told = from.slice(0, card + 1).findLastIndex((m) => m.role === 'user');
    return card < 0 ? [] : from.slice(told + 1).filter((m) => m.card && !m.card.saved);
  }
  if (now) return open(steps.at(-1));
  return open(steps.slice(-6).findLast((step) => open(step).length));
}

export { isMeal };
