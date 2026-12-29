// Reading food as people type it: how much ("200 g", "half a", "2-3"), what's in it ("sandwich
// with paneer"), stated calories ("protein bar 200 kcal 20g protein") and slips in spelling.
// Every guess goes into `notes`, so the reply can say so.
import { fmtNum } from './dates';
import { ALL_EXERCISES, findExercises } from './exercises';
import { FOODS, FoodInfo, FoodItem, findFood, findFoods, itemFor, singulars } from './foods';
import { DAYS, MEALTIME, N, PREPARED, Piece, QUALIFIER, SILENT, quote, re, said, wordSet, words } from './parse-text';
import type { ParseResult } from './parse';

/** Grams (or ml) in the units of weight and volume people type. */
export const MASS: [string, number][] = [
  ['kgs?|kilos?|kilograms?', 1000],
  ['g|gms?|gr|grams?', 1],
  ['fl\\.?\\s*oz|fluid ounces?', 29.57],
  ['oz|ounces?', 28.35],
  ['lbs?|pounds?', 453.6],
  ['ml|millilit(?:er|re)s?', 1],
  ['cl', 10],
  ['l|lit(?:er|re)s?', 1000],
];
export const MASS_RE = `(${N})\\s*(${MASS.map(([u]) => u).join('|')})\\b`;
/** Rough sizes for a unit a food has no figure for. */
export const USUAL: Record<string, number> = {
  cup: 150, bowl: 250, plate: 300, glass: 250, mug: 300, bottle: 500, can: 330, tin: 330, tbsp: 15, spoon: 15, tsp: 5, handful: 30, scoop: 30, katori: 150, slice: 30, pint: 568,
  shot: 30, fillet: 150, strip: 10, rasher: 15, square: 10, packet: 50, peg: 30, cube: 20, stick: 20, inch: 38, box: 300, cone: 100, jar: 300, tub: 300, bucket: 800, ladle: 60, bar: 45, capsule: 1, bite: 15, sip: 20,
};
export const UNIT_RE = `(${Object.keys(USUAL).join('|')}|whole|breast|piece)(?:e?s|ful)?\\b`;
export const MAX_GRAMS = 2000;
export const MAX_KCAL = 3000;
/** Possible, but worth a second look. */
const LOTS_KCAL = 1800;

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const lower = (food: FoodInfo) => food.name.toLowerCase();
const mass = (n: string, unit: string) => Number(n) * MASS.find(([u]) => re(`^(?:${u})$`).test(unit))![1];

// ---- Wording, before anything is split ---------------------------------------------

