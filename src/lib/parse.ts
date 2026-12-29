// On-device natural-language parser (no AI): "3 eggs, 2 slices sourdough and an oat latte",
// "bench 4x8 at 70, dips 3x12". Words it doesn't use come back in `notes` or `unknown`,
// so the reply can say so instead of dropping them.
import { addDays, dayKey, fmtNum, fromKey } from './dates';
import { Exercise, findExercises, unitOf } from './exercises';
import { findFoods, FoodInfo, FoodItem, Hit, itemFor } from './foods';
import type { MealSlot } from '@/store/types';

type Unit = 'reps' | 'sec' | 'min';
export type ParsedSet = { kg: number; reps: number };
export type ParsedExercise = { name: string; sets: ParsedSet[]; unit: Unit };

export type ParseResult = {
  foods: FoodItem[];
  exercises: ParsedExercise[];
  /** The same foods and sets, apart by day and meal. No date means today, no slot means it wasn't said. */
  meals: { date?: string; slot?: MealSlot; items: FoodItem[] }[];
  workouts: { date?: string; exercises: ParsedExercise[] }[];
  /** Phrases that matched nothing. */
  unknown: string[];
  /** Sentences about what was left out or guessed. */
  notes: string[];
  /** Questions in the message. They are never logged. */
  questions: string[];
};

// ---- Numbers and spelling ------------------------------------------------------

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const N = '\\d+(?:\\.\\d+)?';
const re = (source: string, flags = '') => new RegExp(source, flags);

/** Lowercase, with every number in digits: "a dozen" → 12, "1 1/2" and "one and a half" → 1.5. */
function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”"()[\]]/g, ' ')
    .replace(/[×*]/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/½/g, ' 1/2')
    .replace(/¼/g, ' 1/4')
    .replace(/¾/g, ' 3/4')
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .replace(re(`\\b(${TENS.join('|')})(?:[\\s-]+(${ONES.slice(1, 10).join('|')}))?\\b`, 'g'), (_, t, o) => String((TENS.indexOf(t) + 2) * 10 + (o ? ONES.indexOf(o) : 0)))
    // "one arm row" is a name, not an amount.
    .replace(re(`\\b(${ONES.slice(1).join('|')})\\b(?![\\s-]+(?:arm|leg|hand)(?:ed)?\\b)`, 'g'), (w) => String(ONES.indexOf(w)))
    .replace(/\b(?:an?\s+)?half\s+(?:an?\s+)?dozen(?:\s+of)?\b/g, '6')
    .replace(re(`\\b(?:(${N})|an?)?\\s*dozens?(?:\\s+of)?\\b`, 'g'), (_, n) => ` ${Number(n ?? 1) * 12}`)
    .replace(/\b(?:(\d+)|an?)\s+hundred(?:\s+(?:and\s+)?(\d{1,2})\b)?/g, (_, n, r) => String(Number(n ?? 1) * 100 + Number(r ?? 0)))
    .replace(/\b(?:an?\s+)?(?:couple|pair)(?:\s+of)?\b/g, '2')
    .replace(/\ba\s+few\b/g, '3')
    .replace(/(?:(\d+)(?:\s+(?:and\s+)?|\s*-\s*))?\b([1-4])\/([234568])\b(?!\/)(?:\s+of(?:\s+an?)?\b)?/g, (all, whole, a, b) =>
      Number(a) < Number(b) ? String(Math.round((Number(whole ?? 0) + Number(a) / Number(b)) * 1000) / 1000) : all)
    .replace(/\b(\d+)\s+and\s+(?:a\s+)?half\b/g, '$1.5')
    .replace(/\b(\d+)\s+(cups?|tbsps?|tsps?|scoops?|slices?|bowls?|glass(?:es)?|plates?|minutes?|mins?|hours?)\s+and\s+a\s+half\b/g, '$1.5 $2')
    .replace(/\ban?\s+(cup|scoop|slice|bowl|glass|plate|minute|hour)\s+and\s+a\s+half\b/g, '1.5 $1')
    .replace(/\b(?:a\s+)?half\b(?!\s+(?:squat|marathon|kneeling))(?:\s+of)?(?:\s+(?:an?|the)\b)?/g, '0.5')
    .replace(/\b(?:a\s+)?quarter\b(?:\s+of)?(?:\s+(?:an?|the)\b)?/g, '0.25')
    .replace(/\btable\s?spoons?(?:ful)?\b/g, 'tbsp')
    .replace(/\btea\s?spoons?(?:ful)?\b/g, 'tsp')
    .replace(/\bmac(?:aroni)?\s*(?:and|&|n)\s*cheese\b/g, 'mac cheese')
    .replace(/\b(coffee|tea)\s+with\s+(?:(?:a\s+)?(?:little|splash|dash|bit|drop)\s+(?:of\s+)?)?milk\b/g, 'milk $1')
    .replace(re(`(${N})\\s*(m|mins?|minutes?)\\s+and\\s+(\\d+)\\s*(?=s(?:ecs?|econds?)?\\b)`, 'g'), '$1 $2 $3 ')
    .replace(re(`(${N})\\s*(h|hrs?|hours?)\\s+and\\s+(\\d+)\\s*(?=m(?:ins?|inutes?)?\\b)`, 'g'), '$1 $2 $3 ');
}

