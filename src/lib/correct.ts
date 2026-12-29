// Follow-ups that fix the last thing told to Coach: "correction, that was breakfast",
// "2 eggs, not 3", "no broccoli", "actually 80 kg". They change that entry, not add another.
import { addDays, dayKey, fmtNum, fromKey, longDate } from './dates';
import { matchExercise, unitOf } from './exercises';
import { findFood, FoodItem, totals } from './foods';
import { dateIn, foodsIn, oddSets, setsIn, slotIn, withoutDay } from './parse';
import { workoutOf } from '@/store';
import type { ChatCard, Meal, State, Workout, WorkoutExercise } from '@/store/types';

/** "today", "yesterday" or "Sunday 27 December", to finish "moved to …". */
export function dayName(date: string) {
  const today = dayKey();
  return date === today ? 'today' : date === addDays(today, -1) ? 'yesterday' : longDate(date);
}

/** "3×8 at 60 kg", or every set when they differ: "60 kg × 8, 65 kg × 6". */
export function setsLine({ sets, unit }: Pick<WorkoutExercise, 'sets' | 'unit'>) {
  const [first] = sets;
  const u = unit === 'sec' ? ' sec' : unit === 'min' ? ' min' : '';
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
  return body !== text || REFERS_BACK.test(body) || EDITS.test(body) || /\binstead of\b|,\s*not\b|\b(?:is|was) (?:wrong|incorrect)\b/i.test(body) || /^(?:for\s+)?(?:breakfast|lunch|dinner|snack|yesterday|last night)[.!]?$/i.test(body.trim());
}

export type Correction = { reply: string; change?: { messageId: string; card: ChatCard } };

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function fixMeal(meal: Meal, right: string, wrong: string, adding: boolean): Meal | null {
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
    if (!known && !removed && !adding) items = foods;
    else {
      items = items.map((i) => foods.find((f) => f.name === i.name) ?? i);
      items.push(...foods.filter((f) => !items.some((i) => i.name === f.name)));
    }
  } else if (items.length === 1) {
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

  const old = w.exercises[index];
  const name = named ?? old.name;
  const said = setsIn(withoutDay(right), ex ?? matchExercise(old.name), old.unit);
  const nothing = !said.reps && !said.kgs && (!said.count || said.count === old.sets.length);
  if (nothing && name === old.name) return moved;
  const { reps, kgs } = said;
  const count = reps && reps.length > 1 ? reps.length : said.count ?? (kgs && kgs.length > 1 ? kgs.length : old.sets.length);
  if (!count || reps?.some((x) => !x)) return null;
  const unit = reps ? said.unit : ex ? unitOf(ex) : old.unit;
  // Eight reps of bench aren't eight seconds of plank, so the time has to be said.
  if (!reps && (unit ?? 'reps') !== (old.unit ?? 'reps')) return null;
  const sets = Array.from({ length: count }, (_, i) => {
    const was = old.sets[Math.min(i, old.sets.length - 1)];
    return { ...was, kg: kgs ? kgs[Math.min(i, kgs.length - 1)] : was.kg, reps: reps ? reps[Math.min(i, reps.length - 1)] : was.reps };
  });
  if (oddSets(sets, unit ?? 'reps')) return null;
  return { ...base, exercises: w.exercises.map((e, i) => (i === index ? { ...e, name, unit, sets } : e)) };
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
  if (!isCorrection(text)) return null;
  const today = dayKey();
  // Entries told today as they are now, newest first, leaving out any deleted since.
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
    .map((c) => ({ ...c, at: Math.max(c.index, s.chat.findIndex((m) => m.id === s.chat[c.index].touched) + 0.5) }))
    .sort((a, b) => b.at - a.at);

  const body = text.replace(OPENER, '');
  const wrong = [...body.matchAll(WRONG)].map((m) => m[1]).join(', ');
  const right = body.replace(WRONG, ' ');
  const named = foodsIn(body);
  const foods = named.length > 0;
  const slot = slotIn(right);
  const date = dateIn(right);
  const aboutMeal = foods || !!slotIn(body);
  const aboutSets = !aboutMeal && (!!matchExercise(body) || /\d\s*[x×]\s*\d|(?:\b|\d)(?:kgs?|lbs?|reps?|sets?|secs?|seconds?|mins?|minutes?)\b/i.test(body));
  const kind = aboutMeal ? 'meal' : aboutSets ? 'workout' : null;
  const inKind = cards.filter((m) => !kind || m.card.kind === kind);
  // "Actually lunch was 3 eggs" is about lunch, even if a snack came after it.
  const sameSlot = foods && slot ? inKind.find((m) => m.card.kind === 'meal' && m.card.meal.slot === slot) : undefined;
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
  const latest = says && !(inKind[0] && inKind[0].at !== inKind[0].index && !mentions(inKind[0]) && inKind.some(mentions));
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

  const { card } = target;
  // "3 eggs, not fried" corrects nothing if there were no eggs.
  if (foods && card.kind === 'meal' && body === text && /,\s*not\b/i.test(body) && !named.some((f) => card.meal.items.some((i) => i.name === f.name))) return null;
  const save = card.saved ? '' : ' Tap Save on the card to log it.';
  if (card.kind === 'meal') {
    const meal = fixMeal(card.meal, right, wrong, adding);
    if (meal) {
      const to = [meal.slot !== card.meal.slot && meal.slot.toLowerCase(), meal.date !== card.meal.date && dayName(meal.date)].filter(Boolean).join(', ');
      const moved = to ? `Moved to ${to}. ` : `Updated your ${meal.slot.toLowerCase()}. `;
      const t = totals(meal.items);
      return {
        reply: `${moved}It’s now ${list(meal.items.map((i) => `${i.name.toLowerCase()} ${i.grams} g`))}, about ${fmtNum(t.kcal)} kcal and ${t.protein} g protein.${save}`,
        change: { messageId: target.id, card: { ...card, meal } },
      };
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
