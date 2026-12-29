// Coach's text logger: finds foods and sets in a message and answers from simple rules, all
// on this device. Open questions go to the user's own Claude (lib/claude.ts).
import { answer as reply } from './answers';
import { asCorrection, command, confirmCards, Done, joinCard } from './commands';
import { correct, dayName, setsLine } from './correct';
import { clock, dayKey, fmtNum, fromKey, longDate, uid } from './dates';
import { FoodItem, findFood, itemFor, energy } from './foods';
import { handoff } from './handoff';
import { parseLog } from './parse';
import { compareToLast, recommend } from './progression';
import { remark } from './remarks';
import { rephrase } from './rephrase';
import { ask, Entry, fixTypos, foodLine, SLOT_WORD, slotsIn } from './say';
import { bringBack, consideredFood, focusOf, isShelved, justDeleted, lastChange, lastSaid, missed, redo, remember, undo, undone, waiting, wantsUndo } from './undo';
import { actions, dayTotals, getState } from '@/store';
import type { ChatMessage, Meal, MealSlot, State, Workout } from '@/store/types';

export function slotFor(d = new Date()): MealSlot {
  const h = d.getHours();
  return h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h < 18 ? 'Snack' : 'Dinner';
}

export function makeMeal(items: FoodItem[], source: Meal['source'], title?: string, slot: MealSlot = slotFor(), date = dayKey()): Meal {
  return {
    id: uid(),
    date,
    time: clock(),
    slot,
    title: title ?? items.map((i) => i.name).join(', '),
    items,
    source,
  };
}

/** Replies that mean Coach couldn't do what was asked. */
const STUCK = /^(?:I couldn’t|I can’t (?:find|tell|do)|I’m not sure|I don’t know “|There’s no .* (?:logged|to copy)|I need the sets|That’s how it’s logged already)/;
const NOT_MINE = 'That’s one for Claude, which can look at your Pulse data and give you a proper answer.';
const NOT_FOUND = 'I didn’t catch that as food, training or a change to your log. Say it another way, or say “help” for examples. If it’s a question, Claude can take it.';

/** What the screen does for Coach: deletes with an Undo button, and opens other screens. */
export type Hands = { remove: (entries: Entry[]) => void; open: (to: NonNullable<Done['open']>) => void };
const HANDS: Hands = { remove: (entries) => entries.forEach((e) => actions.removeEntry(e.id)), open: () => {} };

const say = (text: string, claude?: string): ChatMessage => ({ id: uid(), role: 'coach', text, ...(claude && { claude }) });

/** An entry as a person sees it, without when it was last touched. */
const same = (x: unknown) => JSON.stringify(x, (k, v) => (['editedAt', 'touched', 'droppedSets', 'activeAt'].includes(k) ? undefined : v));

/** "Lunch was 600 calories", with no food named: logged as a meal of that many. */
function justCalories(text: string, s: State): { text?: string; reply?: string } | null {
  const slotWord = `(?:(?:for |my |today's )*(${SLOT_WORD}))?`;
  const m = text.toLowerCase().trim().replace(/[.!]+$/, '').match(new RegExp(`^(?:log |add |i |had |ate |have )*${slotWord}\\s*(?:was|is|:|=|-|of|about|around|a|an)*\\s*(\\d{2,4})\\s*(?:k?cals?|calories)(?: (?:of food|meal))?(?: (?:at|for|as|in))?\\s*${slotWord}$`));
  if (!m || waiting(s).length) return null;
  const slot = slotsIn(m[1] ?? m[3] ?? '')[0];
  if (slot && s.meals.some((x) => x.date === dayKey() && x.slot === slot)) return { reply: `Your ${slot.toLowerCase()} is already logged. To add to it, name the food, such as “add dessert ${m[2]} kcal to ${slot.toLowerCase()}”. To replace it, delete it first.` };
  return { text: `quick entry ${m[2]} kcal${slot ? ` for ${slot.toLowerCase()}` : ''}` };
}

