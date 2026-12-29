// Follow-ups that fix the last thing told to Coach: "correction, that was breakfast",
// "2 eggs, not 3", "no broccoli", "actually 80 kg". They change that entry, not add another.
import { activityLine } from './activities';
import { addDays, dayKey, fmtNum, fromKey, longDate } from './dates';
import { matchExercise, unitOf } from './exercises';
import { findFood, FoodItem, scaleItem, totals, energy } from './foods';
import { dateIn, foodsIn, oddSets, setsIn, slotIn, withoutDay } from './parse';
import { workoutOf } from '@/store';
import type { ChatCard, Meal, State, Workout, WorkoutExercise } from '@/store/types';

/** "today", "yesterday" or "Sunday 27 December", to finish "moved to …". */
export function dayName(date: string) {
  const today = dayKey();
  return date === today ? 'today' : date === addDays(today, -1) ? 'yesterday' : longDate(date);
}

/** "3×8 at 60 kg", or every set when they differ: "60 kg × 8, 65 kg × 6". An activity: "5 km in 28 min". */
export function setsLine({ sets, unit }: Pick<WorkoutExercise, 'sets' | 'unit'>) {
  if (unit === 'min') return activityLine(sets);
  const [first] = sets;
  const u = unit === 'sec' ? ' sec' : '';
  const sameKg = sets.every((x) => x.kg === first.kg);
  if (sameKg && sets.every((x) => x.reps === first.reps)) return `${sets.length}×${first.reps}${u}${first.kg ? ` at ${first.kg} kg` : ''}`;
  if (sameKg) return `${sets.map((x) => x.reps).join(', ')}${u}${first.kg ? ` at ${first.kg} kg` : ''}`;
  return sets.map((x) => `${x.kg} kg × ${x.reps}${u}`).join(', ');
}

