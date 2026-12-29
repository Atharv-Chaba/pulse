// Words Coach's parts share: tidying a message into a request, and naming entries in replies.
import { dayName } from './correct';
import { dayKey, fmtNum } from './dates';
import { fromHindi } from './hindi';
import { FoodItem, totals } from './foods';
import { normalize, slotIn } from './parse';
import type { Meal, MealSlot, State, Workout } from '@/store/types';

export type Entry = Meal | Workout;
export const NUM = '\\d+(?:\\.\\d+)?';
export const SLOT_WORD = '(?:breakfast|brunch|lunch|dinner|supper|snack)s?';
export const ALL_SLOTS: MealSlot[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

export const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
export const when = (date: string) => (date === dayKey() ? 'today' : dayName(date));
export const whose = (date: string) => (date === dayKey() ? 'today’s' : `${when(date)}’s`);
export const litres = (ml: number) => `${Number((ml / 1000).toFixed(2))} L`;
export const kcalOf = (items: FoodItem[]) => `${fmtNum(totals(items).kcal)} kcal`;
/** "eggs 150 g and toast 70 g"; a food told only in calories has no weight. */
export const foodLine = (items: FoodItem[]) => list(items.map((i) => (i.grams ? `${i.name.toLowerCase()} ${i.grams} g` : i.name.toLowerCase())));
export const foodNames = (m: Meal) => list(m.items.map((i) => i.name.toLowerCase()));
export const finished = (s: State, date: string) => s.workouts.filter((w) => w.date === date);
export const isMeal = (e: Entry): e is Meal => 'slot' in e;
export const about = (e: Entry) => (isMeal(e) ? `${e.slot.toLowerCase()} (${foodNames(e)}, ${kcalOf(e.items)})` : `${e.name.toLowerCase()} (${list(e.exercises.map((x) => x.name))})`);

/** Every meal a phrase names, in order: "lunch and dinner". */
export function slotsIn(text: string): MealSlot[] {
  return [...new Set((text.match(new RegExp(`\\b${SLOT_WORD}\\b`, 'g')) ?? []).map((w) => slotIn(w)).filter((x): x is MealSlot => !!x))];
}

/** Slips in the words that decide what a message does, and other ways to say "remove". */
const TYPOS: [RegExp, string][] = [
  [/[’‘]/g, "'"],
  [/\b(did|do|does|have|has|was|were|should|could|can|wo)nt\b/gi, "$1n't"],
  [/\b(yesterday|today)s\b/gi, "$1's"],
  [/\b(?:brekfast|breakfst|brakfast|breakfas|breakfats|breckfast|brekkie|brekky|bfast|b'fast)\b/gi, 'breakfast'],
  [/\b(?:lunhc|luch|lnch)\b/gi, 'lunch'],
  [/\b(?:dinnr|diner|dinenr|dinnner)\b/gi, 'dinner'],
  [/^((?:please )?(?:delete|remove)) (?:the |my )?last (?:one|entry|item|thing|card|log)$/i, '$1 that'],
  [/^take (?:out|off|away) (?!of\b)/i, 'remove '],
  [/^take (?!it\b|that\b)(.+?) (?:off|out of|from) /i, 'remove $1 from '],
  [/^take (?!it\b|that\b)(.+?) (?:off|out|away)$/i, 'remove $1'],
  [/^(?:yess+|yea|yees|yse|yup+|yah)\b/i, 'yes'],
  [/\b(\d+(?:\.\d+)?\s*(?:k|km|miles?))\s+pb\b/gi, '$1 run'],
  [/\b(?:tredmil+|treadmil|tredmill|threadmill|tradmill)\b/gi, 'treadmill'],
  [/\b(?:hlf|hafl|haf)\b/gi, 'half'],
  [/^(?:i\s+)?(?:ate|had)\s+(?:a lot|so much|loads)(?:\s+today)?\s*[:,.-]+\s*/i, 'had '],
  // "dal 1 bowl 2 roti": the bowl is the dal's.
  [/\b(?!had\b|ate\b|and\b|with\b|of\b)([a-z]{3,}\s+(?:\d+|an?|half)\s+(?:bowl|katori|plate|cup|glass)(?:e?s)?)\s+(?=\d+\s+[a-z]{3,})/gi, '$1, '],
  [/^\s*[-−]\s*(?=\d)/, 'remove '],
  [/\b\d+\s*(mins?|minutes?|km|k|hours?)\s+but\s+(?:it was\s+|really\s+)?(?:more like|closer to|actually|really)\s+(\d+(?:\.\d+)?)(?:\s*\1)?/gi, '$2 $1'],
  [/,?\s*\b(?:maybe|perhaps|probably)\s+(?=\d)/gi, ' '],
  // Tea the meal, not tea the drink.
  [/\bfor\s+(?:my\s+|our\s+)?tea(?=\s*(?:$|[,.!]|today|yesterday|tonight))/gi, 'for snack'],
  [/\b\d+\s*-?\s*a\s*-?\s*side\b(?=.*\b(?:mins?|minutes?|hours?|hrs?)\b)/gi, 'football'],
  [/^(?:fasted|fasting|morning|today's|this morning's)\s+(?=(?:weight|weigh)\b)/i, ''],
  [/^(?:(?:my|the)\s+)?(?:trainer|coach|pt|physio|instructor)\s+(?:had|made|got|asked|told)\s+(?:me|us)\s+(?:to\s+)?(?:do\s+)?/i, 'did '],
  // "bought a 1.5 l bottle of water and drank half"
  [/^.*?\b(\d+(?:\.\d+)?)\s*(l|lit(?:er|re)s?|ml)\s+bottle\s+(?:of\s+)?water\b.*?\b(?:drank|finished|had)\s+(?:about |only |just )*(?:half|0\.5)\b.*$/i, 'half of $1 $2 water'],
  [/^((?:i\s+)?(?:had|ate)\s+)?([a-z ]+?),\s*(?:the\s+)?(?:whole|entire|full)\s+(?:one|thing)$/i, '$1a whole $2'],
  [/\bsubway\s+(?:6[ -]?inch\s+)?([a-z]+)\s+(?:sandwich|sub)\b/gi, '$1 sub'],
  // "a biscuit, well 2 biscuits": the second count is the right one.
  [/\b(?:an?|one|\d+)\s+([a-z]{3,}?)(?:e?s)?\s*[,.]*\s+(?:well|no|no wait|wait no|i mean|sorry|actually|make that)[\s,]+(\d+|two|three|four|five|six)\s+(?=\1)/gi, '$2 '],
  // A pair of 30 kg dumbbells, not 30 seconds.
  [/\b((?:db|dumb ?bells?|press|curls?|rows?|raises?|fl(?:y|ies|yes)|extensions?|lunges?)\b[^\d]*\d+(?:\.\d+)?)s\s+(?=(?:for|x)\s*\d)/gi, '$1 kg '],
  [/^(?!(?:(?:ok|okay|yes|yep|yeah|sure|please|pls|done|haan|theek|hai|fine|good|great|cool|just|and|then|can|could|you|now|i|had)[\s,]*)+(?:add|log|save|put)\b)(.*\S)[\s,.]+(?:(?:please|pls|and)\s+)?(?:add|log|save|put)\s+(?:that|it|this)(?:\s+(?:please|pls|in|down))?[.!]*$/i, '$1'],
  // "it was 3 beers tbh"
  [/(?:[\s,.]+(?:tbh|lol+|haha+|lmao|ugh+|argh|btw|imo|i guess|i think|my bad|bro|dude|yaar))+[\s.!]*$/i, ''],
  [/\b((?:weight|weighed|weigh|bw)\b[^\d]*\d{2,3}),(\d)\b/i, '$1.$2'],
  [/^(?:sav|svae|saev|savee)$/i, 'save'],
  [/\b(?:wter|watr|watre|wate|wster)\b/gi, 'water'],
  [/\b(?:glases|glasss?es|glsses|galsses)\b/gi, 'glasses'],
  [/\b(?:wieght|weigth|wegiht|wight|weght|wt)\b/gi, 'weight'],
  [/\b(?:delet|dlete|delte|deleet|deelte|dellete)\b/gi, 'delete'],
  [/\b(?:remvoe|remov|romove|rmove)\b/gi, 'remove'],
  [/\b(?:chnage|chagne|chang|cahnge|chnge|chage|changge)\b/gi, 'change'],
  [/\b(?:repalce|relpace|replce)\b/gi, 'replace'],
  [/\b(?:undu|unod|udno)\b/gi, 'undo'],
];

/** One slip in the word a request opens with: "remve", "undoo", "chnage". Real words are left alone. */
const COMMANDS = ['delete', 'remove', 'change', 'replace', 'cancel', 'undo'];
const REAL = new Set(['chance', 'charge', 'orange', 'removed', 'remote', 'deleted', 'changed', 'changes', 'replaced', 'replay', 'undone', 'under', 'cancer', 'range', 'move', 'and', 'udon']);
function slip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const fixCommand = (text: string) => text.replace(/^[a-z]{4,8}(?![a-z])/i, (w) => (REAL.has(w.toLowerCase()) ? w : COMMANDS.find((c) => w[0].toLowerCase() === c[0] && slip(w.toLowerCase(), c)) ?? w));

export const fixTypos = (text: string) => fixCommand(TYPOS.reduce((t, [typo, word]) => t.replace(typo, word), fromHindi(text.trim())));

const POLITE = /^(?:(?:hey|hi|hello|hmm+|umm*|uh+|oh|btw|ok|okay|coach|please|pls|plz|also|and|then|now|just|so|can you|could you|would you|will you|let's|let me|go ahead and|(?:i want to|i'd like to|i would like to|i need to)(?=\s+(?:delete|remove|change|edit|move|log|add|replace|swap|undo|set|start|save|clear|update|copy)\b))\b[\s,]*)+(?=\S)/;

/** The request itself: "hey, can you please delete lunch?" is "delete lunch". */
export function ask(text: string) {
  return normalize(fixTypos(text))
    .replace(/\s+/g, ' ')
    .replace(/\blunches\b/g, 'all lunch')
    .trim()
    .replace(POLITE, '')
    .replace(/[\s,]*(?:\b(?:please|pls|plz|thanks|thank you|for me|asap)\b[\s,!.]*)*[\s?!.]*$/, '')
    .trim();
}