/** "70 for 8, 8, 6" → "70 for 8/8/6", so the commas between rep counts don't split the phrase. */
function joinCounts(text: string) {
  return text.replace(
    re(`(x\\s*|\\b)${N}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${N}(?![\\d.:]))+(?=\\s*(?:$|[,;.\\n@]|(?:and|at|for|with|on|then|kgs?|lbs?|reps?)\\b))`, 'g'),
    (all, x) => {
      const joined = all.replace(/\s*,\s*(?:and\s+)?|\s+and\s+/g, '/');
      // "4x8, 70": one number after sets and reps is the weight.
      return x && joined.split('/').length < 3 ? all : joined;
    });
}

// ---- Words that carry no information ---------------------------------------------

const wordSet = (words: string) => new Set(words.split(' '));
const SILENT = wordSet(
  "i i'm i've i'll im ive we me my mine you a an the this that that's it it's its was were is are be been being am had have has having ate eat eaten eating drank drink drinking got get took take made make did do done doing just so also too then and or plus with of for to in on at as from by some about around roughly approx approximately like really very only more extra please log logged add added record save put track today now later earlier meal food foods went go going gym workout worked out trained training train session exercise exercises home finished completed complete managed hit each per x set sets rep reps time times ok okay hey hi hello coach pulse should would could change set update fix correct correction wrong incorrect instead actually sorry oops right total all altogether together after before first next last finally again there here them they those these well yes yeah um hmm ish size sized serving portion"
);
/** How a food was made, when that doesn't change the table's value much. */
const PREPARED = wordSet('grilled boiled cooked steamed baked roasted roast poached scrambled fresh plain hot cold warm homemade ripe sliced chopped diced medium large hard soft toasted whole tasty nice good pieces piece unit units');
/** After a food's name these qualify it; other nouns make it a different dish ("egg biryani"). */
const QUALIFIER = wordSet('raw dry dried uncooked frozen fried deep pan big small huge tiny organic leftover leftovers spicy sweet salted unsalted unsweetened sweetened skinless boneless lean yesterday early late quickly slowly alone outside without no not because while when which but over under between during minus except than approx maybe probably think guess post pre morning evening night afternoon');