/** Words that open a correction and say nothing about what to change. */
const OPENER = /^\s*(?:(?:correction|that(?:'s|’s| is| was) (?:wrong|incorrect|not right)|(?:wrong|incorrect)|actually|oops|sorry|wait|no(?=\s*(?:$|[,:.!-]|\d|(?:that|it|this|i|wait|sorry|actually|make|change|sets?)\b))|nope|my mistake|i mean|i meant)\b[\s,:.!-]*)+/i;
const REFERS_BACK = /^(?:that|it|this|those|they)(?:'s|’s| was| were| is| should)\b/i;
const EDITS = /^(?:please\s+)?(?:(?:change|make|move|switch|set|update|fix|correct)\s+(?:it|that|this|the)|add|remove|delete|drop|without|no|not|i forgot|forgot)\b/i;
const ADDS = /\b(?:add|forgot)\b/i;
/** What the message says is wrong: "not lunch", "instead of rice", "remove the broccoli". */
const WRONG = /\b(?:not|instead of|remove|delete|drop|without|no)\s+(?!that\b|it\b|this\b|i\b)(.+?)(?=$|[,.;]|\bbut\b|\bit was\b)/gi;

function isCorrection(text: string) {
  if (/\?\s*$/.test(text) || /\b(?:also|another)\b/i.test(text)) return false;
  const body = text.replace(OPENER, '');
  return body !== text || REFERS_BACK.test(body) || EDITS.test(body) || /\binstead of\b|,\s*not\b|\bnot (?:\d|one\b|two\b|three\b|four\b)|^(?:change|make|set|update) .*\d|\b(?:is|was) (?:wrong|incorrect)\b/i.test(body) || /^(?:for\s+)?(?:breakfast|lunch|dinner|snack|yesterday|last night)[.!]?$/i.test(body.trim());
}

/** Whether words are only an amount: "80 kg for 6", "3 sets", "200 g not 150". Anything else ("9 pm", "5 dollars", "10 minutes until dinner") isn't a fix. */
const AMOUNT = new Set('it was were is that this those they should be been have make made change set to not only just actually really about around more like for at by of the a an and with each per x kg kgs kilo kilos lb lbs pound pounds rep reps set sets sec secs second seconds min mins minute minutes hour hours km kms k mile miles g gm gms gram grams oz ml l cup cups bowl bowls katori katoris plate plates slice slices piece pieces pcs scoop scoops glass glasses tbsp tsp serving servings half dozen couple one two three four five six seven eight nine ten i did had ate weight breakfast brunch lunch dinner supper snack my today yesterday correction body bodyweight in total instead'.split(' '));
export const onlyAmount = (words: string) => (words.toLowerCase().replace(/(\d)([a-z×])/g, '$1 $2').replace(/×/g, 'x').match(/[a-z]+/g) ?? []).every((w) => AMOUNT.has(w));

export type Correction = {
  reply: string;
  /** An entry that isn't on one of Coach's cards (from a photo, Claude or Train) has no message. */
  change?: { messageId: string | null; card: ChatCard };
  /** A saved entry to delete, or a card to take back before it was saved. */
  remove?: { entry: Meal | Workout } | { messageId: string };
};

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function fixMeal(meal: Meal, right: string, wrong: string, adding: boolean): Meal | null {
  const counted = /\d|\b(?:an?|half|dozen|couple|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(right);
  const slot = slotIn(right) ?? meal.slot;
  const date = dateIn(right) ?? meal.date;
  const amount = withoutDay(right);
  const foods = foodsIn(amount);
  const dropped = new Set(foodsIn(wrong).map((f) => f.name));
  for (const f of foods) dropped.delete(f.name);
  let items: FoodItem[] = meal.items.filter((i) => !dropped.has(i.name));
  const removed = items.length < meal.items.length;

  if (foods.length) {
    const known = foods.some((f) => items.some((i) => i.name === f.name));
    // Only new foods and nothing named as wrong: the whole meal was something else.
    if (!known && !removed && !adding) {
      // "It was a diet coke", said of biryani and a coke, swaps the coke. One that could be
      // instead of any of them is asked about.
      const words = (n: string) => n.toLowerCase().split(/[^a-z]+/).filter((x) => x.length > 2);
      const like = foods.length === 1 && items.length > 1 ? items.filter((i) => words(i.name).some((x) => words(foods[0].name).includes(x))) : [];
      if (like.length === 1) items = items.map((i) => (i === like[0] ? foods[0] : i));
      else if (foods.length === 1 && items.length > 1) return null;
      else items = foods;
    }
    else {
      // "Add an egg" to a meal with eggs is one more, not one instead.
      items = items.map((i) => {
        const f = foods.find((x) => x.name === i.name);
        // Named with no number: which food is meant, not how much of it.
        return !f || !counted ? i : adding && i.grams ? scaleItem(i, i.grams + f.grams) : f;
      });
      items.push(...foods.filter((f) => !items.some((i) => i.name === f.name)));
    }
  } else if (items.length === 1 && !/^\D*\d{2,}\.\d+\D*$/.test(amount.replace(/\s*(?:g|gm|grams?|ml|kcal)\b/i, (u) => `${u}0`))) {
    // "Oops 70.8" is a weight or a slip, never 70.8 rotis.
    // "make it 4" or "200 g" can only mean the one food there is.
    const food = findFood(items[0].name);
    const again = /\d|\b(?:half|dozen|couple|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b/i.test(amount) && food ? foodsIn(`${amount} ${food.aliases[0]}`) : [];
    if (again.length === 1) items = again;
  }

  const same = items.length === meal.items.length && items.every((i, k) => i.name === meal.items[k].name && i.grams === meal.items[k].grams);
  if (!items.length || (same && slot === meal.slot && date === meal.date)) return null;
  return { ...meal, date, slot, items, title: same ? meal.title : items.map((i) => i.name).join(', ') };
}

function fixWorkout(w: Workout, right: string, wrong: string): Workout | null {
  const date = dateIn(right) ?? w.date;
  const moved = date === w.date ? null : { ...w, date, finishedAt: w.finishedAt && w.finishedAt + (fromKey(date).getTime() - fromKey(w.date).getTime()) };
  const base = moved ?? w;
  // An exercise that isn't in the library is found by the name it was logged under.
  const own = w.exercises.find((e) => right.toLowerCase().includes(e.name.toLowerCase()));
  const ex = matchExercise(right);
  const named = ex?.name ?? own?.name;
  const dropped = matchExercise(wrong)?.name;
  const at = w.exercises.findIndex((e) => e.name === named);
  if (dropped && !named && w.exercises.length > 1 && w.exercises.some((e) => e.name === dropped)) {
    return { ...base, exercises: w.exercises.filter((e) => e.name !== dropped) };
  }
  const index = at >= 0 ? at : w.exercises.length === 1 ? 0 : w.exercises.findIndex((e) => e.name === dropped);
  if (index < 0) return moved;
  // Minutes said after a lift aren't its reps.
  const spoke = /\b(?:mins?|minutes?|hours?|hrs?)\b/i.test(right);
  if (spoke && !named && (w.exercises[index].unit ?? 'reps') !== 'min') return null;

  const old = w.exercises[index];
  const name = named ?? old.name;
  const said = setsIn(withoutDay(right), ex ?? matchExercise(old.name), old.unit);
  const nothing = !said.reps && !said.kgs && said.km === undefined && (!said.count || said.count === old.sets.length);
  if (nothing && name === old.name) return moved;
  const { reps, kgs } = said;
  if (said.one) {
    // "The last single was 205" is about that set only.
    const at = said.one === 'first' ? 0 : old.sets.length - 1;
    const sets = old.sets.map((x, i) => (i === at ? { ...x, kg: kgs?.[0] ?? x.kg, reps: reps?.[0] ?? x.reps, ...(said.km !== undefined && { km: said.km }) } : x));
    return oddSets(sets, old.unit ?? 'reps') ? null : { ...base, exercises: w.exercises.map((e, i) => (i === index ? { ...e, name, sets } : e)) };
  }
  const count = reps && reps.length > 1 ? reps.length : said.count ?? (kgs && kgs.length > 1 ? kgs.length : old.sets.length);
  if (!count || reps?.some((x) => !x)) return null;
  const unit = reps ? said.unit : ex ? unitOf(ex) : old.unit;
  // Eight reps of bench aren't eight seconds of plank, so the time has to be said.
  if (!reps && (unit ?? 'reps') !== (old.unit ?? 'reps')) return null;
  const sets = Array.from({ length: count }, (_, i) => {
    const was = old.sets[Math.min(i, old.sets.length - 1)];
    return { ...was, ...(said.km !== undefined && { km: said.km }), kg: kgs ? kgs[Math.min(i, kgs.length - 1)] : was.kg, reps: reps ? reps[Math.min(i, reps.length - 1)] : was.reps };
  });
  if (oddSets(sets, unit ?? 'reps')) return null;
  return { ...base, exercises: w.exercises.map((e, i) => (i === index ? { ...e, name, unit, sets } : e)) };
}

const REMOVES = /^(?:please\s+|can you\s+|could you\s+)*(?:undo(?=\s+(?:the |my )?(?:breakfast|lunch|dinner|snack|workout))|remove|delete|cancel|clear|scrap|erase|get rid of|take (?:out|off))\b/i;
/** What's left once a request to delete has named only the entry itself. */
const FILLER = /\b(?:please|can|you|could|the|my|a|an|that|this|it|last|latest|whole|entire|all|of|from|for|on|in|today|todays|yesterday|yesterdays|entry|entries|log|logs|logged|i|added|saved|record|card|one|thing|s|meal|food|any)\b/gi;

/** "Remove the lunch log", "delete that", "I didn't have dinner": deletes the entry, whoever or whatever logged it. */
function deletion(text: string, s: State, latest: { id: string | null; card: ChatCard } | undefined): Correction | null {
  const body = text.replace(OPENER, '').trim();
  const verb = body.match(REMOVES);
  if (!verb || foodsIn(body).length || matchExercise(body)) return null;
  const slot = slotIn(body);
  const workout = /\b(?:workouts?|sets?|training|session|exercises?)\b/i.test(body);
  const rest = withoutDay(body.slice(verb[0].length)).toLowerCase()
    .replace(/\b(?:breakfast|brunch|lunch|dinner|supper|snack|workout|set|training|session|exercise)s?\b/g, ' ')
    .replace(FILLER, ' ').replace(/[^a-z0-9]+/g, '');
  // Anything else it says ("the last set", "the sauce from lunch") isn't a request to delete an entry.
  if (rest || (/\blast\s+sets?\b/i.test(body))) return null;

  const today = dayKey();
  const date = dateIn(body) ?? today;
  const day = date === today ? 'today' : dayName(date);
  const about = (entry: Meal | Workout) =>
    'slot' in entry
      ? `${entry.slot.toLowerCase()} (${list(entry.items.map((i) => i.name.toLowerCase()))}, ${fmtNum(totals(entry.items).kcal)} kcal)`
      : `${entry.name.toLowerCase()} (${list(entry.exercises.map((e) => e.name))})`;
  const gone = (entry: Meal | Workout): Correction => ({ reply: `Deleted ${day === 'today' ? 'today’s' : `${day}’s`} ${about(entry)}.`, remove: { entry } });

  if (!slot && !workout) {
    if (!latest) return { reply: 'There’s nothing from today’s chat to delete. You can delete older entries in Fuel or Train.' };
    if (!latest.card.saved) return { reply: 'Dropped it. Nothing was logged.', remove: { messageId: latest.id! } };
    const entry = latest.card.kind === 'meal' ? latest.card.meal : workoutOf(s, latest.card.workout);
    // A day's log can hold sets from other messages, so "that" may be only part of it.
    if (entry && !('slot' in entry) && latest.card.kind === 'workout' && entry.exercises.flatMap((e) => e.sets).length > latest.card.workout.exercises.flatMap((e) => e.sets).length) {
      return { reply: 'That’s part of a longer workout today. Say “delete the workout” to remove all of it, or open it from Today to remove some sets.' };
    }
    return entry ? { ...gone(entry), reply: `Deleted ${about(entry)}.` } : null;
  }

  const found: (Meal | Workout)[] = workout ? s.workouts.filter((w) => w.date === date) : s.meals.filter((m) => m.date === date && m.slot === slot);
  if (found.length === 1) return gone(found[0]);
  const what = workout ? 'workout' : slot!.toLowerCase();
  if (found.length > 1) return { reply: `There are ${found.length} ${what} entries for ${day}: ${list(found.map((e) => about(e).replace(/^[^(]*\(|\)$/g, '')))}. Tap the one to delete in ${workout ? 'Train' : 'Fuel'}.` };
  const draft = s.chat.findLast((m) => m.card && !m.card.saved && (workout ? m.card.kind === 'workout' && m.card.workout.date === date : m.card.kind === 'meal' && m.card.meal.slot === slot && m.card.meal.date === date));
  if (draft) return { reply: `Dropped that ${what} card. It was never logged.`, remove: { messageId: draft.id } };
  return { reply: `There’s no ${what} logged for ${day}, so there’s nothing to delete.` };
}

/** Whether a card for another day was told, or moved there, today: "yesterday" still means its date. */
function toldToday(s: State, index: number, date: string) {
  const mine = [s.chat.slice(0, index).findLast((m) => m.role === 'user')];
  for (const m of s.chat.slice(index + 1)) {
    if (m.role === 'user') mine.push(m);
  }
  return mine.some((m) => m?.text && dateIn(m.text) === date);
}

/** The change a follow-up asks for, a question back when it isn't clear, or null when it's a new message. */
export function correct(text: string, s: State): Correction | null {
  const removing = REMOVES.test(text.replace(OPENER, ''));
  if (!removing && !isCorrection(text)) return null;
  const today = dayKey();
  // Entries told today as they are now, newest first, leaving out any deleted since.
  const onCards = new Set(s.chat.flatMap((m) => (!m.card?.saved ? [] : m.card.kind === 'meal' ? [m.card.meal.id] : [workoutOf(s, m.card.workout)?.id])));
  const asked = dateIn(text) ?? today;
  const others = [...s.meals.map((meal) => ({ entry: meal, card: { kind: 'meal', meal, saved: true } as ChatCard })), ...s.workouts.filter((w) => w.finishedAt).map((workout) => ({ entry: workout, card: { kind: 'workout', workout, saved: true } as ChatCard }))]
    .filter(({ entry }) => (entry.date === today || entry.date === asked) && !onCards.has(entry.id))
    .map(({ card }, i) => ({ id: null as string | null, index: -1, card, at: i / 1e6 - 1 }));
  const cards = s.chat
    .flatMap((m, index): { id: string; index: number; card: ChatCard }[] => {
      if (!m.card?.saved) return m.card ? [{ id: m.id, index, card: m.card }] : [];
      if (m.card.kind === 'meal') {
        const { id } = m.card.meal;
        const meal = s.meals.find((x) => x.id === id);
        return meal ? [{ id: m.id, index, card: { ...m.card, meal } }] : [];
      }
      return workoutOf(s, m.card.workout) && m.card.workout.exercises.length ? [{ id: m.id, index, card: m.card }] : [];
    })
    .filter(({ card, index }) => {
      const { date } = card.kind === 'meal' ? card.meal : card.workout;
      return date === today || toldToday(s, index, date);
    })
    // Newest first, counting a corrected entry from its last correction: "sorry, 115 kg" goes on
    // about the same one.
    .map((c) => ({ ...c, id: c.id as string | null, at: Math.max(c.index, s.chat.findIndex((m) => m.id === s.chat[c.index].touched) + 0.5) }))
    .concat(others)
    .sort((a, b) => b.at - a.at);
  const deleted = removing ? deletion(text, s, cards[0]) : null;
  if (deleted) return deleted;
  if (!isCorrection(text)) return null;

  const body = text.replace(OPENER, '');
  const wrong = [...body.matchAll(WRONG)].map((m) => m[1]).join(', ');
  const right = body.replace(WRONG, ' ');
  const named = foodsIn(body);
  const foods = named.length > 0;
  const slot = slotIn(right);
  const date = dateIn(right);
  const aboutMeal = foods || !!slotIn(body);
  const aboutSets = !aboutMeal && (!!matchExercise(body) || /\d\s*[x×]\s*\d|(?:\b|\d)(?:kgs?|lbs?|reps?|sets?|secs?|seconds?|mins?|minutes?|hours?|hrs?|k|kms?|miles?)\b/i.test(body));
  const kind = aboutMeal ? 'meal' : aboutSets ? 'workout' : null;
  const inKind = cards.filter((m) => !kind || m.card.kind === kind);
  // "Actually lunch was 3 eggs" is about lunch, even if a snack came after it.
  // So is "remove the rice from lunch".
  const inSlot = slot ?? (/\bfrom\b/i.test(body) ? slotIn(body) : undefined);
  const sameSlot = foods && inSlot ? inKind.find((m) => m.card.kind === 'meal' && m.card.meal.slot === inSlot) : undefined;
  const adding = ADDS.test(body);
  // "Add 2 eggs for dinner" with no dinner yet is a new meal.
  if (adding && foods && slot && !sameSlot) return null;
  // "Actually 4 rotis" is about the meal with rotis and "squat was 110" about the squats, however
  // much was logged since. "It was…" and "add…" are about the latest entry.
  const says = REFERS_BACK.test(body) || /^(?:please\s+)?(?:change|make|move|switch|set|update|fix|correct)\s+(?:it|that|this)\b/i.test(body);
  const exercises = [matchExercise(right)?.name, matchExercise(wrong)?.name].filter(Boolean);
  const mentions = ({ card }: { card: ChatCard }) =>
    card.kind === 'meal'
      ? card.meal.items.some((i) => named.some((f) => f.name === i.name))
      : card.workout.exercises.some((e) => exercises.includes(e.name) || body.toLowerCase().includes(e.name.toLowerCase()));
  const dayOf = (card: ChatCard) => (card.kind === 'meal' ? card.meal.date : card.workout.date);
  // "Yesterday was 5 rotis" is about yesterday's before it moves today's there.
  // But "it was 2 eggs" right after fixing the rotis means the meal with eggs, if there is one.
  const latest = says && !(inKind[0] && (inKind[0].at !== inKind[0].index || /\d/.test(body)) && !mentions(inKind[0]) && inKind.some(mentions));
  const mentioned = latest || adding ? undefined : (date && inKind.find((m) => dayOf(m.card) === date && mentions(m))) || inKind.find(mentions);
  const target = sameSlot ?? mentioned ?? inKind[0];
  if (kind === 'workout' && exercises.length && !latest && !mentioned && /\b(?:was|were)\b/i.test(body)) {
    return { reply: `I can’t find ${exercises[0]} in what you’ve told me today, so I changed nothing. You can edit older workouts in Train.` };
  }
  // "Actually squat 3x5" with no squats told is a new entry, not a new name for the last one.
  if (kind === 'workout' && matchExercise(right) && !latest && !wrong && !mentioned && setsIn(withoutDay(right), matchExercise(right)).reps) return null;
  // "Actually yesterday I had rice" after a meal without rice is news, not a move.
  if (date && foods && target?.card.kind === 'meal' && !target.card.meal.items.some((i) => named.some((f) => f.name === i.name))) return null;

  if (!target) {
    if (foods || aboutSets) return null;
    return { reply: 'There’s nothing from today’s chat to correct. Tell me what you ate or trained and I’ll log it.' };
  }

  if (!foods && !exercises.length && /\d/.test(body) && !onlyAmount(withoutDay(body))) return { reply: 'I couldn’t tell what that changes, so I left your log as it was.' };
  const { card } = target;
  // "3 eggs, not fried" corrects nothing if there were no eggs.
  if (foods && card.kind === 'meal' && body === text && /,\s*not\b/i.test(body) && !named.some((f) => card.meal.items.some((i) => i.name === f.name))) return null;
  const save = card.saved ? '' : ' Say “yes” or tap Save to log it.';
  if (card.kind === 'meal') {
    const meal = fixMeal(card.meal, right, wrong, adding);
    if (meal) {
      const to = [meal.slot !== card.meal.slot && meal.slot.toLowerCase(), meal.date !== card.meal.date && dayName(meal.date)].filter(Boolean).join(', ');
      const moved = to ? `Moved to ${to}. ` : `Updated your ${meal.slot.toLowerCase()}. `;
      return {
        reply: `${moved}It’s now ${list(meal.items.map((i) => (i.grams ? `${i.name.toLowerCase()} ${i.grams} g` : i.name.toLowerCase())))}, about ${energy(meal.items)}.${save}`,
        change: { messageId: target.id, card: { ...card, meal } },
      };
    }
    if (named.length === 1 && card.meal.items.length > 1 && !removing && !card.meal.items.some((i) => i.name === named[0].name)) return { reply: `Which one was ${named[0].name.toLowerCase()}: ${list(card.meal.items.map((i) => i.name.toLowerCase()))}? Say “replace ${card.meal.items[0].name.toLowerCase()} with ${named[0].name.toLowerCase()}”, or “add ${named[0].name.toLowerCase()}”.` };
    const out = new Set(foodsIn(wrong).map((f) => f.name));
    if (removing && out.size && card.meal.items.every((i) => out.has(i.name))) {
      return card.saved
        ? { reply: `That was all of your ${card.meal.slot.toLowerCase()}, so I deleted it.`, remove: { entry: card.meal } }
        : { reply: 'That was all of it, so I dropped the card. Nothing was logged.', remove: { messageId: target.id! } };
    }
    return { reply: 'I couldn’t tell what to change in that meal. Try “that was breakfast”, “2 eggs, not 3” or “no broccoli”. You can also edit it from Today.' };
  }
  const workout = fixWorkout(card.workout, right, wrong);
  if (workout) {
    const e = workout.exercises.map((x) => `${x.name} ${setsLine(x)}`);
    const moved = workout.date !== card.workout.date ? `Moved to ${dayName(workout.date)}.` : 'Updated.';
    return { reply: `${moved} It’s now ${list(e)}.${save}`, change: { messageId: target.id, card: { ...card, workout } } };
  }
  return { reply: 'I couldn’t tell what to change in those sets. Try “actually 80 kg”, “it was 4 sets” or “bench 4x8 at 75”.' };
}