/** Phrases that would be misread once numbers become digits: "half boiled" isn't half an egg. */
export function readyFood(text: string) {
  return text
    .replace(/\b(?:wit|wth|wid|wiht)\b(?=\s+[a-z0-9])/gi, 'with')
    // A star beside a word marks a correction, not a multiplication.
    .replace(/([a-z])\*+|(^|\n)\s*\*+/gi, '$1$2')
    .replace(/\bhalf[\s-]+(?:boil(?:ed)?)\b/gi, 'soft boiled')
    .replace(/\bhalf[\s-]+fr(?:y|ied)(?:\s+eggs?)?\b/gi, 'fried egg')
    .replace(/\b(?:brekfast|breakfst|brakfast|breakfat|breckfast|brekkie|brekky|bfast|b'fast|brkfst|nashta)\b/gi, 'breakfast')
    .replace(/^(\s*(?:for\s+)?)bf\b(?!\s*%)/i, '$1breakfast')
    .replace(/\b(three|3)[\s-]+quarters?\b(?:\s+of)?(?:\s+(?:an?|the)\b)?/gi, '0.75')
    .replace(/\b(?:one|a|1)[\s-]+third\b(?:\s+of)?(?:\s+(?:an?|the)\b)?/gi, '0.33')
    .replace(/\b(?:two|2)[\s-]+thirds\b(?:\s+of)?(?:\s+(?:an?|the)\b)?/gi, '0.67')
    .replace(/([a-z0-9])\s+(?:n|nd|aur)\s+(?=[a-z0-9])/gi, '$1 and ');
}

/** Names with an "and" in them, and other words for the same unit. */
const JOINED: [RegExp, string][] = [
  [/\bfish\s*(?:and|&)\s*chips\b/g, 'fish chips'],
  [/\bham\s*(?:and|&)\s*cheese\b/g, 'ham cheese'],
  [/\bhot\s*(?:and|&|n)\s*sour\b/g, 'hot sour'],
  [/\bbread\s*(?:and|&)\s*butter\b(?!\s+(?:chicken|paneer|naan|roti|milk|garlic))/g, 'bread butter'],
  [/\bbread\s*(?:and|&)\s*jam\b/g, 'bread jam'],
  [/\bpeanut butter\s*(?:and|&)\s*(jelly|jam)\s+sandwich/g, 'peanut butter $1 sandwich'],
  [/\bpb\s*(?:and|&)\s*j\b/g, 'pbj'],
  [/\b(gin|vodka)\s*(?:and|&)\s*tonic\b/g, '$1 tonic'],
  [/\b(rum|whisky|whiskey)\s*(?:and|&)\s*(coke|cola)\b/g, '$1 $2'],
  [/\bnuts\s*(?:and|&)\s*seeds\b/g, 'nuts and seeds'],
  [/\btikk?as?\b/g, 'tikka'],
  [/\b(?:biri?yani|briyani|biriani|beryani|biryaani)s?\b/g, 'biryani'],
  [/\b(?:paranthas?|parathe|pranthas?|parothas?)\b/g, 'paratha'],
  [/\b(?:sabji|subji|subzi|sabjee|sabjis|sabzis)\b/g, 'sabzi'],
  [/\bkababs?\b/g, 'kebab'],
  [/\b(?:khichadi|khichri|kichdi|kichadi)\b/g, 'khichdi'],
  [/\b(?:daal|dhal)\b/g, 'dal'],
  [/\b(?:chhole|choley|cholay)\b/g, 'chole'],
  [/\bpulavs?\b/g, 'pulao'],
  [/\bchicken (?:brest|breats?|brast|brests|breasts)\b/g, 'chicken breast'],
  [/(^|[^a-z ] ?|\b(?:had|ate|and|with) )few\b/g, '$1 3'],
  [/\b(?:pcs?|nos)\b\.?/g, 'piece'],
  [/\b(?:vatis?|watis?|vaatis?|katories|katoris)\b/g, 'katori'],
  [/\b(?:pkts?|packs?|bags?|sachets?|pouch(?:es)?)\b/g, 'packet'],
  [/\btumblers?\b/g, 'glass'],
  [/\b(?:tablets?|pills?|tabs?|softgels?|soft gels?|caps)\b/g, 'capsule'],
  [/\b(?:tbs|tblsps?|tbsps|chamm?ach)\b/g, 'tbsp'],
  [/\b(?:servings|portions|helpings?)\b/g, 'serving'],
];

/** Slips in words too short to guess at. */
const SHORT: [RegExp, string][] = [
  [/\b(?:egs|eegs|eggz|egss|esgs)\b/g, 'eggs'],
  [/\b(?:tost|toats|taost)\b/g, 'toast'],
  [/\b(?:bred|braed|braad)\b/g, 'bread'],
  [/\b(?:bisk[iu]ts?|biscits?|biscuts?|bisuits?)\b/g, 'biscuit'],
  [/\b(?:milc|mlik|mikl|millk)\b/g, 'milk'],
  [/\b(?:rcie|riec|ricce)\b/g, 'rice'],
  [/\b(?:cof+e|cofee|coffie|cofffee|coffea)\b/g, 'coffee'],
  [/\b(?:chese|chesse|cheez|chees)\b/g, 'cheese'],
  [/\b(?:piza|pizaa|pizz|pizzza)s?\b/g, 'pizza'],
  [/\b(?:aple|appel)s?\b/g, 'apple'],
  [/\b(?:jucie|juise|juce)\b/g, 'juice'],
  [/\b(?:suger|sugr)\b/g, 'sugar'],
  [/\b(?:buter|buttr|btter)\b/g, 'butter'],
  [/\b(?:rotti|rooti|roit|rotii)s?\b/g, 'roti'],
  [/\b(?:dhai|dahii)\b/g, 'dahi'],
  [/\b(?:slaad|sald|salda)\b/g, 'salad'],
  [/\b(?:chikn|chkn|chickn|chcken)\b/g, 'chicken'],
  [/\b(?:wit|wth|wid|wiht|w)\b(?=\s+[a-z0-9])(?!\/)/g, 'with'],
];

const PLANNED = /\b(?:planning|planned|plan(?:s)? (?:to|for)|(?:will|'ll|might|may) (?:have|eat|drink|order|get|make|try)|(?:going|about) to (?:have|eat|drink|order|get|make|cook|try)|gonna|wanna|want to (?:have|eat|drink|order|try)|thinking (?:of|about)|craving)\b/;

/** "Aloo gobi ki sabzi" is one dish, and so is "chicken ki curry". */
function oneName(text: string) {
  let s = text;
  for (const m of [...text.matchAll(/\s+(?:(ki|ka|ke)\s+)?([a-z]+)\b/g)].reverse()) {
    const at = m.index;
    const kind = m[2];
    const whole = /^(?:sabzi|curry|dal|bhaji)$/.test(kind);
    if (!m[1] && kind !== 'sabzi' && kind !== 'curry') continue;
    const before = findFoods(s.slice(0, at)).at(-1);
    if (!before || before.end !== at) continue;
    const name = s.slice(before.start, at);
    const joined = findFoods(`${name} ${kind}`);
    if (joined.length === 1 && joined[0].end - joined[0].start === name.length + 1 + kind.length) s = `${s.slice(0, at)} ${s.slice(at + m[0].length - kind.length)}`;
    // Without "ki", only a vegetable dish takes it as part of its name: "roti sabzi" is two foods.
    else if (whole && (m[1] || /gobi|matar|bhindi|aloo|bharta|sabzi|mixed veg/i.test(before.of.name))) s = `${s.slice(0, at)}${s.slice(at + m[0].length)}`;
  }
  return s;
}

/** Nothing to take off: there's no added sugar in these as listed. */
const UNSWEET = /^(?:Black coffee|Tea|Latte|Oat latte|Milk|Low fat milk|Buffalo milk|Skimmed milk|.* milk|Oats|Yogurt|Greek yogurt|Buttermilk|Salted lassi|.* juice|Milk tea, no sugar|Coconut water|Diet cola)$/;
const NO_SUGAR = '(?:without|with no|with zero|no|zero|minus)\\s+(?:any\\s+)?(?:added\\s+)?sugar|sugar[\\s-]?free|sugarless|unsweetened';

/** "Lassi, no sugar" and "sugar free cold coffee" are drinks of their own, with fewer calories. */
function unsweetened(text: string): string {
  let s = text;
  for (let i = 0; i < 4; i++) {
    const m = s.match(re(`(?:\\s*,)?\\s*\\b(?:${NO_SUGAR})\\b`));
    if (!m) break;
    const [start, end] = [m.index!, m.index! + m[0].length];
    const hits = findFoods(s);
    const inside = hits.find((h) => h.start < end && h.end > start && h.of.name !== 'Sugar');
    if (inside) {
      // Already part of a name, such as "sugarless chai".
      const rest = unsweetened(s.slice(inside.end));
      return s.slice(0, inside.end) + rest;
    }
    const after = hits.find((h) => h.start >= end && !s.slice(end, h.start).trim());
    const before = hits.filter((h) => h.end <= start && !/[.;\n]|\d\s*$/.test(s.slice(h.end, start))).at(-1);
    const food = /free|less|unsweet/.test(m[0]) ? (after ?? before) : (before ?? after);
    if (!food) break;
    const name = `${s.slice(food.start, food.end).replace(/s$/, '')} no sugar`;
    const known = findFoods(name)[0];
    const own = known && known.end - known.start === name.length;
    if (!own && !UNSWEET.test(food.of.name)) break;
    const text2 = own ? name : s.slice(food.start, food.end);
    s = food === after ? `${s.slice(0, start)} ${text2}${s.slice(food.end)}` : `${s.slice(0, food.start)}${text2}${s.slice(food.end, start)} ${s.slice(end)}`;
    if (own) break;
  }
  return s;
}

const EGG_DISH = /\begg(?:s)?\s+(?:curry|bhurji|burji|biryani|roll|puff|sandwich|salad|fried rice|noodles|mayo|dosa|paratha|wrap)\b/g;
const OMELETTE = '(?:omelettes?|omelets?|omlettes?|omlets?|omeletes?|omlete?s?)';

/** Omelettes and bhurji are told in eggs: "omelette with 2 eggs", "egg bhurji 3 eggs". */
function eggCounts(text: string, notes: string[]) {
  const s = text
    .replace(re(`\\begg white ${OMELETTE}\\b`, 'g'), 'egg whites omelette')
    .replace(re(`(?:\\b(?:1|an?)\\s+)?((?:[a-z]+\\s+)?)\\b${OMELETTE}\\s*(?:with|of|from|using|made (?:with|of|from|using))?\\s*(\\d+)\\s+(?:whole\\s+)?eggs?(\\s+whites?)?\\b`, 'g'), (_, kind: string, n, white) => `${/^(?:with|and|a|an|had|ate|the|my|for|plain|egg)\s*$/.test(kind) ? kind.replace(/^(?:plain|egg)\s*$/, '') : kind}${n} ${white ? 'egg whites' : 'eggs'}`)
    .replace(re(`\\b(\\d+)\\s+egg whites? ${OMELETTE}\\b`, 'g'), '$1 egg whites')
    .replace(re(`\\b(?:an?\\s+)?egg whites? ${OMELETTE}\\b`, 'g'), () => {
      notes.push('I counted the egg white omelette as 3 egg whites.');
      return '3 egg whites';
    })
    .replace(re(`\\b(\\d+)\\s+eggs?\\s+(?!white|and|with)([a-z]+)\\s+${OMELETTE}\\b`, 'g'), '$2 $1 eggs')
    .replace(/\b(egg bhurji|egg burji|anda bhurji|bhurji|scrambled eggs?)\s*(?:with|of|from|made (?:with|of|from))?\s*(\d+)\s+eggs?\b/g, '$2 $1');
  const plain = s.replace(EGG_DISH, ' ').replace(/\bbread om[a-z]+/g, ' ');
  if (/\beggs?\b/.test(plain) || /\d\s*(?:g|gm|grams?|oz|kcals?|cals?|calories)\b[^,.;]*\bom[a-z]*l[a-z]*t+e?s?\b/.test(s)) return s;
  // An omelette with no egg count is taken as two eggs, and said so.
  return s.replace(re(`(\\bbread\\s+)?(?:\\b(\\d+(?:\\.\\d+)?|an?)\\s+)?\\b${OMELETTE}\\b(?!\\s+bread\\b|\\s*[^,.;]*\\bkcal)`, 'g'), (all, bread, n) => {
    if (bread) return all;
    const count = Number(n) || 1;
    notes.push(`I counted ${count === 1 ? 'the omelette' : 'each omelette'} as 2 eggs. If that’s off, say “it was 3 eggs”.`);
    return `${count * 2} eggs`;
  });
}

const UNIT = Object.keys(USUAL).join('|');
const HOW_MUCH = `${N}\\s*(?:(?:${MASS.map(([u]) => u).join('|')}|(?:${UNIT}|piece|whole)(?:e?s)?)\\b)?`;
const NOT_WORD = '(?![a-z0-9.:%])';
/** "…, I ate 150 g", "but had only one", "maybe 10": an amount with no food of its own. */
const ATE = re(
  `(?:\\s*(?:[,;.\\n]|\\b(?:but|and|then|so)\\b))+\\s*(?:(?:i|we|i've|myself|later|finally|actually|only|just)\\s+)*(?:(ate|had|eaten|finished|took|drank|have had|managed|consumed)\\s+)?((?:(?:only|just|about|maybe|around|like|almost|roughly|probably|approx|perhaps|like)\\s+)*)(${HOW_MUCH})${NOT_WORD}(?:\\s+(?:of\\s+)?(?:it|them|that|those|these|myself|only|or so|though))*\\s*(?=$|[,;.\\n]|\\b(?:and|then|with|for)\\b)`,
  'g'
);

/** What was eaten counts, not what was cooked, ordered or shared. */
function eatenPart(text: string, notes: string[]) {
  let s = text
    // "3 of the 6 eggs", "khichdi for 4 people".
    .replace(re(`(${HOW_MUCH})\\s*of\\s+(?:the|those|my|these)\\s+${HOW_MUCH}\\s*(?:of\\s+)?(?=[a-z])`, 'g'), '$1 ')
    .replace(/\bfor\s+(?:the\s+)?(?:\d+\s*(?:people|persons?|of us|members?|friends)|(?:whole |entire )?family|everyone|all of us)\b/g, ' ');
  // "Split a pizza with 3 friends" is a quarter of it.
  s = s.replace(/([^,;.\n]*?)\s+(?:shared|split|sharing)\s+(?=(?:with|between|among)\b)/g, (all, what: string) => (findFoods(what).length ? ` shared ${what.replace(/^\s*(?:i|we)\s+(?:had|ate)\b/, '')} ` : all));
  s = s.replace(/\b(?:shared|split|sharing)\s+([^,;.\n]*?)\s+(with|between|among|amongst)\s+(?:(\d+)\s*)?(?:(?:my|a|an|the|of|other)\s+)*(?:us\b|[a-z']+)/g, (all, what: string, how, n) => {
    if (!findFoods(what).length) return all;
    const ways = Math.max(2, (Number(n) || (how === 'with' ? 1 : 2)) + (how === 'with' ? 1 : 0));
    const whole = scaled(what, 1 / ways);
    notes.push(`I counted your share of ${quote(what)} as 1 of ${ways}. If you had more or less, say how much.`);
    return whole;
  });
  let told = false;
  for (let from = 0; ; ) {
    ATE.lastIndex = from;
    const m = ATE.exec(s);
    if (!m) break;
    from = m.index + 1;
    // Without "ate" it takes an "only" or "maybe" to show the number goes back to the food before it.
    if (!m[1] && !m[2].trim() && !/\b(?:only|just)\b/.test(m[0])) continue;
    const amount = m[3].trim();
    const share = Number(amount) < 1;
    const start = Math.max(...[',', ';', '.', '\n'].map((c) => s.slice(0, m.index).search(re(`\\${c === '\n' ? 'n' : c}(?!\\d)[^${c === '\n' ? '\\n' : c}]*$`)))) + 1;
    const clause = s.slice(start, m.index);
    if (!findFoods(clause).length || GYM.test(clause)) continue;
    const parts = clause.split(/(\b(?:and|with|plus|then)\b|&|\+)/);
    const named = parts.map((p, i) => (findFoods(p).length ? i : -1)).filter((i) => i >= 0);
    const change = share ? named : named.slice(-1);
    if (share && change.length > 1) notes.push('I took that share of each food you named.');
    for (const i of change) parts[i] = share ? scaled(parts[i], Number(amount)) : withAmount(parts[i], amount);
    const fixed = parts.join('').replace(/\b(?:i\s+)?(?:didn't|didnt|did not|couldn't|couldnt|could not)\s+(?:finish|eat|complete)(?:\s+all)?\b/g, ' ').replace(/\b(?:bought|purchased)\b/g, ' ');
    s = `${s.slice(0, start)}${fixed}${s.slice(m.index + m[0].length)}`;
    from = start + fixed.length;
    told = true;
  }
  if (!told) {
    s = s.replace(/\b(?:shared|split)\s+((?:an?\s+|the\s+)?(?:large|medium|big|whole|\d)[^,;.\n]*?)(?=\s*(?:$|[,;.\n]|\b(?:and|with|then)\b))/g, (all, what: string) => {
      if (!findFoods(what).length) return all;
      notes.push(`You didn’t say how much of ${quote(what)} was yours, so I counted half.`);
      return scaled(what, 0.5);
    });
  }
  return s;
}

const GYM = /\d\s*x\s*\d|\b(?:sets?|reps?)\b/;
const BEFORE = re(`(?:(?:${HOW_MUCH}|\\b(?:an?|the)\\b)\\s*(?:x\\s*)?)?(?:\\b(?:extra large|large|big|small|medium)\\s+)?(?:(?:${UNIT})(?:e?s)?\\s+)?(?:of\\s+)?(?:the\\s+)?$`);
const AFTER = re(`^\\s*(?:x\\s*)?${HOW_MUCH}${NOT_WORD}`);

/** The same food in another amount: "500 g rice" with "150 g" is "150 g rice". */
function withAmount(part: string, amount: string) {
  const hits = findFoods(part);
  const [first, last] = [hits[0], hits.at(-1)!];
  return `${part.slice(0, first.start).replace(BEFORE, ' ')} ${amount} ${part.slice(first.start, last.end)} ${part.slice(last.end).replace(AFTER, ' ')}`;
}

/** A share of what was named: half of "6 eggs" is 3, and of "a large pizza" half of one. */
function scaled(part: string, share: number) {
  const n = part.match(re(`(${N})(?!\\s*(?:[ap]\\.?m\\b|:))`));
  if (n) return part.replace(n[0], String(Math.round(Number(n[1]) * share * 1000) / 1000));
  const hit = findFoods(part)[0];
  const before = part.slice(0, hit.start).replace(/\b(?:an?|the)\b/g, ' ');
  const at = before.search(re(`\\b(?:extra large|large|big|small|medium|${UNIT})(?:e?s)?\\b[^]*$`));
  return at < 0 ? `${before} ${Math.round(share * 1000) / 1000} ${part.slice(hit.start)}` : `${before.slice(0, at)}${Math.round(share * 1000) / 1000} ${before.slice(at)}${part.slice(hit.start)}`;
}

/** Everything done to a normalized message before it's split. `loose` keeps foods it says to leave out. */
export function tidyFood(text: string, notes: string[], loose: boolean) {
  let s = SHORT.reduce((t, [from, to]) => t.replace(from, (typed) => {
    if (to !== 'with') notes.push(`I read ${quote(typed)} as ${to}.`);
    return to;
  }), text);
  s = JOINED.reduce((t, [from, to]) => t.replace(from, to), s);
  // Milk tea is sweet unless they say otherwise. Green and black tea never are.
  s = s.replace(/\b(?:([a-z]+)\s+)?(chai|tea)\s*,?\s*(?:without|with no|no|minus)\s+(?:any\s+)?sugar\b/g, (_, kind = '', tea) =>
    /^(?:green|black|lemon|herbal|kali|tulsi|chamomile)$/.test(kind) ? `${kind} ${tea}` : `${/^(?:masala|ginger|adrak|milk|elaichi)$/.test(kind) ? '' : `${kind} `}sugarless chai`);
  s = respell(s, notes);
  s = oneName(unsweetened(s));
  s = eggCounts(s, notes);
  // "A sandwich made with cheese" and "salad: chicken, corn" say what's inside.
  s = s.replace(/\b(sandwich(?:es)?|wraps?|rolls?|salads?|thalis?|burgers?)\s*(?::|\b(?:having|containing|consisting of|including|(?:made|filled|stuffed|topped|loaded) (?:with|of|from))\b)/g, '$1 with');
  if (loose) return s;
  // What's planned hasn't been eaten.
  s = s.replace(/(?:(?!\b(?:and|but|then)\s+(?:i|had|ate|will|planning|going|might|also)\b)[^,;.\n])+/g, (clause) => {
    if (!PLANNED.test(clause) || !findFoods(clause).length || findExercises(clause).length) return clause;
    notes.push(`I didn’t log ${quote(clause.replace(/^\s*(?:and|but|then)\b/, ''))}, because it hasn’t happened yet.`);
    return ' ';
  });
  s = s.replace(/\b(?:with\s+)?(?:less|low|little|reduced)\s+sugar\b/g, (all) => {
    notes.push(`I didn’t change any numbers for ${quote(all)}.`);
    return ' ';
  });
  // "Diwali sweets: 2 ladoo" and "on the train: 2 cutlets" are headings.
  s = s.replace(/(^|[.\n])\s*[a-z' ]{0,40}\b(?:sweets|foods?|meal|fast|iftar|sehri|party|buffet|train|flight|bus|menu|mess|canteen|office|dhaba|restaurant|trip|wedding|had|ate)(?:\s+today)?\s*:(?!\d)(?=[^.\n]*[a-z])/g, (all, pre) =>
    findFoods(all).some((h) => h.of.name !== 'Candy') || findExercises(all).length || all.search(MEALTIME) >= 0 || !findFoods(s.replace(all, ' ')).length ? all : `${pre} `);
  // "Skipped breakfast, just had chai": the chai isn't breakfast.
  s = s.replace(/\b(?:i\s+)?(?:skipped|missed|(?:didn't|didnt|did not) (?:have|eat))\s+(?:my\s+)?(?:breakfast|brunch|lunch|dinner)\s*(?:,|\band\b|\bbut\b|\bso\b|\.)+(?=(.*))/g, (all, after: string) => (findFoods(after).length ? ' ' : all));
  s = s.replace(/\b(?:till|until)\s+(?:noon|midnight|now|then|evening|night|afternoon|lunch|dinner|\d{1,2}(?::\d\d)?\s*[ap]\.?m)\b/g, ' ');
  s = s.replace(/\bsubway\b(?=[^,;.]*\bsub\b)/g, ' ');
  if (!findExercises(s).length) s = s.replace(/\btwice\b/g, 'x2').replace(/\bthrice\b/g, 'x3');
  s = eatenPart(s, notes);
  s = s.replace(/\bwith\s+(?:(?:my|the|some|a|an|few|\d+)\s+)*(?:friends?|family|colleagues?|team|parents|kids|wife|husband|roommates?|cousins?|everyone)\b/g, ' ');
  s = s.replace(/\b(?:bought|purchased)\s+(?!and\b)[^,;.\n]*?(?=\s*(?:$|[,;.\n]|\b(?:and|then|but)\b))/g, (all, ...rest) => {
    if (!findFoods(all).length) return all;
    const [at, whole] = [rest.at(-2) as number, rest.at(-1) as string];
    if (/^\s*(?:(?:,|and|then|but)\s*)+(?:i\s+)?(?:ate|had|finished|drank)\b/.test(whole.slice(at + all.length))) return all.replace(/^\S+/, '');
    notes.push(`I didn’t log ${quote(all)}, because buying it isn’t eating it. If you had it, say “I had…”.`);
    return ' ';
  });
  // "Chai without sugar" has no sugar in it; "rice instead of roti" has no roti.
  return s.replace(/\b(without(?: any)?|instead of|minus|except(?: for)?)\s+([a-z][a-z ]*?)(?=\s*(?:$|[,;.\n&+]|\b(?:and|with|for|but|plus|then|at|in|on)\b))/g, (all, _, what) => {
    if (!findFoods(what).length) return all;
    if (!/^instead/.test(all)) notes.push(`I didn’t change any numbers for ${quote(all)}.`);
    return ' ';
  });
}

// ---- Spelling ------------------------------------------------------------------------

/** Everyday words a letter or two away from a food. They're never read as one. */
const ORDINARY = wordSet(
  'about above accept access across active added adding after again agree alarm album alert alive allow almost alone along already always amount angry ankle annoy answer apply aside asked asking avoid award aware awake back badly basic basis beach beard bears beast beats began begin being below bench berry better bitter black blank blast blend blood board boats boost booth boots boring borrow bother bottle bottom bought bound brain brake brave bread break breath brick bride brief bright bring broad broke brown brush build built bunch burned burning burnt buyer cable calls calm came camera cancel candle canned cannot card cards care careful caret carry carried carries case cases cash catch cause center chain chair chance change charge chart chase cheap cheat cheated check checked checking cheek cheer cheers chest chief child chill chilled chilly chirp choice choose chore chores chose church clean cleaner clear clearly click climb clock close closed closer cloth cloud clown coach coast coach coats could count counted counting couple course court cover crack crash crazy cream creep crew cried cross crowd crown cruel crush curious curve cycle daily dance dated dealt death decide decided deep degree delay delete dense depth desk detail diary didn diner dinner dirty doing doors doubt dozen draft drain drama drank dream dress dried drill drink drive drove drunk during dusty early earth easier easily eaten eater eight either elbow empty ended enjoy enjoyed enough enter entire entry equal error evening event every exact except excited expect extra face fail faint fair faith falls false fancy fasted fasting father fault favor feast feels fever fewer field fight figure final finger finish finished first fitness fixed flash flat floor flour fluid focus follow force forget forgot forty found frame frank fresh friend front frozen fully funny gained games garden gather getting given giving glad going grade grams grand grant graph grass grate grateful grave great green greet grind group grown guess guest guide habit handle hands happen happy hardly hated haven having heart heated heavy hello help helped hence hobby holding holiday honest hoped hotel hours house hungry hurry hurts ideal idiot image inner inside issue items jeans joint joke judge juicy jumps keeps kitchen knees knife known label large later laugh layer leads learn least leave left legal lemons length level lever light liked limit lined liver living local logged logging looks loose loses losing loved lower lucky lunch lungs macro macros maker making manage manga march marks master match maybe meals means meant meets mental merge messy metal meter might miles minor minus minute mixed mixer model money month months mood morning mostly mother motion mount mouth moved moving muddy muscle music myself nearly needed needs nerve never newer newest night noise normal north noted nothing notice noted nurse occur ocean offer office often older online opened opening option orders ordered other others ought ounce outer outside owner paced packed pages paint paired panel panic paper parent party paste patch pause peace pedal people perfect period phase phone photo piece pinch pitch place plain plan planed planned planner plant plate plates plays please pleased plenty point pools poor porch pores posts pound power press pressed pretty price pride prime print prior prize proper proud prove pulse pumps punch puppy purse pushed quick quiet quite quota radio raise raised range rapid rated rates ratio reach reached react ready really reason recent record red reduce relax reply reset rested resting right rough round route royal ruined rules running safer sales salty same sauce saved saves saving scale scared scene scoop scope score scored scream second seems seen sense series serve served serves session seven share shared sharp sheet shelf shift shirt shock shoes shoot shore short should shoulder shout shown shows sick sides sight silly simple since singe single sitting sixth sizes skill skins skips sleep sleepy slept slice slices slide slight slowly small smart smell smile smoke smooth snack snacks solid solve soon sorry sound source south space spare speak speed spell spend spent spice spicy spike spine split spoke spoon sport sports spread spring squad stack staff stage stairs stake stale stamp stand stare start started state stays steady steal steam steel steep steps stick still sting stock stolen stomach stone stood stool stop store storm story stove strap street strength stress stretch strict strike string strong study stuff style sugar suggest summer sunny super supper surely sweat sweaty sweet swift swing table taken takes taking target taste tasted tasty taught teach teams tears teeth tempo tends tense tests thank thanks their theme there these thick thigh thing things think third those though three threw throat throw thumb tiger tight timer times tired title toast today toilet tongue tonic torch total touch tough tower track trade trail train trained trash treat treats trend trial trick tried tries trips truck truly trust truth trying twice twist under union until upper upset urban usual usually value video visit vital voice waist waited walked walking wants warmer washed wasted watch watched water weary weather weekly weeks weigh weighed weight weird wheat wheel where which while white whole whose wider woman women world worry worse worst worth would wound wrist write wrong wrote yield young yours youth zeros choke fired penner ' +
    // Hindi words for eating, drinking and times of day.
    'khaya khayi khaye khaaya khana khane khake peena piya piyi liya kiya gaya nahi nahin subah shaam dopahar raat kuch bahut thoda thodi abhi mera meri mere wahan yahan ' +
    // Names and rarer words that would otherwise pass for a slip.
    'american ample apparatus avail babel baron baton batter beacon breeder breeze browning bugger burglar burner buster butler caddy candid carlos carnival chang changed changes changing channels chaos cheating cheeky cheery childish chilling cinder cindy clips coder complain complaint complaints compliant conscious cootie corvette courtney cracked creating creation creative creature crises crisis crisp cutler dater directive duckling dumping electoral electric electrical electron finis fitter franklin frankness freed gamer garner grace granular graze greeny gripe grope headlock hilda holiness homey honeybee idler insolate insulate insult isolated jagger jolly karachi karma kashi khadi khaki khatri lapse laser lasso lathe latter leger magpie mandolin mange margaret margarine maria marine mario martha matrices matthias matti memory milestone modal moisture mongo murmur mutation mutterer noddle oliver orbit outlives pagoda paltry pander panther pantry pants paperless paranoia partisan partless partners partridge pasha penalty pence penny perch pests piazza pitas pleach poach poppy potion preach presto prone protean protects prude quina rabbi rabid racket raising rajah ramesh raven ravens roasters rocker rocky roosted rooster roster salman salon saloon sandra sandy santa scorch scrabble scrimp seedy sends shade shaken shaker shaky shame shankar shape shapes shave sheer shoji slake smoother smoothing smoothly snake sneak snicker status stead steed stickers streak sundry sweetness talisman temper tropical turner turnkey vegetate vinyl wedged whipper whisk whisker wrappers'
);

/** Words worth correcting that are only ever part of a name, or say how it was made. */
const INSIDE = 'boiled grilled scrambled roasted masala curry juice protein tandoori makhani tikka matar palak chilli fried schezwan pulao'.split(' ');

/** Food names that are ordinary words too, so nothing is corrected to them. */
const UNSURE = wordSet('isolate shake rocket ranch marie monaco modak complan electral digestive gainer bounty rotie creatine appam fanta maggie matar');

let known: Set<string> | null = null;
let foodWords: string[] = [];
let gymWords: string[] = [];
function vocabulary() {
  if (known) return known;
  const wordsOf = (xs: string[]) => [...new Set(xs.flatMap((x) => x.toLowerCase().match(/[a-z]+/g) ?? []))];
  const food = wordsOf(FOODS.flatMap((f) => f.aliases));
  const gym = wordsOf(ALL_EXERCISES.flatMap((e) => [e.name, ...e.aliases]));
  known = new Set([...food, ...gym, ...ORDINARY, ...SILENT, ...PREPARED, ...QUALIFIER, ...CASUAL, ...DAYS, ...Object.keys(USUAL)]);
  foodWords = [...new Set([...FOODS.flatMap((f) => f.aliases).filter((a) => /^[a-z]+$/.test(a)), ...INSIDE])].filter((w) => w.length > 4 && !ORDINARY.has(w) && !SILENT.has(w) && !UNSURE.has(w));
  gymWords = gym.filter((w) => w.length > 3);
  return known;
}

/** Letters added, dropped, changed or swapped to get from one word to the other, up to `max`. */
export function slips(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      next.push(d);
    }
    before = row;
    row = next;
  }
  return row[b.length];
}

/** The food word a slip was meant to be, or null when none is close or two are. */
export function meant(word: string): string | null {
  if (word.length < 5 || singulars(word).some((w) => vocabulary().has(w))) return null;
  vocabulary();
  const max = word.length > 7 ? 2 : 1;
  const nearest = (pool: string[]) => {
    let best = max + 1;
    let found: string[] = [];
    for (const target of pool) {
      if (target[0] !== word[0]) continue;
      const d = Math.min(slips(word, target, max), slips(word, `${target}s`, max));
      if (d < best) [best, found] = [d, [target]];
      else if (d === best && d <= max) found.push(target);
    }
    return { best, found };
  };
  const food = nearest(foodWords);
  if (food.best > max || nearest(gymWords).best <= food.best) return null;
  // Two spellings of one thing are no doubt: any of them finds it.
  const of = new Set(food.found.map((w) => findFoods(w)[0]?.of.name ?? w));
  return of.size === 1 ? food.found[0] : null;
}

const EATING = /\d|\b(?:ate|eat|eaten|had|have|drank|drink|breakfast|brunch|lunch|dinner|supper|snack|log|add|remove|delete|replace|change|swap|with|and)\b/;

/** "Chiken 200g" is chicken, and the reply says so. Words that don't end up naming a food stay as typed. */
function respell(text: string, notes: string[]) {
  if (!EATING.test(text) && words(text).length > 4) return text;
  let s = text;
  for (const typed of new Set(text.match(/[a-z]{5,}/g) ?? [])) {
    const word = meant(typed);
    if (!word) continue;
    const next = s.replace(re(`\\b${typed}\\b`, 'g'), word);
    const at = next.search(re(`\\b${word}\\b`));
    const used = PREPARED.has(word) ? findFoods(next).length > 0 : findFoods(next).some((h) => at >= h.start && at < h.end);
    if (!used) continue;
    s = next;
    notes.push(`I read ${quote(typed)} as ${word}.`);
  }
  return s;
}

// ---- Stated calories and macros ----------------------------------------------------------

const KCAL = '(?:kcals?|k\\s?cals?|cals?|calories|calorie|calory)';
const MACROS = { protein: '(?:proteins?|prot)', carbs: '(?:carbs?|carbohydrates?)', fat: '(?:fats?)' } as const;
type Macro = keyof typeof MACROS;
/** "20 g protein bar" is a bar, not 20 g of protein. */
const PRODUCT = '(?!\\s+(?:bars?|shakes?|powder|cookies?|smoothie|oats|isolate|drinks?|milk|balls?|bread|chips|wafers?|pancakes?|yogh?urt|curd|free|puffs?|water|muesli|cereal|snacks?|ladd?oos?)\\b)';
const G = '(?:g|gms?|grams?)';

export type Stated = { kcal?: number; protein?: number; carbs?: number; fat?: number; per100: boolean; rest: string };

/** "450 kcal", "20g protein", "carbs: 30". `rest` is the text without them. */
export function stated(text: string): Stated {
  const out: Stated = { per100: false, rest: text };
  const take = (pattern: string) => {
    const m = out.rest.match(re(pattern));
    if (m) out.rest = out.rest.replace(m[0], ' ');
    return m && Number(m[1]);
  };
  const kcal = take(`(${N})\\s*${KCAL}\\b`) ?? take(`\\b${KCAL}\\s*[:=-]?\\s*(${N})(?!\\s*${G}\\b)`);
  const kj = kcal ?? take(`(${N})\\s*(?:kj|kilojoules?)\\b`);
  if (kj !== null) out.kcal = kcal ?? Math.round(kj / 4.184);
  // "Protein 20g carbs 30g" names each figure first; "20g protein 30g carbs" names it after.
  const any = Object.values(MACROS).join('|');
  const named = out.rest.search(re(`\\b(?:${any})\\s*[:=-]?\\s*${N}`));
  const counted = out.rest.search(re(`${N}\\s*(?:${G}\\s*)?(?:of\\s+)?(?:${any})\\b${PRODUCT}`));
  const first = named >= 0 && (counted < 0 || named < counted);
  for (const key of Object.keys(MACROS) as Macro[]) {
    const label = MACROS[key];
    const n = first
      ? take(`\\b${label}\\s*[:=-]?\\s*(${N})\\s*${G}?(?![a-z])`)
      : (take(`(${N})\\s*${G}\\s*(?:of\\s+)?${label}\\b${PRODUCT}`) ?? take(`(${N})\\s+${label}\\b(?=\\s*(?:$|[,;]|\\d))`));
    if (n !== null) out[key] = n;
  }
  if (out.kcal !== undefined || out.protein !== undefined || out.carbs !== undefined || out.fat !== undefined) {
    out.rest = out.rest.replace(/\bper\s+100\s*(?:g|gms?|grams?|ml)\b/, () => {
      out.per100 = true;
      return ' ';
    });
  }
  return out;
}

const hasFigures = (s: Stated) => s.kcal !== undefined || s.protein !== undefined || s.carbs !== undefined || s.fat !== undefined;
/** Calories that aren't in a food: burned, aimed for, or a day's worth. */
const NOT_EATEN = /\b(?:burn\w*|goals?|targets?|left|remaining|deficit|surplus|limit|maintenance|daily|per day|a day|budget|bmr|tdee|cycling|cycled|swimming|swam|running|ran|jogging|walking|walked|gym|cardio|treadmill|hiit|zumba|workout|session|steps?)\b/;

/** A food that isn't in the table, or a dish made of several that are, logged from the figures given for it. */
export function ownFigures(text: string, out: ParseResult, mealSaid = false): { item?: FoodItem; text: string } {
  const s = stated(text);
  if (!hasFigures(s) || NOT_EATEN.test(text)) return { text };
  const hits = findFoods(s.rest);
  const [hit] = hits;
  const others = new Set(hits.map((h) => h.of.name)).size > 1;
  const next = hit && words(s.rest.slice(hits.at(-1)!.end)).find((w) => !/^\d/.test(w) && !SILENT.has(w));
  const more = !!next && !PREPARED.has(next) && !QUALIFIER.has(next) && !plainWord(next) && !re(`^${UNIT_RE}`).test(next) && /^\s*[a-z]/.test(s.rest.slice(hits.at(-1)!.end));
  if (hit && !others && !more) return { text };
  if (others && /\d/.test(s.rest)) {
    // "2 eggs 1 toast 300 kcal": the figure is for all of it, and the amounts are known anyway.
    out.notes.push(`I used the amounts of each food and not ${quote(text.match(re(`${N}\\s*(?:${KCAL}|${G})[^,]*`))?.[0] ?? text)}, because I couldn’t tell which food it was for.`);
    return { text: s.rest };
  }
  if (others && s.kcal === undefined) return { text };

  let rest = s.rest;
  let grams = 0;
  const m = rest.match(re(MASS_RE));
  if (m) {
    grams = mass(m[1], m[2]);
    rest = rest.replace(m[0], ' ');
  }
  const count = Number(rest.match(re(`(${N})`))?.[1] ?? 1);
  const each = /\b(?:each|apiece)\b/.test(rest) ? count : 1;
  const name = words(rest.replace(/\b(?:at|in|from)\s+(?:(?:the|a|an|my|our)\s+)?(?:friend'?s?'?\s+)?([a-z]+)\b/g, (all, w: string) => (plainWord(w) ? ' ' : all)).replace(re(`${N}\\s*(?:x\\b)?\\s*(?:${UNIT_RE})?`, 'g'), ' ')).filter((w) => /^[a-z]/.test(w) && !SILENT.has(w) && !/^(?:containing|having|total|worth)$/.test(w));
  // "Lunch at a restaurant, 900 kcal" says how much, not what.
  const place = !name.some((w) => !plainWord(w) && !PREPARED.has(w) && !QUALIFIER.has(w));
  if (name.length > 6 || (place && (s.kcal === undefined || (!name.length && !mealSaid)))) return { text };
  const times = s.per100 ? (grams || 100) / 100 : each;
  if (s.per100 && !grams) grams = 100;
  const title = place ? 'Quick entry' : name.join(' ').replace(/^./, (c) => c.toUpperCase());
  const macros = { protein: (s.protein ?? 0) * times, carbs: (s.carbs ?? 0) * times, fat: (s.fat ?? 0) * times };
  let kcal = (s.kcal ?? 0) * times;
  if (s.kcal === undefined) {
    if (s.protein !== undefined && s.carbs !== undefined && s.fat !== undefined) {
      kcal = 4 * macros.protein + 4 * macros.carbs + 9 * macros.fat;
      out.notes.push(`I worked out the calories in ${title.toLowerCase()} from its protein, carbs and fat.`);
    } else out.notes.push(`You didn’t give calories for ${title.toLowerCase()}, so they count as 0. Add them, such as “${title.toLowerCase()} 200 kcal”.`);
  }
  if (kcal > MAX_KCAL || grams > MAX_GRAMS) {
    out.notes.push(`${quote(text)} comes to ${fmtNum(Math.round(kcal))} kcal, which looks wrong, so I left it out. Check the number and send it again.`);
    return { text: '' };
  }
  if (count > 1 && each === 1 && !s.per100) out.notes.push(`I took the figures for ${title.toLowerCase()} as the total for ${count}. If they’re for one, add “each”.`);
  disagree(title, kcal, macros, out.notes);
  return { text: '', item: { name: title, grams: Math.round(grams), kcal: Math.round(kcal), protein: Math.round(macros.protein), carbs: Math.round(macros.carbs), fat: Math.round(macros.fat) } };
}

function disagree(name: string, kcal: number, m: Record<Macro, number>, notes: string[]) {
  const least = 4 * m.protein + 4 * m.carbs + 9 * m.fat;
  if (kcal && least > kcal * 1.25 + 20) notes.push(`The protein, carbs and fat for ${name.toLowerCase()} come to more than ${fmtNum(Math.round(kcal))} kcal, so one of the figures may be off.`);
}

// ---- What belongs together -----------------------------------------------------------------

/** What's inside a sandwich, wrap or salad, in the grams one usually holds. */
const FILLING: Record<string, number> = {
  Paneer: 50, Cheese: 21, 'Chicken breast': 80, 'Roast chicken': 80, 'Chicken tikka': 75, 'Paneer tikka': 60, Eggs: 50, 'Fried egg': 46, 'Egg whites': 33, Tuna: 70, Salmon: 80, Prawns: 60, Tofu: 60, Ham: 30, Salami: 20, Bacon: 16, 'Turkey breast': 56, Sausage: 50, Falafel: 51,
  Butter: 7, Ghee: 5, Mayonnaise: 14, 'Peanut butter': 16, 'Almond butter': 16, 'Chocolate spread': 20, Jam: 15, 'Cream cheese': 20, Hummus: 30, 'Green chutney': 10, 'Coconut chutney': 15, Ketchup: 10, Pesto: 10, Guacamole: 30, 'Salad dressing': 15, 'Cooking oil': 7, Honey: 7, 'Soy sauce': 5, Salsa: 20, Tahini: 10, Pickle: 5,
  Lettuce: 15, Tomato: 40, Onion: 20, Cucumber: 40, Capsicum: 25, Mushrooms: 40, Avocado: 50, Potato: 60, 'Sweet potato': 60, 'Sweet corn': 40, Olives: 12, Broccoli: 50, Spinach: 20, Beetroot: 30, Carrot: 30, Cabbage: 30, Chickpeas: 60, 'Kidney beans': 50, Quinoa: 60, Sprouts: 40, Kale: 30, Zucchini: 40, Asparagus: 40, 'Green peas': 30, Radish: 15,
  Walnuts: 10, Almonds: 8, Peanuts: 10, Cashews: 8, 'Pumpkin seeds': 8, 'Sunflower seeds': 8, 'Chia seeds': 5, Apple: 50, Banana: 60, Lemon: 5, Pomegranate: 30, 'Greek yogurt': 30, Yogurt: 30,
};
/** A plain one of these is its bread, once the fillings are told. */
const WRAPPER: Record<string, [string, number]> = { Sandwich: ['Bread', 70], 'Veg wrap': ['Tortilla', 60], 'Veg roll': ['Paratha', 80] };
const HOLDS = /sandwich|wrap|\broll\b|\bsub\b|burger|toast|salad$|quesadilla|taco/i;
/** Fat spread on something, where a whole tablespoon would be far too much. */
const SPREAD: Record<string, number> = { Ghee: 5, Butter: 7, 'Cooking oil': 5 };

export type FoodPiece = Piece & {
  /** The word or mark before it. */
  by?: string;
  /** Grams it comes to when no amount is said, because it's part of the food before it. */
  part?: number;
  /** A plain sandwich logged as its bread. */
  base?: boolean;
  /** A thali or smoothie whose parts are all named. */
  spelledOut?: boolean;
};

/** Splits a message on `at`, keeping what separated the pieces. */
export function cutUp(text: string, at: RegExp): FoodPiece[] {
  const out: FoodPiece[] = [];
  let from = 0;
  let by = '';
  const add = (s: string) => {
    if (s.trim()) out.push({ text: s, by });
  };
  for (const m of text.matchAll(re(at.source, 'g'))) {
    add(text.slice(from, m.index));
    by = m[0].trim() || '\n';
    from = m.index + m[0].length;
  }
  add(text.slice(from));
  return out;
}

const foodOf = (p: FoodPiece) => findFoods(stated(p.text).rest)[0]?.of;
const countIn = (s: string) => Number(s.match(re(`(?:^|\\s)(${N})(?!\\s*(?:${MASS.map(([u]) => u).join('|')})\\b)`))?.[1] ?? 1);

/** An amount and nothing else. */
const AMOUNT_ONLY = re(`^\\s*(?:(?:about|around|maybe|just|only|approx)\\s+)*(?:${HOW_MUCH}|an?\\s+(?:${UNIT}|piece))\\s*$`);

/** Words about the day, not the food. */
const TALK = wordSet('flight flights meeting meetings traffic woke wake slept sleep sleepy tired exhausted busy hectic lazy deadline exam exams weather rain raining rainy day days week travel travelling traveling hungry starving stomach bloated shopping movie match work working worked weekend sunday monday tuesday wednesday thursday friday saturday guests relatives visited visiting drive driving commute airport class classes lecture feeling felt feel mood stressed happy sad sorry boring rushed rush skipped home late');

/** "Early flight", said beside food that was logged. */
export const smallTalk = (text: string) => !/\d/.test(text) && words(text).some((w) => TALK.has(w));

/** Joins figures to their food, and marks what's inside a sandwich, salad or thali. */
export function gather(pieces: FoodPiece[], notes: string[], isTraining: (s: string) => boolean): FoodPiece[] {
  const out: FoodPiece[] = [];
  let since: FoodPiece[] = [];
  for (const p of pieces) {
    if (p.by === '.' || p.by === '\n') since = [];
    const s = stated(p.text);
    const prev = out.at(-1);
    const only = hasFigures(s) && !said(s.rest).filter((w) => w !== 'worth' && !plainWord(w) && !QUALIFIER.has(w)).length;
    if (only && prev && !isTraining(prev.text) && !NOT_EATEN.test(`${prev.text} ${p.text}`)) {
      const several = since.filter((x) => foodOf(x)).length > 1 || new Set(findFoods(prev.text).map((h) => h.of.name)).size > 1;
      if (several && (p.by !== 'with' || /\b(?:total|altogether)\b/.test(p.text))) {
        notes.push(`I didn’t use ${quote(p.text)}, because I couldn’t tell which food it was for.`);
        continue;
      }
      prev.text = `${prev.text} ${p.text}`;
      continue;
    }
    // "Poha, 1 bowl": an amount alone belongs to the food before it.
    if (prev && AMOUNT_ONLY.test(p.text) && !/\d/.test(prev.text) && foodOf(prev) && !isTraining(prev.text)) {
      prev.text = `${prev.text} ${p.text}`;
      continue;
    }
    out.push(p);
    since.push(p);
  }

  // "Pasta with chicken 400 g" doesn't say if that's the chicken or the plate.
  for (let i = 0; i + 1 < out.length; i++) {
    const [p, next] = [out[i], out[i + 1]];
    const m = next.text.match(re(`^(.*[a-z])\\s*(${N})\\s*(kgs?|kilos?|g|gms?|grams?)\\s*$`));
    if (next.by !== 'with' || !m || /\d/.test(p.text) || /\d/.test(m[1]) || out[i + 2]?.by === 'and' || isTraining(p.text)) continue;
    const [a, b] = [foodOf(p), foodOf(next)];
    if (!a || !b || HOLDS.test(a.name) || /thali$/i.test(a.name)) continue;
    const total = mass(m[2], m[3]);
    const usual = a.unitGrams + b.unitGrams;
    if (total < usual / 2) continue;
    const first = Math.round((total * a.unitGrams) / usual);
    p.text = `${p.text} ${first} g`;
    next.text = `${m[1]} ${total - first} g`;
    notes.push(`I took ${total} g as the whole plate, so I split it into ${lower(a)} ${first} g and ${lower(b)} ${total - first} g. If it was only the ${lower(b)}, say “${total} g ${lower(b)}”.`);
  }

  for (let i = 0; i + 1 < out.length; i++) {
    const p = out[i];
    if (!/^(?:with|w\/)$/.test(out[i + 1].by ?? '')) continue;
    const food = foodOf(p);
    if (!food) continue;
    const listed = (j: number) => j < out.length && (j === i + 1 || /^(?:,|and|&|\+|plus|with|along with)$/.test(out[j].by ?? ''));
    if (/thali$/i.test(food.name)) {
      let found = 0;
      for (let j = i + 1; listed(j); j++) found += findFoods(out[j].text).length;
      if (found > 1) {
        p.spelledOut = true;
        notes.push('I logged the dishes you named in the thali, each as a usual serving where you didn’t say how much.');
      }
      continue;
    }
    // "A shake with 2 scoops of whey" has only those two.
    if (/^(?:Whey protein|Fruit smoothie|Protein smoothie|Milkshake)$/.test(food.name) && /\b(?:shake|smoothie)s?\b/.test(p.text)) {
      const inside: string[] = [];
      for (let j = i + 1; listed(j); j++) inside.push(...findFoods(out[j].text).map((h) => h.of.name));
      if (food.name === 'Whey protein' ? inside.includes(food.name) : inside.length > 1) {
        p.spelledOut = true;
        notes.push(`I logged what you named in the ${/smoothie/.test(p.text) ? 'smoothie' : 'shake'}.`);
      }
      continue;
    }
    if (!HOLDS.test(food.name)) {
      const top = foodOf(out[i + 1]);
      if (top && SPREAD[top.name]) out[i + 1].part = SPREAD[top.name] * Math.max(1, food.piece === food.unitGrams ? countIn(p.text) : 1);
      continue;
    }
    const names: string[] = [];
    for (let j = i + 1; listed(j); j++) {
      const inside = foodOf(out[j]);
      if (!inside) {
        if (j === i + 1) break;
        continue;
      }
      const grams = FILLING[inside.name];
      if (!grams) break;
      out[j].part = grams * countIn(p.text);
      names.push(lower(inside));
    }
    if (!names.length) continue;
    p.base = !!WRAPPER[food.name];
    notes.push(p.base ? `I counted the ${lower(food).replace(/^veg /, '')} as its bread plus ${list(names)}, in usual amounts where you didn’t say.` : `I added a usual amount of ${list(names)} to the ${lower(food).replace(/^green /, '')}.`);
  }
  return out;
}

/** Dishes named after what's in them. "Kiwi muffin" isn't a kiwi and a plain muffin. */
const NAMED_FOR = /^(?:sandwich|croissant|roll|wrap|burger|pizza|cake|muffin|pancake|pie|cookie|smoothie|milkshake|biryani|pulao|paratha|dosa|kebab|pakora|momo|cutlet|donut|brownie|pastry|puff|samosa|barfi|halwa|kheer)(?:e?s)?$/;

/** Takes out dishes it knows only in part, and quotes them as unknown. */
export function oddDishes(text: string, out: ParseResult): string {
  const hits = findFoods(text);
  let s = text;
  for (let i = hits.length - 1; i > 0; i--) {
    const [a, b] = [hits[i - 1], hits[i]];
    const between = text.slice(a.end, b.start);
    if (!/^[\s-]+$/.test(between) || !NAMED_FOR.test(text.slice(b.start, b.end)) || !FILLING[a.of.name] || /s$/.test(text.slice(a.start, a.end))) continue;
    const start = text.slice(0, a.start).search(re(`(?:${N}|\\ban?)\\s*(?:${UNIT_RE}\\s*(?:of\\s+)?)?(?:[a-z]+\\s+)?$`));
    const from = start < 0 ? a.start : start;
    out.unknown.push(text.slice(from, b.end).trim());
    s = `${s.slice(0, from)} ${s.slice(b.end)}`;
    i--;
  }
  return s;
}

// ---- How much ---------------------------------------------------------------------------

export type Amount = { grams: number; rest: string; notes: string[]; /** How many, for "each". */ count: number; /** Whether an amount was said. */ given: boolean };

const SIZE = 'extra large|xl|extra small|large|big|huge|jumbo|small|mini|medium|regular|heaped|level|full|tall|grande|venti';
const TIMES: Record<string, number> = { 'extra large': 1.6, xl: 1.6, huge: 1.6, jumbo: 1.6, large: 1.3, big: 1.3, small: 0.75, 'extra small': 0.5, mini: 0.5, heaped: 1.3 };
/** Coffee shop cups, in ml. */
const CUPS: Record<string, number> = { tall: 355, grande: 475, venti: 590 };
/** Words around a food that say nothing about it. */
const CASUAL = wordSet('till until nothing free post pre cheat light snacked opened stall beach road roadside street diwali holi eid christmas navratri onam rakhi iftar sehri fast fasting because grandma grandmother granny nani dadi dad dads colleague colleagues wife husband roommate neighbour neighbor shared split khaya khayi khaye khaaya khana piya piyi peena liya anyway anyways itself finally honestly basically literally already again actually btw suppose guess outside restaurant hotel office party home canteen hostel mess trip bus dhaba cafe wedding place house airport station flight train mall college school friend friends uncle aunty mom mum moms mums sent treat birthday function buffet delivery takeaway takeout yummy lovely favourite favorite famous local bro yaar yar bhai lol haha hehe btw tho though style type kind dish wala wali wale desi ka ki ke ko bhi guys sir man mate buddy total overall etc alone too one ones thing things bit lots plenty lot few couple usual normal regular simple basic home food veg ordered grabbed finished munched devoured sipped leftover leftovers homestyle mcdonalds mcd dominos starbucks restaurant swiggy zomato');

const plainWord = (w: string) => CASUAL.has(w.replace(/'s?$/, ''));

export function readAmount(text: string, food: FoodInfo, how: { plural?: boolean; part?: number } = {}): Amount {
  let s = text;
  const notes: string[] = [];
  const take = (pattern: string) => {
    const m = s.match(re(pattern));
    if (m) s = s.replace(m[0], ' ');
    return m;
  };
  const done = (grams: number, count = 1, given = true): Amount => ({ grams, rest: s, notes, count, given });
  const ignore = (m: RegExpMatchArray | null) => m && notes.push(`For ${food.name} I didn’t use ${quote(m[0])}.`);

  // Clock times are not amounts of the food, and neither is a tablet's strength.
  s = s.replace(re(`${N}\\s*(?:iu|mg|mcg)\\b`, 'g'), ' ');
  ignore(take(`(?:\\bat\\s+)?\\b\\d{1,2}(?::\\d\\d)?\\s*[ap]\\.?m\\b`));
  ignore(take(`(?:\\bat\\s+)?\\b\\d{1,2}:\\d\\d\\b`));
  const hour = take('\\b(?:at|around|by|@)\\s*(1[0-2]|[1-9])\\b(?![:.]\\d|\\s*(?:[a-z|]|\\d*\\s*x))');
  if (hour) notes.push(`I didn’t use ${quote(hour[0])}. Add am or pm, and I’ll put it under the right meal.`);
  ignore(take(`\\bat\\s+\\d+\\b(?!\\s*[a-z])`));

  // "2-3" and "2 or 3" are taken in the middle.
  s = s.replace(re(`(^|[^\\d.])(${N})\\s*(?:-|to|or)\\s*(${N})(?![\\d.])`), (all, pre, a, b) => {
    const [low, high] = [Number(a), Number(b)];
    if (low >= high || high > low * 4) return all;
    notes.push(`I took “${a}-${b}” of ${lower(food)} as ${Number(((low + high) / 2).toFixed(2))}.`);
    return `${pre}${(low + high) / 2}`;
  });

  let m = take(`(?:(${N})\\s*(?:x\\s*)?\\s)?${MASS_RE}`) ?? take(`(${N})\\s*x\\s*${MASS_RE}`);
  if (m) {
    const grams = mass(m[2], m[3]);
    const each = !m[1] && /\beach\b/.test(s) ? take(`(${N})`) : null;
    const count = Number(m[1] ?? each?.[1] ?? 1);
    return done(grams * count, count);
  }

  // Vague amounts are a share of a usual serving.
  let vague = 1;
  m = take('\\b(?:just\\s+)?(?:a\\s+)?(?:(?:little|tiny|small)\\s+(?:bit|amount)|little|bit)\\b(?:\\s+of\\b)?');
  if (m) vague = 0.5;
  else if ((m = take('\\b(?:a\\s+)?(?:lots?|plenty|loads?|large amount)\\b(?:\\s+of\\b)?'))) vague = 1.5;
  if (m) notes.push(`I counted ${quote(m[0])} ${lower(food)} as ${vague === 0.5 ? 'half' : 'one and a half times'} a usual serving.`);

  // "2 cups", "a cup", "a small bowl", and "eggs x3" or "3x eggs".
  m = take(`(?:(${N})\\s*(?:x\\s*)?)?(?:\\b(${SIZE})\\s+)?\\b${UNIT_RE}`);
  let qty = m?.[1] ? Number(m[1]) : 1;
  let size = m?.[2];
  let unit = m?.[3];
  let said = !!m;
  if (!m?.[1]) {
    const n = take(`\\bx\\s*(${N})(?![\\d.])`) ?? take(`(${N})(?:\\s*x\\b)?`);
    if (n) {
      qty = Number(n[1]);
      said = true;
    }
  }
  if (!size) size = take(`\\b(${SIZE})\\b(?=\\s*(?:[a-z]+\\s+)?\\|)`)?.[1] ?? take(`\\|\\s*\\b(${SIZE})\\b`)?.[1];
  if (!s.includes('|')) s = `| ${s}`;
  const own = food.units?.[`${size} ${unit}`] ?? (food.units?.mug && (!unit || unit === 'cup') ? CUPS[size ?? ''] : undefined) ?? (unit ? undefined : food.units?.[size ?? '']);
  if (own) return done(qty * own * vague, qty);
  // A table egg is a large one already.
  const times = food.name === 'Eggs' && !/xl|extra|small|mini/.test(size ?? '') ? 1 : (TIMES[size ?? ''] ?? 1);
  if (times !== 1) notes.push(`I counted the ${size} ${unit ? `${unit} of ` : ''}${lower(food)} as ${times} times a usual one.`);
  const factor = vague * times;

  // "whole" with a food that has no whole size is just "one".
  if (unit && !food.units?.[unit] && /^(?:whole|breast|piece)$/.test(unit)) unit = undefined;
  if (!unit && said && qty < 1 && food.units?.whole) unit = 'whole';
  if (unit) {
    const known = food.units?.[unit];
    if (!known) notes.push(`I counted a ${unit} of ${lower(food)} as ${USUAL[unit]} g, which is a guess.`);
    return done(qty * (known ?? USUAL[unit]) * factor, qty);
  }
  const single = food.piece === food.unitGrams;
  if (!said) {
    if (how.part) return done(how.part * factor, 1, false);
    // "Rotis" is more than one, and "an idli" is one of the two in a serving.
    if (how.plural && single && vague === 1) {
      notes.push(`You didn’t say how many ${lower(food).replace(/s$/, '')}s, so I counted 2.`);
      return done(food.unitGrams * 2 * factor, 2, false);
    }
    if (food.piece && !single && food.piece >= 10) {
      if (/\ban?\s*(?:[a-z]+\s+)?\|/.test(s)) return done(food.piece * factor);
      if (vague === 1) notes.push(`You didn’t say how much ${lower(food)}, so I counted ${food.units?.ladle ? `${food.unitGrams} g` : `${Math.round(food.unitGrams / food.piece)} (${food.unitGrams} g)`}.`);
    }
    if (food.units?.slice && food.units.whole > food.unitGrams && /\ban?\s*(?:[a-z]+\s+)?\|/.test(s)) notes.push(`I counted 1 slice of ${lower(food)}. If you had all of it, say “a whole ${lower(food)}”.`);
    return done(food.unitGrams * factor, 1, false);
  }
  const each = food.piece ?? food.unitGrams;
  if (food.units?.slice && food.units.whole > food.unitGrams) notes.push(`I counted ${qty} slice${qty === 1 ? '' : 's'} of ${lower(food)}. For more, say “${qty} whole ${lower(food)}${qty === 1 ? '' : 's'}”.`);
  if ((qty >= 30 && qty * each > MAX_GRAMS) || (qty >= 20 && !food.piece)) {
    notes.push(`I read “${qty}” as ${qty} g of ${lower(food)}.`);
    return done(qty);
  }
  return done(qty * each * factor, qty);
}

export type How = { /** Written as a plural. */ plural?: boolean; part?: number; base?: boolean };

/** One food's part of a phrase. `text` has the name replaced by "|". */
export function readFood(text: string, whole: string, named: FoodInfo, out: ParseResult, how: How = {}): FoodItem | null {
  const figures = stated(text);
  let food = named;
  let part = how.part;
  let plural = how.plural;
  if (how.base && WRAPPER[named.name]) {
    const [name, grams] = WRAPPER[named.name];
    // Two sandwiches are twice the bread of one.
    food = { ...findFood(name)!, unitGrams: grams, piece: grams, units: undefined };
    part = undefined;
    plural = false;
  }
  const { grams: read, rest, notes, count, given } = readAmount(figures.rest, food, { part, plural });
  let grams = read;
  const [before, after = ''] = rest.split(/\|(.*)/s);
  const extra = (s: string) => said(s).filter((w) => !PREPARED.has(w) && !plainWord(w));
  const tail = extra(after);
  // "Egg katsu" is not eggs, and a wrong number is worse than none.
  const joined = words(after).find((w) => !PREPARED.has(w) && !plainWord(w));
  if (tail.length && joined === tail[0] && /^[a-z]/.test(joined) && !QUALIFIER.has(joined)) {
    out.unknown.push(whole.trim());
    return null;
  }
  if (!grams && figures.kcal === undefined) {
    out.unknown.push(whole.trim());
    return null;
  }
  const each = figures.per100 ? grams / 100 : /\beach\b/.test(rest) ? count : 1;
  const kcal = figures.kcal === undefined ? undefined : figures.kcal * each;
  // "100 kcal of rice" says how much rice there was.
  if (kcal !== undefined && !given && food.kcal) grams = (kcal / food.kcal) * 100;
  let item = itemFor(food, grams);
  if (kcal !== undefined) {
    const usual = item.kcal;
    item = { ...item, kcal: Math.round(kcal) };
    if (given && usual > 20 && (kcal > usual * 2 || kcal < usual / 2)) notes.push(`I used your ${fmtNum(Math.round(kcal))} kcal for ${lower(food)}. That much is usually about ${fmtNum(usual)} kcal.`);
  }
  for (const key of Object.keys(MACROS) as Macro[]) if (figures[key] !== undefined) item[key] = Math.round(figures[key]! * each);
  if (grams > MAX_GRAMS || item.kcal > MAX_KCAL) {
    out.notes.push(`${quote(whole)} comes to ${fmtNum(grams)} g and ${fmtNum(item.kcal)} kcal, which looks wrong, so I left it out. Send it again with the amount, such as “200 g ${lower(food)}”.`);
    return null;
  }
  if (figures.protein !== undefined || figures.carbs !== undefined || figures.fat !== undefined) disagree(food.name, item.kcal, item, notes);
  if (item.kcal > LOTS_KCAL) notes.push(`That’s ${fmtNum(item.kcal)} kcal of ${lower(food)}, so check the amount.`);
  out.notes.push(...notes);
  const unused = [extra(before).join(' '), tail.join(' ')].filter(Boolean);
  if (unused.length) out.notes.push(`For ${food.name} I didn’t use ${unused.map(quote).join(' or ')}.`);
  return item;
}