/** Coach's answer to a message, after doing what it asks. */
export function replyTo(typed: string, hands: Hands = HANDS): ChatMessage[] {
  let text = fixTypos(typed);
  const before = getState();
  const only = justCalories(text, before);
  if (only?.reply) return [say(only.reply)];
  if (only?.text) text = only.text;
  // "Put lunch back" means the lunch, whatever was changed last.
  const named = /^(?:(?:oops|sorry|no|wait|please)[ ,]*)*(?:(?:restore|bring back|get back|put back|undelete)\b|(?:bring|put|get)\b.*\bback\b)/i.test(text) ? slotsIn(ask(text))[0] : undefined;
  if (named) {
    const reply = bringBack(named, before);
    remember(before, getState(), [], text);
    return [say(reply)];
  }
  if (justDeleted(before) && /^(?:delete|remove) (?:it|that|this)$/.test(ask(text))) return [say('That’s already deleted. To delete something else, name it. “Undo” brings the last one back.')];
  const redone = redo(text);
  if (redone) return [say(redone)];
  // "Ok, log it" after "can I fit 30 g of chocolate?" is about the chocolate.
  const food = consideredFood(before);
  if (food && /^(?:(?:ok|okay|yes|yeah|sure|fine|cool|great|good)[ ,]*)*(?:(?:log|add|save|had|ate|have|i (?:had|ate|will have)|i'll have|having) (?:it|that|them|this)|log|add|had|ate)$/.test(ask(text).replace(/^$/, text.toLowerCase()))) {
    const out = answer(`had ${food}`, hands);
    const cards = out.flatMap((m) => (m.card?.kind === 'meal' ? [{ ...m, card: { ...m.card, saved: true } }] : []));
    if (cards.length) {
      for (const { card } of cards) actions.addMeal(card.meal);
      const t = dayTotals(getState(), dayKey());
      const saved = [...cards, say(`Logged ${foodLine(cards.flatMap(({ card }) => card.meal.items))}. You’re at ${fmtNum(t.kcal)} of ${fmtNum(before.goals.kcal)} kcal and ${t.protein} of ${before.goals.protein} g protein today.`)];
      remember(before, getState(), [], text);
      return saved;
    }
  } else if (food && /^(?:yes|yeah|ok|okay|sure|cool|great|good|fine)$/.test(text.toLowerCase().trim())) return [say('OK. Say “log it” once you’ve had it.')];
  // "What about yesterday?" asks the last question again, for another day or meal.
  const about = ask(text).match(new RegExp(`^(?:and |what about |how about |and for )+(yesterday|today|last week|this week|(?:for )?${SLOT_WORD})$`));
  if (about && /^(?:what|how|did|show|have|do)\b/.test(ask(lastSaid(before)))) {
    text = `${ask(lastSaid(before)).replace(/\b(?:today|yesterday|this week|last week)\b/g, '').replace(slotsIn(about[1]).length ? new RegExp(`\\b(?:for )?${SLOT_WORD}\\b`, 'g') : /$^/, '').trim()} ${slotsIn(about[1]).length && !/^for/.test(about[1]) ? 'for ' : ''}${about[1]}`;
  }
  // A follow-up to something that wasn't understood mustn't land on an older entry.
  if (missed(before) && /^(?:add|move|put|delete|remove|change|make|set)\s+(?:it|that|this)\b/.test(ask(text))) return [say('I’m not sure which entry you mean, because I didn’t find the last one. Name it, such as “move the eggs to yesterday” or “delete lunch”.')];
  const slip = text.toLowerCase().match(/^(?:(?:oops|sorry|no|wait|actually|i meant|it was|make it)[\s,]+)+(\d+(?:\.\d+)?)\s*(?:kgs?)?[.!]*$/);
  if (missed(before) && slip) {
    if (!/\b(?:weigh\w*|weight|scale|bw)\b/i.test(lastSaid(before))) return [say(`${slip[1]} what? I didn’t understand the message before, so tell me both together.`)];
    text = `i weigh ${slip[1]}`;
  }
  const q = ask(text);
  const changed = lastChange(before);
  const slot = slotsIn(q).at(-1);
  // "Undo lunch" after deleting it, or "cancel" straight after a change.
  const taking = (/^undo\b/.test(q) && slot && !before.meals.some((m) => m.date === dayKey() && m.slot === slot)) || (changed && /^cancel(?: (?:that|it))?$/.test(q) && !waiting(before, true).length);
  // "No, I meant breakfast": the same request again, for the right meal.
  const meant = changed && slot && slotsIn(ask(changed)).length === 1 && /^(?:delete|remove|move|change|copy)\b/.test(ask(changed)) && /\b(?:i meant|i mean|not)\b/.test(q) && !/\d/.test(q) ? changed : null;
  if (meant) {
    const done = undo();
    if (done.remove) hands.remove(done.remove);
    const mid = getState();
    const out = answer(ask(meant).replace(new RegExp(`\\b${SLOT_WORD}\\b`), slot!.toLowerCase()), hands);
    remember(mid, getState(), out, text);
    return [say('Put that back.'), ...out];
  }
  if (taking || wantsUndo(text)) {
    const done = undo();
    if (done.remove) hands.remove(done.remove);
    undone(before, text);
    return [say(done.reply)];
  }
  const prior = lastSaid(before);
  const out = rephrase(text, before).flatMap((x) => answer(x, hands)).map((m) => {
    // Never says something changed when nothing did.
    const now = getState();
    const still = (['meals', 'workouts', 'waterMl', 'weights', 'goals', 'profile', 'chat', 'activeWorkout'] as const).every((k) => now[k] === before[k] || same(now[k]) === same(before[k]));
    return still && !m.card && /^(?:Updated|Moved|Changed|Removed|Deleted)\b/.test(m.text ?? '') ? { ...m, text: 'That’s how it’s logged already, so I changed nothing. If it’s wrong, say what it should be, such as “make it 3 eggs”, or tap Edit on the card.' } : m;
  });
  remember(before, getState(), out, text);
  // Whatever wasn't understood can go to Claude as it was typed.
  const lost = (m: ChatMessage) => !m.card && (m.claude || STUCK.test(m.text ?? '') || /didn’t use “[^”]+”(?:,| or) “/.test(m.text ?? ''));
  return out.map((m) => (lost(m) ? { ...m, claude: handoff(typed, prior) } : m));
}

/** "Delete lunch and add 2 eggs to breakfast" is two requests, done in order. */
const NEXT = /\s*(?:[,;.]|\band\b|\bthen\b)(?:\s+(?:and|then|also))*\s+(?=(?:please\s+)?(?:delete|remove|move|change|replace|swap|copy|set|start|log|add|drank|i\s+(?:drank|weigh))\b)/i;

function answer(text: string, hands: Hands): ChatMessage[] {
  const steps = text.split(NEXT).filter((x) => x.trim());
  if (steps.length > 1) return steps.flatMap((x) => answer(x, hands));

  const s = getState();
  const q = ask(text);
  const run = (done: Done): ChatMessage[] => {
    if (done.remove) hands.remove(done.remove);
    if (done.open) hands.open(done.open);
    return [...(done.cards ?? []).map((card): ChatMessage => ({ id: uid(), role: 'coach', card })), say(done.reply, done.claude ? text : undefined), ...(done.rest ? answer(done.rest, hands) : [])];
  };
  // What's said comes before what's asked: "I love eggs" and "don't delete lunch" change nothing.
  const settled = confirmCards(q, s) ?? joinCard(q, text, s);
  if (settled) return run(settled);
  const heard = remark(text, s);
  if (heard) return [say(heard.reply, heard.claude ? text : undefined)];
  const done = command(q, s, focusOf(s));
  if (done) return run(done);
  const known = reply(q, text, s);
  if (known) {
    const open = known.claude ? 0 : waiting(s).length;
    return [say(`${known.reply}${open ? `\n\nNot counting ${open > 1 ? `the ${open} cards` : 'the card'} above, which ${open > 1 ? 'aren’t' : 'isn’t'} saved yet.` : ''}`, known.claude ? text : undefined)];
  }

  const fix = correct(asCorrection(q, text, s), s);
  if (fix) {
    if (fix.remove && 'entry' in fix.remove) hands.remove([fix.remove.entry]);
    else if (fix.remove) actions.dropCard(fix.remove.messageId);
    const change = fix.change;
    if (change && !change.messageId) actions.updateEntry(change.card.kind === 'meal' ? change.card.meal : change.card.workout);
    const ok = !change?.messageId || actions.amendCard(change.messageId, change.card);
    return [say(ok ? fix.reply : 'Those sets have changed since you logged them, so I left them alone. You can edit that workout from Today or Train.')];
  }
  // A change nobody above could make is never a new entry.
  if (/^(?:swap|switch|replace|change|move|remove|delete|edit|fix|correct|update|rename|exchange|convert|split|combine|merge|reduce|increase|lower)\b/.test(q)) return [say('I couldn’t work out that change, so I left your log as it was. Claude can do it, or say it more simply, such as “replace eggs with tofu”.')];
  const parsed = parseLog(text);
  const today = dayKey();
  const out: ChatMessage[] = [];
  const days = new Set<string>();
  const guessed = new Set<string>();
  for (const m of parsed.meals) {
    const date = m.date ?? today;
    const meal = { ...makeMeal(m.items, 'chat', undefined, m.slot, date), ...(m.time && { time: m.time }) };
    days.add(date);
    if (!m.slot && date !== today) guessed.add(meal.slot.toLowerCase());
    out.push({ id: uid(), role: 'coach', card: { kind: 'meal', meal, saved: false } });
  }
  const coaching: string[] = [];
  for (const w of parsed.workouts) {
    const date = w.date ?? today;
    days.add(date);
    const workout: Workout = {
      id: uid(),
      date,
      name: 'Logged workout',
      source: 'log',
      // A past day keeps the time of day it was told.
      finishedAt: Date.now() - (fromKey(today).getTime() - fromKey(date).getTime()),
      exercises: w.exercises.map((e) => ({ name: e.name, unit: e.unit, sets: e.sets.map((x) => ({ ...x, done: true })) })),
    };
    out.push({ id: uid(), role: 'coach', card: { kind: 'workout', workout, saved: false } });
    for (const e of workout.exercises) {
      // The card shows one figure for all sets, so spell out sets that differ.
      const differ = e.sets.some((x) => x.kg !== e.sets[0].kg || x.reps !== e.sets[0].reps) ? `${e.name}: ${setsLine(e)}.` : '';
      if (date !== today) {
        if (differ) coaching.push(differ);
        continue;
      }
      // Compare with history and say what to aim for next time.
      const planned = s.program?.flatMap((d) => d.exercises).find((pe) => pe.name === e.name);
      const reps = e.sets[0].reps;
      const range: [number, number] = planned?.reps ?? [reps, reps + 2];
      const withThis = { ...s, workouts: [...s.workouts, workout] };
      const next = recommend(withThis, { name: e.name, sets: e.sets.length, reps: range, unit: e.unit ?? 'reps' });
      coaching.push([differ, compareToLast(s, e.name, e.sets, e.unit), next.note && `Next time: ${next.note}`].filter(Boolean).join(' '));
    }
  }

  const missed = parsed.unknown.length ? `I don’t know “${parsed.unknown.join('”, “')}”, so ${parsed.unknown.length > 1 ? 'they aren’t' : 'it isn’t'} logged. For a mixed dish, try its main parts, such as “150 g chicken and a cup of rice”.` : '';
  const answers = parsed.questions.map((x) => reply(ask(x), x, s)?.reply ?? NOT_MINE);
  if (!out.length) {
    if (parsed.questions.length) return [say([...answers, ...parsed.notes, missed].filter(Boolean).join('\n\n'), answers.includes(NOT_MINE) ? text : undefined)];
    // "Dinner was moussaka" is a food it doesn't know; anything else may be a question for Claude.
    const told = /\d|\b(?:had|ate|eaten|drank|did|for (?:breakfast|lunch|dinner|snack))\b/i.test(text) || /^(?:breakfast|lunch|dinner|snack)\b/i.test(q);
    if (/\b(?:goals?|limit|targets?)\b/i.test(text) && !parsed.notes.length) return [say(NOT_FOUND, text)];
    const notes = [...parsed.notes, missed && told ? missed : ''].filter(Boolean).join('\n\n');
    return [say(notes || NOT_FOUND, notes ? undefined : text)];
  }

  const parts = [];
  if (parsed.foods.length) {
    parts.push(`about ${energy(parsed.foods)}`);
  }
  if (parsed.exercises.length) parts.push(`${parsed.exercises.length} exercise${parsed.exercises.length > 1 ? 's' : ''}`);
  const past = [...days].filter((d) => d !== today);
  const when = !past.length ? '' : ` ${days.size > 1 ? 'Some of it is' : 'It’s'} for ${past.map((d) => (dayName(d) === 'yesterday' ? `yesterday, ${longDate(d)}` : dayName(d))).join(' and ')}.`;
  const slot = guessed.size ? ` You didn’t say which meal, so I put it under ${[...guessed].join(' and ')}.` : '';
  const check = out.length > 1 ? `Check the ${out.length} cards, then say “yes” to save them all.` : 'Say “yes” or tap Save.';
  const earlier = s.chat.slice(-30).filter((m) => m.card && !m.card.saved && !isShelved(m)).length;
  const others = earlier ? ` ${earlier} earlier card${earlier > 1 ? 's aren’t' : ' isn’t'} saved yet; “save all” logs everything.` : '';
  // Sets told here and ticked in Train would both count.
  // Told twice, or meant as a correction: saving would count it again.
  const twice = parsed.meals.flatMap((m) => m.items.filter((i) => s.meals.some((x) => x.date === (m.date ?? today) && x.slot === (m.slot ?? slotFor()) && x.items.some((j) => j.name === i.name)))).map((i) => i.name.toLowerCase());
  const again = twice.length ? ` You already have ${[...new Set(twice)].join(' and ')} in that meal, so saving adds more. To correct it instead, say “cancel”, then “actually …”.` : '';
  const open = s.activeWorkout && parsed.workouts.some((w) => w.exercises.some((e) => s.activeWorkout!.exercises.some((x) => x.name === e.name))) ? ' You also have a workout open in Train, so tick those sets there or save them here, not both.' : '';
  const found = `Here's what I found: ${parts.join(' and ')}.${when}${slot} ${check}${others}${again}${open}`;
  return [...out, say([[found, ...parsed.notes, missed].filter(Boolean).join(' '), ...coaching, ...answers].join('\n\n'))];
}

/** What the demo shows after a photo: fixed foods, so the check-and-save steps can be tried. */
export function exampleMeal(): { title: string; items: FoodItem[] } {
  const pick = (name: string, g: number) => itemFor(findFood(name)!, g);
  return {
    title: 'Chicken rice bowl',
    items: [pick('Chicken breast', 150), pick('White rice', 200), pick('Broccoli', 80)],
  };
}
