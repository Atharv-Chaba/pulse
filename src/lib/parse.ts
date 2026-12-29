// Offline natural-language parser. Used when no Coach backend is configured, so the
// app is usable end to end before the LLM is wired up. Handles phrases like
// "3 eggs, 2 slices sourdough and an oat latte" or "bench 4x8 at 70, dips 3x12".
import { matchExercise } from './exercises';
import { FOODS, FoodInfo, FoodItem, itemFor } from './foods';

export type ParsedSet = { kg: number; reps: number };
export type ParsedExercise = { name: string; sets: ParsedSet[]; unit: 'reps' | 'sec' | 'min' };

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, couple: 2,
};

function titleCase(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

const toKg = (n: number, unit?: string) => (unit && /^lb/i.test(unit) ? Math.round(n * 0.4536 * 2) / 2 : n);

/**
 * One exercise from a phrase, in any of the ways people say it: 'bench 4x8 at 70',
 * '3 sets of 12 push ups', 'pull ups 3 sets 8 reps', 'squat 100kg 5 reps', '70 for 8',
 * '20 push ups', 'plank 60s', '3x45s plank', 'yoga 30 min'.
 */
function parseExercise(segment: string): ParsedExercise | null {
  const s = segment.toLowerCase().replace(/×/g, 'x');
  const ex = matchExercise(s);
  // Weight first, then remove it so its digits are not read as reps.
  const wm = s.match(/(?:\bat|@|\bwith|w\/)\s*(\d+(?:\.\d+)?)\s*(kgs?|lbs?)?\b/) ?? s.match(/(\d+(?:\.\d+)?)\s*(kgs?|lbs?)\b/);
  let kg = wm ? toKg(Number(wm[1]), wm[2]) : 0;
  const rest = wm ? s.replace(wm[0], ' ') : s;
  // "140 for 5": weight for reps, without a unit.
  const forPair = wm ? null : rest.match(/(\d+(?:\.\d+)?)\s*for\s*(\d+)\b/);

  const nxm = rest.match(/(\d+)\s*x\s*(\d+)\s*(s|sec|secs|seconds|m|min|mins|minutes)?\b/);
  const setsOf = rest.match(/(\d+)\s*sets?\s*(?:of|x)?\s*(\d+)/);
  const setsN = rest.match(/(\d+)\s*sets?\b/);
  const repsN = rest.match(/(\d+)\s*(?:reps?|times)\b/);
  const forReps = rest.match(/\bfor\s*(\d+)\b/);
  const dur = rest.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds|m|min|mins|minutes)\b/);
  const bare = rest.match(/\b(\d+)\b/);

  const durUnit = (u?: string) => (u ? (/^m/.test(u) ? 'min' : 'sec') : undefined);
  const unit: ParsedExercise['unit'] =
    ex?.kind === 'flow' ? 'min' : ex?.kind === 'hold' ? 'sec' : durUnit(nxm?.[3]) ?? (dur && !nxm && !setsOf && !repsN ? durUnit(dur[2])! : 'reps');

  let sets = 0;
  let reps = 0;
  if (unit !== 'reps' && dur && !nxm) {
    sets = setsN ? Number(setsN[1]) : 1;
    reps = Number(dur[1]) * (unit === 'min' && /^s/.test(dur[2]) ? 1 / 60 : unit === 'sec' && /^m/.test(dur[2]) ? 60 : 1);
  } else if (nxm) {
    [sets, reps] = [Number(nxm[1]), Number(nxm[2])];
  } else if (setsOf) {
    [sets, reps] = [Number(setsOf[1]), Number(setsOf[2])];
  } else if (repsN) {
    [sets, reps] = [setsN ? Number(setsN[1]) : 1, Number(repsN[1])];
  } else if (forPair) {
    kg = Number(forPair[1]);
    [sets, reps] = [1, Number(forPair[2])];
  } else if (forReps && kg) {
    [sets, reps] = [1, Number(forReps[1])];
  } else if (ex && bare) {
    [sets, reps] = [1, Number(bare[1])];
  } else {
    return null;
  }
  if (!sets || !reps || sets > 20) return null;
  if (!ex && !(nxm || setsOf || repsN || (unit !== 'reps' && dur))) return null;

  const name = ex?.name ?? (titleCase(s.slice(0, s.search(/\d/)).replace(/\b(i|did|then|and|my|some|of|sets?|reps?)\b|[:,]/g, ' ').replace(/\s+/g, ' ').trim()) || 'Exercise');
  return { name, unit, sets: Array.from({ length: sets }, () => ({ kg, reps: Math.round(reps) })) };
}

function matchFood(segment: string): { food: FoodInfo; alias: string } | null {
  const s = ` ${segment.toLowerCase()} `;
  let best: { food: FoodInfo; alias: string } | null = null;
  for (const food of FOODS) {
    for (const alias of food.aliases) {
      if (s.includes(` ${alias} `) || s.includes(` ${alias},`) || s.includes(` ${alias}.`)) {
        if (!best || alias.length > best.alias.length) best = { food, alias };
      }
    }
  }
  return best;
}

function parseFood(segment: string): FoodItem | null {
  const hit = matchFood(segment);
  if (!hit) return null;
  const s = segment.toLowerCase();
  const grams = s.match(/(\d+(?:\.\d+)?)\s*(g|gm|grams?|ml)\b/);
  if (grams) return itemFor(hit.food, Number(grams[1]));

  let qty = 1;
  const num = s.match(/(\d+(?:\.\d+)?)/);
  if (num) qty = Number(num[1]);
  else {
    const word = s.split(/\s+/).find((w) => w in NUMBER_WORDS);
    if (word) qty = NUMBER_WORDS[word];
  }
  let unit = hit.food.unitGrams;
  for (const [u, g] of Object.entries(hit.food.units ?? {})) {
    if (new RegExp(`\\b${u}\\b`).test(s)) unit = g;
  }
  return itemFor(hit.food, qty * unit);
}

export type ParseResult = { foods: FoodItem[]; exercises: ParsedExercise[]; unknown: string[] };

export function parseLog(text: string): ParseResult {
  const segments = text
    .replace(/\bthen\b/gi, ',')
    // "with" separates foods ("chicken with rice") unless it introduces a weight ("4x8 with 70").
    .split(/[,;\n]|\.(?!\d)|\band\b|\bplus\b|\bwith\b(?!\s*\d+(?:\.\d+)?\s*(?:kg|kgs|lb|lbs)?\s*(?:$|[,;.]|\band\b))/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const result: ParseResult = { foods: [], exercises: [], unknown: [] };
  for (const seg of segments) {
    const ex = parseExercise(seg);
    if (ex) { result.exercises.push(ex); continue; }
    const food = parseFood(seg);
    if (food) { result.foods.push(food); continue; }
    if (seg.split(/\s+/).length > 1 || seg.length > 3) result.unknown.push(seg);
  }
  return result;
}

/** Epley estimated one-rep max. */
export function e1rm(kg: number, reps: number) {
  return reps <= 1 ? kg : kg * (1 + reps / 30);
}