const words = (s: string) => s.match(/[a-z0-9][a-z0-9'.:%/-]*[a-z0-9%]|[a-z0-9]/g) ?? [];
const said = (s: string) => words(s.replace(/\//g, ', ')).filter((w) => !SILENT.has(w));
const quote = (s: string) => `“${s.replace(/\//g, ', ').replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')}”`;

// ---- Days and meals --------------------------------------------------------------

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const PART = "(?:\\s+(morning|afternoon|evening|night))?(?:'s)?";
const WHEN = re(
  `(?:\\b(?:on|from|for)\\s+)?\\b(?:(?:the\\s+)?(day before yesterday)|(yesterday)${PART}|(last night)|(today|tonight|this (?:morning|afternoon|evening))(?:'s)?|(\\d+|an?)\\s+days?\\s+ago|(?:last\\s+|this\\s+)?(${DAYS.join('|')})${PART}|(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}|${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?)\\b\\s*[:,-]?`,
  'g'
);
const SLOT = /(?:\b(?:for|at|as|my|during)\s+)*\b(breakfast|brunch|lunch|dinner|supper|snack)s?\b(?!\s+bars?\b)(?:'s)?\s*[:-]?/g;
const SLOTS: Record<string, MealSlot> = { breakfast: 'Breakfast', brunch: 'Lunch', lunch: 'Lunch', dinner: 'Dinner', supper: 'Dinner', snack: 'Snack' };
const HINTS: Record<string, MealSlot> = { morning: 'Breakfast', afternoon: 'Lunch', evening: 'Dinner', night: 'Dinner' };

type When = { date: string; hint?: MealSlot };

function readWhen(m: RegExpMatchArray): When {
  const today = dayKey();
  const part = m[0].match(/morning|afternoon|evening|night/)?.[0];
  const hint = part ? HINTS[part] : undefined;
  if (m[1]) return { date: addDays(today, -2), hint };
  if (m[2] || m[4]) return { date: addDays(today, -1), hint };
  if (m[5]) return { date: today, hint };
  if (m[6]) return { date: addDays(today, -(Number(m[6]) || 1)), hint };
  if (m[7]) {
    const back = (fromKey(today).getDay() - DAYS.indexOf(m[7]) + 7) % 7;
    return { date: addDays(today, -(back || (/last/.test(m[0]) ? 7 : 0))), hint };
  }
  // A day and month: the latest one that isn't in the future.
  const month = MONTHS.indexOf((m[10] ?? m[11]).slice(0, 3));
  const day = Number(m[9] ?? m[12]);
  const year = fromKey(today).getFullYear();
  const key = dayKey(new Date(year, month, day));
  return { date: key > today ? dayKey(new Date(year - 1, month, day)) : key, hint };
}

/** The day a message names ("yesterday", "on Monday"), if any. */
export function dateIn(text: string): string | undefined {
  const m = [...normalize(text).matchAll(WHEN)][0];
  return m && readWhen(m).date;
}

/** The text without the day it names, so "27 December" isn't read as an amount. */
export const withoutDay = (text: string) => normalize(text).replace(WHEN, ' ');

/** The meal a message names ("an apple for dinner"), if any. */
export function slotIn(text: string): MealSlot | undefined {
  const m = [...text.toLowerCase().matchAll(SLOT)][0];
  return m && SLOTS[m[1]];
}

type Piece = { text: string; when?: When; slot?: MealSlot };

/**
 * Gives each piece the day or meal it belongs to. "Breakfast: eggs, toast" names it first and
 * covers what follows; "eggs, toast for breakfast" names it last and covers what came before.
 */
function spread<K extends 'when' | 'slot'>(pieces: Piece[], key: K, marker: RegExp, value: (m: RegExpMatchArray) => Piece[K]): Piece[] {
  const empty = (s: string) => !said(s.replace(SLOT, ' ').replace(/['s]*$/, '')).length;
  const cut = pieces.flatMap((p) => {
    const ms = [...p.text.matchAll(marker)];
    if (ms.length < 2) return [p];
    const leads = empty(p.text.slice(0, ms[0].index));
    const at = leads ? ms.slice(1).map((m) => m.index) : ms.slice(0, -1).map((m) => m.index + m[0].length);
    return [0, ...at].map((from, i) => ({ ...p, text: p.text.slice(from, at[i]) }));
  });
  let current: Piece[K] | undefined;
  let last: Piece[K] | undefined;
  let waiting: Piece[] = [];
  const settle = (v: Piece[K] | undefined) => {
    for (const p of waiting) p[key] = v as Piece[K];
    waiting = [];
  };
  const out: Piece[] = [];
  for (const p of cut) {
    const m = [...p.text.matchAll(marker)][0];
    if (!m) {
      const next = { ...p };
      if (current) next[key] = current;
      else waiting.push(next);
      out.push(next);
      continue;
    }
    const before = p.text.slice(0, m.index);
    const after = p.text.slice(m.index + m[0].length);
    const next = { ...p, text: `${before} ${after}` };
    next[key] = value(m);
    if (empty(before) && (!empty(after) || !waiting.length || /:\s*$/.test(m[0]))) {
      settle(last);
      current = next[key];
    } else {
      settle(next[key]);
      current = undefined;
    }
    last = next[key];
    out.push(next);
  }
  settle(last);
  return out;
}

// ---- Questions -------------------------------------------------------------------

const REQUEST = /^\s*(?:(?:hey|hi|hello|ok|okay|coach|pulse|and|so|but|please)\b[\s,!]*)*(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:log|add|record|save|track)\b/;
const ASKS = /^\s*(?:(?:hey|hi|hello|ok|okay|coach|pulse|and|so|but|please)\b[\s,!]*)*(?:how|why|who|which|where|whats|what(?! i (?:ate|had|did))|when (?:do|should|is|can|will)|should|(?:can|could|would|will|do|does|did|am|is|are|was|were|have|has) (?:i|we|you|my|it|this|that|there)\b.*\?|(?:can|could|do|did|am|should) (?:i|we)\b|(?:tell|show|give|help) me|suggest|recommend|explain)\b/;
const LEFT = /\b(?:protein|calories?|kcal|carbs?|fat|macros?)\s+(?:is\s+|are\s+|do i have\s+)?(?:left|remaining)\b/;

/** Whether a sentence asks something. "Can you log 2 eggs?" is a request, so it isn't one. */
export function isQuestion(sentence: string) {
  const s = sentence.toLowerCase().replace(/’/g, "'").replace(/\bwhat's\b/g, 'whats');
  return !REQUEST.test(s) && (/\?\s*$/.test(s) || ASKS.test(s) || LEFT.test(s));
}

const sentences = (text: string) => text.match(/(?:[^.!?\n]|\.(?=\d))+[.!?\n]*/g) ?? [];

// ---- Exercises -------------------------------------------------------------------

/** What one phrase says about sets, before deciding what each number means. */
type SetsSaid = {
  kgs?: number[];
  sets?: number;
  /** Reps, or seconds when `timed`. */
  vals?: number[];
  /** Said as a time: whole minutes, or with seconds. */
  timed?: 'min' | 'sec';
  /** "3x8" or "60x8": the first number is sets or a weight. */
  pair?: [number, number[]];
  bare: number[][];
  /** Rest times, RPE and other phrases that aren't stored. */
  extra: string[];
  left: string;
};

const LIST = `${N}(?:/${N})*`;
const nums = (s: string) => s.split('/').map(Number);
const toKg = (n: number, unit?: string) => (unit && /^(?:lb|pound)/.test(unit) ? Math.round(n * 0.4536 * 2) / 2 : n);
/** "1 min 30 sec", "1:30" and "90s" become "90~s"; whole minutes become "120~m". */
function markTimes(s: string, clock: boolean) {
  return s
    .replace(re(`(${N})\\s*(?:h|hrs?|hours?)\\b(?:\\s*(\\d+)\\s*(?:m|mins?|minutes?)\\b)?`, 'g'), (_, h, m) => `${Math.round(Number(h) * 3600 + Number(m ?? 0) * 60)}~m`)
    .replace(re(`(${N})\\s*(?:m|mins?|minutes?)\\s*(\\d+)\\s*(?:s|secs?|seconds?)\\b`, 'g'), (_, m, x) => `${Math.round(Number(m) * 60 + Number(x))}~s`)
    .replace(/(\d{1,2}):([0-5]\d)(?!\d)(?:\s*(?:mins?|minutes?)\b)?/g, (all, m, x) => (clock ? `${Number(m) * 60 + Number(x)}~s` : all))
    .replace(re(`(${N})\\s*(?:mins?|minutes?)\\b`, 'g'), (_, m) => `${Math.round(Number(m) * 60)}~${Number(m) % 1 ? 's' : 'm'}`)
    // "400m" is a distance.
    .replace(re(`(${N})\\s*m\\b`, 'g'), (all, m) => (Number(m) < 100 ? `${Math.round(Number(m) * 60)}~${Number(m) % 1 ? 's' : 'm'}` : all))
    .replace(re(`(${N})\\s*(?:s|secs?|seconds?)\\b`, 'g'), '$1~s');
}
const plainTimes = (s: string) => s.replace(/(\d+)~([sm])/g, (_, n, u) => (u === 'm' ? `${Number(n) / 60} min` : `${n} sec`));

function readSets(text: string, clock: boolean): SetsSaid {
  let s = ` ${markTimes(text, clock)} `;
  const out: SetsSaid = { bare: [], extra: [], left: '' };
  const take = (pattern: string) => {
    const m = s.match(re(pattern));
    if (m) s = s.replace(m[0], ' | ');
    return m;
  };
  const T = `(${N})~([sm])`;
  for (const p of [`(?:with\\s+)?${T}\\s*(?:of\\s+)?rests?\\b(?:\\s+(?:between|in between)(?:\\s+sets)?)?`, `(?:with\\s+)?\\brest(?:ing|ed)?\\s*(?:of|for|was|:)?\\s*${T}(?:\\s+between(?:\\s+sets)?)?`, `@?\\s*\\brpe\\s*${N}`, `@?\\s*${N}\\s*(?:rpe|rir)\\b`, `(?:\\b(?:for|in)\\s+)?${N}\\s*(?:k|kms?|kilomet(?:er|re)s?|miles?|mi|met(?:er|re)s?|m|steps?)\\b`]) {
    for (let m = take(p); m; m = take(p)) out.extra.push(plainTimes(m[0]).trim());
  }
  // Weight with a unit, then "at 70".
  let m = take(`(?:(?:\\b(?:at|with|of|using)|@|w/|\\+)\\s*(?:an?\\s+)?)?(${LIST})\\s*(kgs?|kilos?|lbs?|pounds?)\\b`);
  if (m) out.kgs = nums(m[1]).map((n) => toKg(n, m![2]));
  else if ((m = take(`(?:\\b(?:at|with)|@|w/)\\s*(${LIST})(?![\\d./~:-])(?!\\s*(?:reps?|sets?|times|x)\\b)`))) out.kgs = nums(m[1]);

  const timed = (secs: string, u: string) => {
    out.vals = [Number(secs)];
    out.timed = u === 'm' ? 'min' : 'sec';
  };
  if ((m = take(`${T}\\s*x\\s*(\\d+)(?![\\d.])`))) {
    timed(m[1], m[2]);
    out.sets = Number(m[3]);
  } else if ((m = take(`(\\d+)\\s*(?:x|(?:sets?|rounds?)\\s*(?:of|x|for)?)\\s*${T}`))) {
    timed(m[2], m[3]);
    out.sets = Number(m[1]);
  } else if (out.kgs && (m = take(`(?:^|\\|)\\s*x\\s*(${LIST})(?:\\s*x\\s*(\\d+))?(?![\\d.])`))) {
    // "60 kg x 8 x 3": weight, reps, sets.
    out.vals = nums(m[1]);
    if (m[2]) out.sets = Number(m[2]);
  } else if ((m = take(`(${N})\\s*x\\s*(\\d+)\\s*x\\s*(${N})(?![\\d.])`))) {
    const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
    out.vals = [b];
    if (a > 10 && c <= 10 && !out.kgs) [out.kgs, out.sets] = [[a], c];
    else {
      out.sets = a;
      if (!out.kgs) out.kgs = [c];
      else out.bare.push([c]);
    }
  } else if ((m = take(`(${N})\\s*(?:x|by)\\s*(${LIST})(?![\\d.])(?:\\s*reps?\\b)?`))) out.pair = [Number(m[1]), nums(m[2])];
  else if ((m = take(`(\\d+)\\s*(?:sets?|rounds?)\\s*(?:of|x)?\\s*(${LIST})(?![\\d.~])(?!\\s*(?:kgs?|lbs?))(?:\\s*(?:reps?|times)\\b)?`))) {
    out.sets = Number(m[1]);
    out.vals = nums(m[2]);
  }
  if (!out.sets && (m = take(`(\\d+)\\s*(?:sets?|rounds?)\\b`))) out.sets = Number(m[1]);
  if (!out.vals && !out.pair) {
    if ((m = take(`(${LIST})\\s*(?:reps?|times)\\b`))) out.vals = nums(m[1]);
    else if (!out.kgs && (m = take(`(${N})\\s*for\\s*(${LIST})(?![\\d.~])`))) {
      out.kgs = [Number(m[1])];
      out.vals = nums(m[2]);
    } else if ((m = take(T))) timed(m[1], m[2]);
  }
  for (;;) {
    const b = s.match(re(`(^|[\\s|])(${LIST})(?=[\\s|,]|$)`));
    if (!b) break;
    s = s.replace(b[0], `${b[1]} `);
    out.bare.push(nums(b[2]));
  }
  out.left = said(plainTimes(s)).join(' ');
  return out;
}

/** What a phrase settles about an exercise. Anything it doesn't say is missing. */
type SetsRead = { count?: number; reps?: number[]; kgs?: number[]; unit: Unit; notes: string[] };

function settle(g: SetsSaid, ex: Exercise | undefined, unitWas?: Unit): SetsRead {
  const unit: Unit = ex ? (unitOf(ex) === 'reps' && g.timed ? g.timed : unitOf(ex)) : g.timed ?? unitWas ?? 'reps';
  const notes: string[] = [];
  const weighted = !ex || ex.kind === 'load';
  let { kgs, sets, vals } = g;
  const unused: number[][] = [];
  const bare = g.bare.map((x) => [...x]);

  if (g.pair) {
    const [a, bs] = g.pair;
    const whole = Number.isInteger(a);
    if (!whole || sets !== undefined || (weighted && !kgs && !bare.length && a !== bs.length && (a > 10 || bs.length > 1))) {
      // "60x8" is weight × reps, the way the Train screen writes it.
      if (kgs) unused.push([a]);
      else kgs = [a];
      vals = bs;
    } else if (!weighted && a > 10 && bs.length === 1 && bs[0] <= 10) {
      // Nobody does 20 sets of 3 push-ups.
      [sets, vals] = [bs[0], [a]];
    } else {
      [sets, vals] = [a, bs];
      if (weighted && !kgs && !bare.length && a >= 8 && a !== bs.length) notes.push(`I read ${a}x${bs[0]} as ${a} sets of ${bs[0]}. If ${a} was the weight, say “actually ${a} kg x ${bs[0]}”.`);
    }
  }
  if (!vals && bare.length) {
    const flat = bare.length > 1 ? bare.flat() : bare[0];
    const [first, ...rest] = flat;
    if (weighted && !kgs && (rest.length ? first > 20 && first >= 2 * Math.max(...rest) : first > 30)) {
      // "bench 70 8 8 6" and "bench 70, 8".
      kgs = [first];
      if (rest.length) vals = rest;
    } else if (bare.length === 1 || !weighted) vals = flat;
    else unused.push(...bare);
    bare.length = 0;
  }
  if (vals && vals.length > 1 && weighted && !kgs && !sets && !g.pair && !g.timed && vals[0] > 20 && vals[0] >= 2 * Math.max(...vals.slice(1))) {
    // "bench 70, 8 reps"
    kgs = [vals[0]];
    vals = vals.slice(1);
  }
  for (const b of bare) {
    if (!kgs && unit === 'reps' && (b.length === 1 || b.length === (sets ?? vals?.length))) kgs = b;
    else unused.push(b);
  }
  if (unused.length) notes.push(`I didn’t use ${unused.map((u) => quote(u.join('/'))).join(' or ')}.`);
  if (vals && unit === 'min') vals = vals.map((v) => (g.timed ? Math.max(1, Math.round(v / 60)) : v));
  return { count: sets, reps: vals?.map(Math.round), kgs, unit, notes };
}

/** What a correction such as "3 sets", "80 kg" or "2 min" says about an exercise. */
export function setsIn(text: string, ex: Exercise | undefined, unitWas?: Unit): SetsRead {
  let s = normalize(text);
  for (const h of findExercises(s).reverse()) s = `${s.slice(0, h.start)} ${s.slice(h.end)}`;
  return settle(readSets(joinCounts(s).replace(/,/g, ' '), true), ex, unitWas);
}

export const MAX_SETS = 20;
const MAX_KG = 500;

/** Why sets can't be right, or null. */
export function oddSets(sets: ParsedSet[], unit: Unit): string | null {
  if (sets.length > MAX_SETS) return `${sets.length} sets`;
  const kg = Math.max(...sets.map((x) => x.kg));
  if (kg > MAX_KG) return `${fmtNum(kg)} kg`;
  const reps = Math.max(...sets.map((x) => x.reps));
  if (reps > (unit === 'reps' ? 500 : unit === 'sec' ? 3600 : 600)) return `${fmtNum(reps)} ${unit}`;
  return null;
}

/** An exercise being read: later phrases without a name ("70 kg", "65x6") still belong to it. */
type Draft = { ex?: Exercise; name: string; groups: SetsSaid[]; piece: Piece };

const hasReps = (g: SetsSaid) => !!(g.vals || g.pair);

function follow(d: Draft, g: SetsSaid) {
  const prev = d.groups.at(-1)!;
  const clash = (g.kgs && prev.kgs) || (g.sets && prev.sets) || (hasReps(g) && hasReps(prev));
  if (clash) {
    d.groups.push(g);
    return;
  }
  d.groups[d.groups.length - 1] = { ...prev, ...g, bare: [...prev.bare, ...g.bare], extra: [...prev.extra, ...g.extra], left: `${prev.left} ${g.left}`.trim() };
}

function finish(d: Draft, notes: string[]): ParsedExercise | null {
  const sets: ParsedSet[] = [];
  let unit: Unit = 'reps';
  let noKg = false;
  for (const g of d.groups) {
    const r = settle(g, d.ex);
    notes.push(...r.notes);
    const ignored = [...g.extra, ...(g.left ? [g.left] : [])];
    if (ignored.length) notes.push(`For ${d.name} I didn’t use ${ignored.map(quote).join(' or ')}.`);
    if (!r.reps?.length || r.reps.some((x) => !x) || r.count === 0) {
      if (sets.length) notes.push('One of the sets had no reps, so I left it out.');
      continue;
    }
    if (d.ex?.kind === 'hold' && !g.timed && Math.max(...r.reps) < 10) {
      notes.push(`Is that seconds or minutes? Try “${d.name.toLowerCase()} ${r.reps[0]} min”.`);
      return null;
    }
    unit = r.unit;
    const { reps } = r;
    const kgs = r.kgs ?? (sets.length ? [sets.at(-1)!.kg] : [0]);
    noKg ||= !r.kgs && !sets.length;
    const n = reps.length > 1 ? reps.length : r.count ?? Math.max(reps.length, kgs.length);
    if (r.count && r.count !== n) notes.push(`You said ${r.count} sets of ${d.name} but gave ${n} rep counts, so I logged ${n}.`);
    if (kgs.length > 1 && kgs.length !== n) notes.push(`You gave ${kgs.length} weights for ${n} sets of ${d.name}. Check them after you save.`);
    if (n > MAX_SETS) {
      notes.push(`${n} sets of ${d.name} looks wrong, so I left it out.`);
      return null;
    }
    for (let i = 0; i < n; i++) sets.push({ kg: kgs[Math.min(i, kgs.length - 1)], reps: reps[Math.min(i, reps.length - 1)] });
  }
  if (!sets.length) {
    const kg = d.groups[0] && settle(d.groups[0], d.ex).kgs?.[0];
    const eg = d.ex?.kind === 'hold' ? '3x45 sec' : d.ex?.kind === 'flow' ? '20 min' : `3x8${kg ? ` at ${kg}` : ''}`;
    notes.push(`I need the ${d.ex?.kind === 'hold' || d.ex?.kind === 'flow' ? 'time' : 'sets and reps'} for ${d.name}. Try “${d.name.toLowerCase()} ${eg}”.`);
    return null;
  }
  const odd = oddSets(sets, unit);
  if (odd) {
    notes.push(`${odd} for ${d.name} looks wrong, so I left it out. Check the number and send it again.`);
    return null;
  }
  if (noKg && d.ex?.kind === 'load') notes.push(`You didn’t give a weight for ${d.name}. Say “actually 40 kg” to set one.`);
  return { name: d.name, unit, sets };
}

// ---- Foods -----------------------------------------------------------------------

/** Grams (or ml) in the units of weight and volume people type. */
const MASS: [string, number][] = [
  ['kgs?|kilos?|kilograms?', 1000],
  ['g|gms?|gr|grams?', 1],
  ['fl\\.?\\s*oz|fluid ounces?', 29.57],
  ['oz|ounces?', 28.35],
  ['lbs?|pounds?', 453.6],
  ['ml|millilit(?:er|re)s?', 1],
  ['cl', 10],
  ['l|lit(?:er|re)s?', 1000],
];
const MASS_RE = `(${N})\\s*(${MASS.map(([u]) => u).join('|')})\\b`;
/** Rough sizes for a unit a food has no figure for. */
const USUAL: Record<string, number> = { cup: 150, bowl: 250, plate: 300, glass: 250, mug: 300, bottle: 500, can: 330, tin: 330, tbsp: 15, spoon: 15, tsp: 5, handful: 30, scoop: 30, katori: 150, slice: 30, pint: 568, shot: 30, fillet: 150, strip: 10, rasher: 15, square: 10 };
const UNIT_RE = `(${Object.keys(USUAL).join('|')}|whole|breast|piece)(?:e?s|ful)?\\b`;
const MAX_GRAMS = 2000;
const MAX_KCAL = 3000;

type Amount = { grams: number; rest: string; notes: string[] };

function readAmount(text: string, food: FoodInfo): Amount {
  let s = text;
  const notes: string[] = [];
  const take = (pattern: string) => {
    const m = s.match(re(pattern));
    if (m) s = s.replace(m[0], ' ');
    return m;
  };
  const done = (grams: number): Amount => ({ grams, rest: s, notes });
  const ignore = (m: RegExpMatchArray | null) => m && notes.push(`For ${food.name} I didn’t use ${quote(m[0])}.`);

  // Clock times and "30 g protein" are not amounts of the food.
  ignore(take(`(?:\\bat\\s+)?\\b\\d{1,2}(?::\\d\\d)?\\s*[ap]\\.?m\\b`));
  ignore(take(`(?:\\bat\\s+)?\\b\\d{1,2}:\\d\\d\\b`));
  ignore(take(`\\bat\\s+\\d+\\b(?!\\s*[a-z])`));
  ignore(take(`${N}\\s*g(?:rams?)?\\s*(?:of\\s+)?(?:protein|carbs?|fat|fib(?:er|re))\\b`));

  let m = take(`(${N})\\s*(?:kcals?|cals?|calories?|calorie)\\b`);
  if (m) return done((Number(m[1]) / food.kcal) * 100);

  m = take(`(?:(${N})\\s*(?:x\\s*)?\\s)?${MASS_RE}`) ?? take(`(${N})\\s*x\\s*${MASS_RE}`);
  if (m) {
    const grams = Number(m[2]) * MASS.find(([u]) => re(`^(?:${u})$`).test(m![3]))![1];
    const each = !m[1] && /\beach\b/.test(s) ? take(`(${N})`) : null;
    return done(grams * Number(m[1] ?? each?.[1] ?? 1));
  }

  // "2 cups", "a cup", and "eggs x3" or "3x eggs".
  m = take(`(?:(${N})\\s*(?:x\\s*)?(?:(?:big|small|large|heaped|level|medium|full)\\s+)?)?\\b${UNIT_RE}`);
  let qty = m?.[1] ? Number(m[1]) : 1;
  let unit = m?.[2];
  if (!m?.[1]) {
    const n = take(`\\bx\\s*(${N})(?![\\d.])`) ?? take(`(${N})(?:\\s*x\\b)?`);
    if (n) qty = Number(n[1]);
    else if (!unit) return done(food.unitGrams);
  }
  // "whole" with a food that has no whole size is just "one".
  if (unit && !food.units?.[unit] && /^(?:whole|breast|piece)$/.test(unit)) unit = undefined;
  if (!unit && qty < 1 && food.units?.whole) unit = 'whole';
  if (unit) {
    const known = food.units?.[unit];
    if (!known) notes.push(`I counted a ${unit} of ${food.name.toLowerCase()} as ${USUAL[unit]} g, which is a guess.`);
    return done(qty * (known ?? USUAL[unit]));
  }
  const each = food.piece ?? food.unitGrams;
  if (qty >= 30 && qty * each > MAX_GRAMS) {
    notes.push(`I read “${qty}” as ${qty} g of ${food.name.toLowerCase()}.`);
    return done(qty);
  }
  return done(qty * each);
}

/** One food's part of a phrase. `text` has the name replaced by "|". */
function readFood(text: string, whole: string, food: FoodInfo, out: ParseResult): FoodItem | null {
  const { grams, rest, notes } = readAmount(text, food);
  const [before, after = ''] = rest.split(/\|(.*)/s);
  const extra = (s: string) => said(s).filter((w) => !PREPARED.has(w));
  const tail = extra(after);
  // "egg biryani" is not eggs, and a wrong number is worse than none.
  const joined = words(after).find((w) => !PREPARED.has(w));
  if (tail.length && joined === tail[0] && /^[a-z]/.test(joined) && !QUALIFIER.has(joined)) {
    out.unknown.push(whole.trim());
    return null;
  }
  if (!grams) {
    out.unknown.push(whole.trim());
    return null;
  }
  const item = itemFor(food, grams);
  if (grams > MAX_GRAMS || item.kcal > MAX_KCAL) {
    out.notes.push(`${quote(whole)} comes to ${fmtNum(grams)} g and ${fmtNum(item.kcal)} kcal, which looks wrong, so I left it out. Send it again with the amount, such as “200 g ${food.name.toLowerCase()}”.`);
    return null;
  }
  out.notes.push(...notes);
  const unused = [extra(before).join(' '), tail.join(' ')].filter(Boolean);
  if (unused.length) out.notes.push(`For ${food.name} I didn’t use ${unused.map(quote).join(' or ')}.`);
  return item;
}

// ---- Putting it together -----------------------------------------------------------

// "with" separates foods ("chicken with rice") unless it introduces a weight ("4x8 with 70").
const SPLIT = re(
  `[,;\\n&]|\\.(?!\\d)|\\+(?!\\s*${N}\\s*(?:kgs?|lbs?)\\b)|(?:\\b(?:and|plus|then|along with|followed by|with)\\b|\\bw/)(?!\\s*${N}\\s*(?:kgs?|lbs?)?\\s*(?:$|[,;.]|\\band\\b))`
);
const NEGATED = /\b(?:didn't|didnt|did not|don't|dont|haven't|havent|have not|never|no|not|skipped|skip|missed|couldn't|wasn't)\b/;
/** Minutes of these are not training. */
const NOT_TRAINING = /\b(?:sle(?:pt|ep)|nap(?:ped)?|rest(?:ed)?|sat|commute|drive|drove|wait(?:ed)?|fast(?:ed)?|work(?:ed)?(?!\s*out)|cook(?:ed)?)\b/;

type Named = Hit<{ ex: Exercise; food?: undefined } | { food: FoodInfo; ex?: undefined }>;

function namesIn(text: string): Named[] {
  const all: Named[] = [
    ...findExercises(text).map((h) => ({ ...h, of: { ex: h.of } })),
    ...findFoods(text).map((h) => ({ ...h, of: { food: h.of } })),
  ].sort((a, b) => b.end - b.start - (a.end - a.start));
  const kept: Named[] = [];
  for (const h of all) if (!kept.some((k) => h.start < k.end && h.end > k.start)) kept.push(h);
  return kept.sort((a, b) => a.start - b.start);
}

/** Cuts "2 eggs 1 toast" or "bench 3x8 60 squat 5x5 100" into one phrase for each name. */
function cutByName(text: string): { text: string; hits: Named[] }[] {
  const groups: Named[][] = [];
  for (const h of namesIn(text)) {
    const last = groups.at(-1);
    const same = last && last[0].of.food === h.of.food && last[0].of.ex === h.of.ex;
    if (same) last.push(h);
    else groups.push([h]);
  }
  if (groups.length < 2) return [{ text, hits: groups[0] ?? [] }];
  const cuts: number[] = [];
  const amountsLast = /\d/.test(text.slice(groups.at(-1)!.at(-1)!.end));
  for (let i = 0; i + 1 < groups.length; i++) {
    const from = groups[i].at(-1)!.end;
    const to = groups[i + 1][0].start;
    const between = text.slice(from, to);
    const counted = /\d/.test(text.slice(cuts.at(-1) ?? 0, groups[i][0].start));
    const digit = between.search(/\d/);
    const keeps = !counted && (amountsLast || !!groups[i][0].of.ex);
    cuts.push(digit < 0 || keeps ? to : from + digit);
  }
  return [0, ...cuts].map((start, i) => {
    const end = cuts[i] ?? text.length;
    return { text: text.slice(start, end), hits: groups[i].map((h) => ({ ...h, start: h.start - start, end: h.end - start })) };
  });
}

function read(text: string, loose: boolean): ParseResult {
  const out: ParseResult = { foods: [], exercises: [], meals: [], workouts: [], unknown: [], notes: [], questions: [] };
  let body = '';
  for (const s of sentences(text)) {
    if (!loose && isQuestion(s)) out.questions.push(s.trim());
    else body += s.replace(/[?!]+\s*$/, '. ');
  }
  const clean = joinCounts(normalize(body).replace(/\b(?:last|this|past)\s+week(?:end)?\b|\bthe other day\b/g, (m) => {
    out.notes.push(`I can’t tell which day ${quote(m)} was, so say the day, such as “that was yesterday”.`);
    return ' ';
  }));
  let pieces: Piece[] = clean
    .split(SPLIT)
    .flatMap((s) => s.split(/\/(?=[a-z])/))
    .filter((s) => s.trim())
    .map((s) => ({ text: s }));
  pieces = spread(pieces, 'when', WHEN, readWhen);
  pieces = spread(pieces, 'slot', SLOT, (m) => SLOTS[m[1]]);

  const foods: { item: FoodItem; piece: Piece }[] = [];
  const drafts: Draft[] = [];
  let open: Draft | null = null;
  for (const whole of pieces) {
    if (!loose && NEGATED.test(whole.text) && namesIn(whole.text).some((h) => h.start > whole.text.search(NEGATED))) {
      const at = whole.text.search(NEGATED);
      out.notes.push(`I didn’t log ${quote(whole.text.slice(at))}, because you said it didn’t happen.`);
      whole.text = whole.text.slice(0, at);
    }
    for (const part of cutByName(whole.text)) {
      const piece = { ...whole, text: part.text.replace(/:(?!\d)/g, ' ') };
      const [first] = part.hits;
      let named = piece.text;
      for (const h of [...part.hits].reverse()) named = `${named.slice(0, h.start)}|${named.slice(h.end)}`;
      if (first?.of.food) {
        open = null;
        const item = readFood(named, piece.text, first.of.food, out);
        if (item) foods.push({ item, piece });
        continue;
      }
      if (first?.of.ex) {
        const { ex } = first.of;
        open = { ex, name: ex.name, groups: [readSets(named.replace(/\|/g, ' '), ex.kind === 'hold' || ex.kind === 'flow')], piece };
        drafts.push(open);
        continue;
      }
      const g = readSets(piece.text, open?.ex?.kind === 'hold' || open?.ex?.kind === 'flow');
      const told = hasReps(g) || !!g.sets || !!g.kgs || !!g.bare.length || !!g.extra.length;
      const gear = g.left.replace(/\b(?:dumbbells?|db|dbs|barbell|kettlebells?|kb|bar|bodyweight|bw|weight|weights)\b/g, '').trim();
      if (open && told && !gear) {
        follow(open, { ...g, left: '' });
        continue;
      }
      if (/\bwater\b/.test(piece.text)) {
        out.notes.push('I don’t log water here. Add it on the Fuel tab.');
        open = null;
        continue;
      }
      // An exercise that isn't in the library keeps the name it was given.
      const name = g.left.replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
      if ((hasReps(g) || (g.sets && g.kgs)) && name && name.split(' ').length <= 4 && !NOT_TRAINING.test(piece.text)) {
        open = { name: name.replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase()), groups: [{ ...g, left: /\d/.test(g.left) ? g.left.replace(/[a-z'-]+/g, ' ').trim() : '' }], piece };
        drafts.push(open);
        continue;
      }
      open = null;
      if (said(piece.text).length) out.unknown.push(piece.text.replace(/\s+/g, ' ').replace(/\//g, ', ').trim());
    }
  }

  for (const { item, piece } of foods) {
    const date = piece.when?.date;
    const slot = piece.slot ?? piece.when?.hint;
    out.foods.push(item);
    const meal = out.meals.find((m) => (m.date ?? dayKey()) === (date ?? dayKey()) && m.slot === slot);
    if (meal) meal.items.push(item);
    else out.meals.push({ date, slot, items: [item] });
  }
  for (const d of drafts) {
    const e = finish(d, out.notes);
    if (!e) continue;
    const date = d.piece.when?.date;
    out.exercises.push(e);
    const day = out.workouts.find((w) => (w.date ?? dayKey()) === (date ?? dayKey()));
    if (day) day.exercises.push(e);
    else out.workouts.push({ date, exercises: [e] });
  }
  // "I ate moussaka" is quoted back as "moussaka".
  out.unknown = out.unknown.map((u) => u.replace(/^(?:(?:i|i've|we|had|have|ate|eaten|then|and|also|was|is|it|did|some|the|an?)\s+)+(?=\S)/, ''));
  out.notes = [...new Set(out.notes)];
  return out;
}

export function parseLog(text: string): ParseResult {
  return read(text, false);
}

/** The foods a phrase names, even when it says to leave them out or asks about them. */
export function foodsIn(text: string): FoodItem[] {
  return read(text, true).foods;
}

/** Epley estimated one-rep max. */
export function e1rm(kg: number, reps: number) {
  return reps <= 1 ? kg : kg * (1 + reps / 30);
}
