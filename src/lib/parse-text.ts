// Reading a message: numbers, spelling, days, meals, sentences and questions.
import { addDays, dayKey, fromKey } from './dates';
import type { MealSlot } from '@/store/types';

// ---- Numbers and spelling ------------------------------------------------------

export const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
export const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export const N = '\\d+(?:\\.\\d+)?';
export const re = (source: string, flags = '') => new RegExp(source, flags);

/** Lowercase, with every number in digits: "a dozen" → 12, "1 1/2" and "one and a half" → 1.5. */
export function normalize(text: string) {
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
export function joinCounts(text: string) {
  return text.replace(
    re(`(x\\s*|\\b)${N}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${N}(?![\\d.:]))+(?=\\s*(?:$|[,;.\\n@]|(?:and|at|for|with|on|then|kgs?|lbs?|reps?)\\b))`, 'g'),
    (all, x) => {
      const joined = all.replace(/\s*,\s*(?:and\s+)?|\s+and\s+/g, '/');
      // "4x8, 70": one number after sets and reps is the weight.
      return x && joined.split('/').length < 3 ? all : joined;
    });
}

// ---- Words that carry no information ---------------------------------------------

export const wordSet = (words: string) => new Set(words.split(' '));
export const SILENT = wordSet(
  "i i'm i've i'll im ive we me my mine you a an the this that that's it it's its was were is are be been being am had have has having ate eat eaten eating drank drink drinking got get took take made make did do done doing just so also too then and or plus with of for to in on at as from by some about around roughly approx approximately like really very only more extra please log logged add added record save put track today now later earlier meal food foods went go going gym workout worked out trained training train session exercise exercises home finished completed complete managed hit each per x set sets rep reps time times ok okay hey hi hello coach pulse should would could change set update fix correct correction wrong incorrect instead actually sorry oops right total all altogether together after before first next last finally again there here them they those these well yes yeah um hmm ish size sized serving portion"
);
/** How a food was made, when that doesn't change the table's value much. */
export const PREPARED = wordSet('grilled boiled cooked steamed baked roasted roast poached scrambled fresh plain hot cold warm homemade ripe sliced chopped diced medium large hard soft toasted whole tasty nice good pieces piece unit units');
/** After a food's name these qualify it; other nouns make it a different dish ("egg biryani"). */
export const QUALIFIER = wordSet('raw dry dried uncooked frozen fried deep pan big small huge tiny organic leftover leftovers spicy sweet salted unsalted unsweetened sweetened skinless boneless lean yesterday early late quickly slowly alone outside without no not because while when which but over under between during minus except than approx maybe probably think guess post pre morning evening night afternoon');

export const words = (s: string) => s.match(/[a-z0-9][a-z0-9'.:%/-]*[a-z0-9%]|[a-z0-9]/g) ?? [];
export const said = (s: string) => words(s.replace(/\//g, ', ')).filter((w) => !SILENT.has(w));
export const quote = (s: string) => `“${s.replace(/\//g, ', ').replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')}”`;

// ---- Days and meals --------------------------------------------------------------

export const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
export const PART = "(?:\\s+(morning|afternoon|evening|night))?(?:'s)?";
export const WHEN = re(
  `(?:\\b(?:on|from|for)\\s+)?\\b(?:(?:the\\s+)?(day before yesterday)|(yesterday)${PART}|(last night)|(today|tonight|this (?:morning|afternoon|evening))(?:'s)?|(\\d+|an?)\\s+days?\\s+ago|(?:last\\s+|this\\s+)?(${DAYS.join('|')})${PART}|(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}|${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?)\\b\\s*[:,-]?`,
  'g'
);
export const SLOT = /(?:\b(?:for|at|as|my|during)\s+)*\b(breakfast|brunch|lunch|dinner|supper|snack)s?\b(?!\s+bars?\b)(?:'s)?\s*[:-]?/g;
export const SLOTS: Record<string, MealSlot> = { breakfast: 'Breakfast', brunch: 'Lunch', lunch: 'Lunch', dinner: 'Dinner', supper: 'Dinner', snack: 'Snack' };
export const HINTS: Record<string, MealSlot> = { morning: 'Breakfast', afternoon: 'Lunch', evening: 'Snack', night: 'Dinner' };

export type When = { date: string; hint?: MealSlot };

export function readWhen(m: RegExpMatchArray): When {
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

/** A meal, and the clock time when one was said. */
export type At = { slot: MealSlot; time?: string; typed: string };
const CLOCK = '(?:(?:at|around|by|about|@)\\s+)*(?:(1[0-2]|0?[1-9])(?:[:.]([0-5]\\d))?\\s*([ap])\\.?m\\b\\.?|(?:at|@)\\s*([01]?\\d|2[0-3]):([0-5]\\d)\\b|(noon|midday|midnight)\\b)';
const MEAL = '(breakfast|brunch|lunch|dinner|supper|snack)s?\\b(?!\\s+bars?\\b)(?:\'s)?';
const LINK = '(?:\\s*(?:for|at|as|my|was|around|in|the|,|-)\\s*|\\s+)*';
/** "Lunch", "1pm", "lunch at 1pm", "morning" or "evening snack": what says which meal the food belongs to. */
export const MEALTIME = re(
  `(?:\\b(?:for|at|as|my|during|in the|in|the)\\s+)*(?:\\b${MEAL}(?:${LINK}(?:${CLOCK}|(?:at|around|by|@)\\s*(1[0-2]|[1-9])\\b(?![:.]\\d|\\s*(?:[a-z]|x))))?|(?:^|\\b|(?=@))${CLOCK}(?:${LINK}${MEAL})?|\\b(?:early |late |mid[ -]?)?(?:(?<part>morning|afternoon|evening|night)|tea[ -]?time)(?:${LINK}${MEAL})?(?![a-z]))\\s*[:-]?`,
  'g'
);
/** Bare parts of the day. "Evening" is chai and a snack here; dinner is usually said as such. */
const PARTS: Record<string, MealSlot> = { morning: 'Breakfast', afternoon: 'Lunch', evening: 'Snack', night: 'Dinner' };

export const slotAt = (hour: number): MealSlot => (hour < 4 ? 'Snack' : hour < 11 ? 'Breakfast' : hour < 15 ? 'Lunch' : hour < 19 ? 'Snack' : 'Dinner');

export function readAt(m: RegExpMatchArray): At {
  const g = m.slice(1);
  const meal = [g[0], g[14], g[16]].find(Boolean);
  const [h12, min12, half, h24, min24, noon] = g[8] || g[11] || g[13] ? g.slice(8, 14) : g.slice(1, 7);
  const hour = h12 ? (Number(h12) % 12) + (half === 'p' ? 12 : 0) : h24 ? Number(h24) : noon ? (noon === 'midnight' ? 0 : 12) : undefined;
  // "Dinner at 9" is in the evening and "breakfast at 9" isn't.
  const bare = Number(g[7]);
  const said = !meal || !bare ? undefined : SLOTS[meal] === 'Breakfast' ? bare : SLOTS[meal] === 'Lunch' ? (bare < 6 ? bare + 12 : bare) : SLOTS[meal] === 'Dinner' && bare === 12 ? 0 : bare + 12;
  const at = hour ?? (said === 24 ? 12 : said);
  const time = at === undefined ? undefined : `${String(at).padStart(2, '0')}:${min12 ?? min24 ?? '00'}`;
  const part = m.groups?.part;
  return { slot: meal ? SLOTS[meal] : hour !== undefined ? slotAt(hour) : part ? PARTS[part] : 'Snack', time, typed: m[0] };
}

export type Piece = { text: string; when?: When; slot?: MealSlot; at?: At };

/**
 * Gives each piece the day or meal it belongs to. "Breakfast: eggs, toast" names it first and
 * covers what follows; "eggs, toast for breakfast" names it last and covers what came before.
 */
export function spread<K extends 'when' | 'slot' | 'at'>(pieces: Piece[], key: K, marker: RegExp, value: (m: RegExpMatchArray) => Piece[K]): Piece[] {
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

export const REQUEST = /^\s*(?:(?:hey|hi|hello|ok|okay|coach|pulse|and|so|but|please)\b[\s,!]*)*(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:log|add|record|save|track)\b/;
export const ASKS = /^\s*(?:(?:hey|hi|hello|ok|okay|coach|pulse|and|so|but|please)\b[\s,!]*)*(?:how|why|who|which|where|whats|what(?! i (?:ate|had|did))|when (?:do|should|is|can|will)|should|(?:can|could|would|will|do|does|did|am|is|are|was|were|have|has) (?:i|we|you|my|it|this|that|there)\b.*\?|(?:can|could|do|did|am|should) (?:i|we)\b|(?:tell|show|give|help) me|suggest|recommend|explain)\b/;
export const LEFT = /\b(?:protein|calories?|kcal|carbs?|fat|macros?)\s+(?:is\s+|are\s+|do i have\s+)?(?:left|remaining)\b/;

/** Whether a sentence asks something. "Can you log 2 eggs?" is a request, so it isn't one. */
export function isQuestion(sentence: string) {
  const s = sentence.toLowerCase().replace(/’/g, "'").replace(/\bwhat's\b/g, 'whats');
  return !REQUEST.test(s) && (/\?\s*$/.test(s) || ASKS.test(s) || LEFT.test(s));
}

export const sentences = (text: string) => text.match(/(?:[^.!?\n]|\.(?=\d))+[.!?\n]*/g) ?? [];
