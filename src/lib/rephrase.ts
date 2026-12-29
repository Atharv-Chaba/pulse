// The many ways people word a correction, turned into the requests Coach already handles.
// Each looks at what's logged, so "I only had 2 rotis" corrects the rotis if there are any and
// is news if there aren't.
import { dayKey } from './dates';
import { exerciseByName, matchExercise } from './exercises';
import { foodsIn, parseLog } from './parse';
import { ask, NUM, SLOT_WORD, slotsIn } from './say';
import { PERSON } from './remarks';
import { waiting } from './undo';
import type { State } from '@/store/types';

const ATE = '(?:had|ate|drank|took|finished|have)';
const COUNT = `(?:${NUM}|an?|one|two|three|four|five|six|half)`;

/** Foods on today's meals and on cards waiting to be saved. */
function eatenToday(s: State) {
  const cards = waiting(s).flatMap((m) => (m.card?.kind === 'meal' ? m.card.meal.items : []));
  return new Set([...s.meals.filter((m) => m.date === dayKey()).flatMap((m) => m.items), ...cards].map((i) => i.name));
}

/** Whether an exercise named here is in today's log or on a card. */
function inWorkout(s: State, words: string) {
  const name = exerciseByName(words)?.name ?? matchExercise(words)?.name;
  const cards = s.chat.slice(-12).flatMap((x) => (x.card?.kind === 'workout' && !x.card.saved ? [x.card.workout] : []));
  return !!name && [...s.workouts.filter((w) => w.date === dayKey()), ...cards].some((w) => w.exercises.some((e) => e.name === name));
}

/** "Husband had chicken curry, I had egg curry": only the second half is this person's. */
function mineOnly(text: string): string {
  const who = `(?:(?:my|the|our)\\s+)?${PERSON}(?:\\s+and\\s+${PERSON})?`;
  const m = text.match(new RegExp(`^(?:${who}|he|she|they)\\s+(?:had|ate|got|ordered|drank|took|wanted|made|cooked)\\s+(.+?)(?:\\s*[,;.]\\s*|\\s+)(?:but\\s+|and\\s+|while\\s+|so\\s+)?(?=(?:i|me)\\b)(.+)$`, 'i'));
  if (m) {
    const mine = m[2].replace(/^me\s+/i, 'I had ').replace(/\bwith (?:it|them|that)\b/i, `with ${m[1]}`);
    // "...ate 3 samosas, I had 1": one of the same.
    const one = mine.match(new RegExp(`^i\\s+(?:only |just |also )*${ATE}\\s+(?:only |just )*(${COUNT})(?:\\s+(?:only|too|as well))?[.!]*$`, 'i'));
    return one ? `I had ${one[1]} ${m[1].replace(new RegExp(`^(?:${COUNT}|some|the)\\s+`, 'i'), '')}` : mine;
  }
  // "My wife made 2 rotis, I ate them"; "cooked for my kids and I had 2 rotis"
  const made = text.match(new RegExp(`^(?:${who}|he|she|they)\\s+(?:made|cooked|bought|got|ordered)\\s+(?:me\\s+)?(.+?)\\s*(?:,|and|which|that)\\s*(?:and\\s+)?i\\s+(?:ate|had|finished)\\s+(?:them|it|that|all|everything)(?:\\s+all)?[.!]*$`, 'i'));
  if (made) return `I had ${made[1]}`;
  const after = text.match(new RegExp(`^i\\s+(?:cooked|made|packed)\\s.*?\\bfor\\s+${who}\\s*(?:,|and|but)\\s*(?:and\\s+|but\\s+)?(?=i\\s+(?:had|ate)\\b)(.+)$`, 'i'));
  if (after) return after[1];
  text = text.replace(new RegExp(`\\s+(?:with|and)\\s+my\\s+(?:(?:whole|office|school|college|old)\\s+)?${PERSON}(?=\\s*(?:$|[,.!]|at\\b|in\\b|for\\b|today|yesterday|tonight))`, 'i'), '');
  return text.replace(new RegExp(`(?:\\s*[,;.]\\s*|\\s+)(?:and|but|while)?\\s*(?:my\\s+)${PERSON}\\s+(?:had|ate|got|ordered|drank)\\s+[^,;.]*$`, 'i'), (all, at: number) => (/^i\b/i.test(text) && at > 0 ? '' : all));
}

/** The message as one or more plainer ones, done in order. */
export function rephrase(said: string, s: State): string[] {
  // "Someone brought donuts, had one donut"
  const typed = said.replace(/^(?:someone|somebody|(?:a|my|our|the)\s+(?:colleague|co-?worker|neighbou?r|office|boss|teacher|client)s?)\s+(?:brought|got|made|bought|gave(?: me| us)?|ordered)\s+[^,.;]*[,.;]\s*(?:and\s+|so\s+)?(?=(?:i\s+)?(?:had|ate|took|tried)\b)/i, '');
  // "Went to a cafe with my friends and had pasta"
  let text = mineOnly(typed.replace(/^(?:i |we )?(?:went|was|were|stopped|dropped) (?:to|at|by|out)\b[^,.\d]*?(?:,|\.|\s+and|\s+where)\s+(?:i |we )?(?=(?:had|ate|drank|got|ordered)\b)/i, 'I '));
  const has = eatenToday(s);
  const known = (words: string) => foodsIn(words).some((f) => has.has(f.name));
  /** What's logged under a short name: "the bar" is the protein bar. */
  const called = (words: string) => (known(words) ? words : /^[a-z]{3,}$/.test(words) ? [...has].find((n) => n.toLowerCase().split(' ').includes(words))?.toLowerCase() : undefined);
  text = text.replace(/^(?:hmm+|umm+|uh+|ugh)\b[\s,.]+(?=\S)/i, '');
  const low = text.toLowerCase().replace(/[\s.!]+$/, '').replace(/^(?:hmm+|umm*|uh+|ugh|oh|btw|yo|oops|sorry|wait|no|nah)\b[\s,.]+(?=\S)/, '');
  let m: RegExpMatchArray | null;
  // "No the run was 4 km": the "no" is about before, not about the run.
  text = text.replace(/^(?:(?:oh dear|oh no|oh|no|nope|wait)[\s,]+)+(?=(?:the|my|it|that)\b|i (?:did|had|only|ate)\b)/i, 'actually ');

  // "Cancel that, I had 2 rotis"
  if ((m = low.match(/^((?:cancel|scrap|forget|delete|remove|drop) (?:that|it|this))\s*[,.;-]?\s+(?=(?:i|we|actually|it was|had|ate)\b)(.+)$/))) return [m[1], m[2].replace(/^(?:actually|it was)\s+/, 'had ')];
  // "Actually didn't eat the bar, remove it", "didn't have the dal"
  m = low.match(/^(?:actually\s+|i\s+|so\s+)*(?:didn't|did not|never)\s+(?:actually\s+|really\s+)?(?:eat|have|drink|finish|ate|had|drank)\s+(?:the |my |that |any )*(.+?)(?:\s*[,.;]\s*(?:so\s+)?(?:remove|delete|take)\s+(?:it|that|them)(?:\s+(?:off|out))?)?$/);
  // "Didn't eat eggs, ate chicken"
  const other = m?.[1].match(/^([a-z ]+?)[\s,]+(?:i\s+)?(?:ate|had)\s+(.+)$/);
  if (other && known(other[1]) && foodsIn(other[2]).length) return [`replace ${other[1]} with ${other[2]}`];
  if (m && !new RegExp(`^${SLOT_WORD}$`).test(m[1]) && !/\bnever (?:eat|have|drink)\b/.test(low) && !/\b(?:out|at|in|on|from|yet|until|because|today's)\b/.test(m[1])) {
    const half = m[1].match(/^(.+?)[\s,.;]+(?:(?:i|only|just|ate|had|about|maybe|like)\s+)*half(?:\s+(?:of )?it)?$/);
    const [part, whole] = [half && called(half[1]), called(m[1])];
    if (part) return [`scale ${part} by half`];
    if (whole && !/^all\b|\bhalf\b/.test(m[1]) && !/\bfinish\b/.test(low)) return [`remove the ${whole}`];
  }
  // "I meant 76.4 this morning not 78.4", when 78.4 is the weigh-in
  if ((m = low.match(new RegExp(`(${NUM})\\b.*\\bnot\\s+(${NUM})(?:\\s*kg)?$`))) && s.weights.some((w) => w.date === dayKey() && w.kg === Number(m![2]))) return [`i weigh ${m[1]}`];
  // "It was tuna not chicken", of a chicken sandwich
  if ((m = low.match(/^(?:actually\s+)?(?:it|that)\s+was\s+([a-z]+),?\s+not\s+([a-z]+)$/))) {
    const [, right, wrong] = m;
    const dish = [...has].find((n) => n.toLowerCase().split(' ').length > 1 && n.toLowerCase().split(' ').includes(wrong));
    const now = dish?.toLowerCase().replace(new RegExp(`\\b${wrong}\\b`), right);
    if (dish && now && foodsIn(now)[0]?.name.toLowerCase() === now) return [`replace ${dish.toLowerCase()} with ${now}`];
  }
  // "Remove the jam from breakfast, it was just butter"
  if ((m = low.match(/^((?:remove|delete)\s+[^,]+),\s*(?:it|that|there)\s+(?:was|is)\s+(?:just|only)\s+[^,]+$/))) return [m[1]];
  // "Delete apple and coffee", in two meals or one
  if ((m = low.match(/^(?:remove|delete)\s+(?:the |my )?([a-z ]+?)\s*(?:,|\band\b)\s*(?:the |my )?([a-z ]+)$/)) && !new RegExp(`\\b(?:${SLOT_WORD}|meal|workout|everything|all)\\b`).test(low) && called(m[1]) && called(m[2]) && foodsIn(m[1]).length === 1 && foodsIn(m[2]).length === 1) return [`remove ${called(m[1])}`, `remove ${called(m[2])}`];
  // "Delete lunch and bench"; "remove 1 egg and the toast"; "change eggs to 3 and toast to 2"
  if ((m = low.match(/^(?:remove|delete)\s+(.+?)\s+and\s+(.+)$/)) && !/\b(?:except|but|not)\b/.test(low)) {
    const [, x, y] = m;
    const slot = (w: string) => new RegExp(`^(?:the |my |today's )?${SLOT_WORD}$`).test(w);
    const part = (w: string) => slot(w) || (!!matchExercise(w) && !foodsIn(w).length) || known(w);
    if (part(x) && part(y) && !(slot(x) && slot(y)) && (/\d|\b(?:an?|one)\b/.test(low) || slot(x) !== slot(y))) return [`remove ${x}`, `remove ${y}`];
  }
  if ((m = low.match(/^(?:change|make|set)\s+(.+?\s+to\s+.+?)\s+and\s+(.+?\s+to\s+.+)$/)) && known(m[1]) && known(m[2])) return [`change ${m[1]}`, `change ${m[2]}`];
  if ((m = low.match(/^(.*\b(?:goal|target)\b[^,]*\d[^,]*),\s*(.*\b(?:goal|target)\b.*\d.*)$/))) return [m[1], m[2]];
  // "Delete the cod meal"
  if ((m = low.match(/^(?:remove|delete)\s+(?:the |my )?(.+?)\s+meal$/)) && foodsIn(m[1]).length) {
    const [food] = foodsIn(m[1]);
    const meals = s.meals.filter((x) => x.date === dayKey() && x.items.some((i) => i.name === food.name));
    if (meals.length === 1 && s.meals.filter((x) => x.date === dayKey() && x.slot === meals[0].slot).length === 1) return [`delete ${meals[0].slot.toLowerCase()}`];
  }
  // "Had seconds, so double it"
  if (/\b(?:had|went (?:back )?for) seconds\b/.test(low) && (/\bdouble\b/.test(low) || !foodsIn(low).length)) return ['double it'];
  // "Undo that water, it was only one bottle"
  if ((m = low.match(/^(?:undo|remove|fix)\s+(?:that|the|my)\s+water[\s,.]+(?:it was|i had|i drank)\s+(.+)$/))) return [`it was ${m[1]}`];
  // "Water 500, water 300"; "weight 74.5, bench 3x8 at 70"
  if (/^water\s+\d[^,]*(?:,\s*water\s+\d[^,]*)+$/.test(low)) return low.split(/,\s*/);
  if ((m = low.match(new RegExp(`^((?:my )?(?:weight|bw)\\s+(?:is |was )?${NUM}(?:\\s*(?:kg|lbs?))?)\\s*(?:,|\\band\\b)\\s*([a-z].+)$`)))) return [m[1], m[2]];
  // "Lunch was yesterday, not today"
  if ((m = low.match(new RegExp(`^(?:the |my |that )?(${SLOT_WORD})\\s+(?:was|is|were)\\s+(?:actually\\s+|from\\s+|for\\s+)*(yesterday|last night|(?:on )?\\w+day)(?:[\\s,]+not\\s+(?:today|\\w+day))?$`)))) return [`move ${m[1]} to ${m[2].replace(/^on /, '').replace('last night', 'yesterday')}`];
  // "Change the time of dinner to 7:30 pm"
  if ((m = low.match(new RegExp(`^(?:change|set|move|update|fix)\\s+(?:the )?time\\s+(?:of|for|on)\\s+(?:my |the )?(${SLOT_WORD})\\s+(?:to|as)\\s+(.+)$`)))) return [`change ${m[1]} time to ${m[2]}`];
  // "That was more like 15 almonds"
  if ((m = low.match(/^(?:that|it)\s+(?:was|is)\s+(?:probably\s+|maybe\s+)?(?:more like|closer to|nearer|about|around|roughly)\s+(.+)$/))) return [`it was ${m[1]}`];
  // "I left a quarter of the pizza", "left 1 roti"
  if ((m = low.match(/^(?:actually\s+|but\s+|oh\s+)*(?:i\s+)?(?:left|didn't finish|wasted|threw away)\s+(?:about\s+|around\s+)?(a quarter|1\/4|half|a third|1\/3|most|some|a bit|\d+|an?|one|two)\s+(?:of\s+)?(?:the |my )?(.+)$/)) && !/\b(?:at|in|on|for|out|to|from|behind)\b/.test(m[2]) && called(m[2])) {
    const kept = { 'a quarter': '0.75', '1/4': '0.75', half: '0.5', 'a third': '0.67', '1/3': '0.67', most: '0.25', some: '0.8', 'a bit': '0.9' }[m[1]];
    return [kept ? `scale ${called(m[2])} by ${kept}` : `remove ${m[1]} ${m[2]}`];
  }
  // "Half the rice", of rice already logged. "Half a pizza" is a new one.
  const part = low.match(/^(?:(?:only|just|i|had|ate|make)\s+)*(half|double|twice)\s+(?:of\s+)?(?:the|my|that)\s+([a-z ]+)$/);
  const thing = part && called(part[2]);
  if (part && thing) return [`scale ${thing} by ${part[1]}`];
  // "Remove the protein bar, that was yesterday"
  if ((m = low.match(/^(?:remove|delete)\s+(?:the |my )?(.+?)\s*[,;.]?\s+(?:that|it|this)\s+was\s+(?:from\s+|on\s+)?(yesterday|last night|(?:last )?\w+day)$/))) return [`move ${m[1]} to ${m[2]}`];
  // "Lunch should be 200 g chicken and 150 g rice"
  if ((m = low.match(new RegExp(`^(?:my |the |today's )?(${SLOT_WORD})\\s+should\\s+(?:be|have been|say)\\s+(.+)$`))) && foodsIn(m[2]).length) return [`change ${m[1]} to ${m[2]}`];
  // "The coffee was without sugar"
  if ((m = low.match(/^(?:the |my )?([a-z ]+?)\s+(?:was|is|had)\s+(?:actually\s+)?((?:without|no)\s+(?:any\s+)?(?:sugar|milk)|sugar ?free|unsweetened|black)$/))) {
    const drink = [...has].find((n) => foodsIn(m![1]).some((f) => f.name === n)) ?? [...has].find((n) => n.toLowerCase().split(' ').includes(m![1].split(' ').at(-1)!));
    if (drink) return [`replace ${drink.toLowerCase()} with ${m[1]} ${/sugar ?free|unsweet|sugar/.test(m[2]) ? 'without sugar' : m[2]}`];
  }
  // "Actually I did 20 squats", "last squat single was 205 not 200"
  if ((m = low.match(/^actually\s+(?:i\s+)?(?:only\s+)?(?:did\s+)?(?:only\s+)?(\d+)\s+([a-z -]+)$/)) && inWorkout(s, parseLog(`${m[1]} ${m[2]}`).exercises[0]?.name ?? '')) return [`correction ${m[1]} reps`];
  if ((m = low.match(/^actually\s+(?:i\s+)?(?:only\s+)?(?:did|do|was)\s+(?:only\s+)?(.+)$/)) && inWorkout(s, m[1])) return [`actually ${m[1]}`];
  if ((m = low.match(/^(?:my |the )?(last|first|second|third)\s+(.+?)\s+(?:single|double|triple|set)\s+was\s+(?:actually\s+)?(\d.*)$/)) && matchExercise(m[2])) return [`${m[1]} set of ${m[2]} was ${m[3].replace(/^(\d+(?:\.\d+)?)(?=\s*(?:,|not|$))/, '$1 kg')}`];
  // "Remove dal and put sambar"
  if ((m = low.match(/^(?:remove|delete|take out)\s+(?:the |my )?(.+?)(?:\s*,\s*|\s+)(?:and\s+|then\s+)?(?:put|use|had|i had|have|write|log)\s+(?:the |some )?(.+?)(?:\s+instead)?$/)) && foodsIn(m[1]).length === 1 && foodsIn(m[2]).length) return [`replace ${m[1]} with ${m[2]}`];
  // "It wasn't toast it was a bagel", "not toast but a bagel"
  if ((m = low.match(/^(?:it|that|this)\s+(?:wasn't|was not|isn't|weren't)\s+(?:the |an? )?(.+?)(?:\s*[,.;]\s*|\s+)(?:but\s+)?(?:it|that)\s+(?:was|is)\s+(?:actually\s+)?(.+)$/)) && known(m[1])) return [`replace ${m[1]} with ${m[2]}`];
  // "The apple was actually a pear"
  if ((m = low.match(/^(?:the |my |that )?(.+?)\s+(?:was|were|is)\s+(?:actually|really)\s+(?:the )?(.+)$/)) && known(m[1]) && foodsIn(m[2]).length && !slotsIn(m[1]).length) return [`replace ${m[1]} with ${m[2]}`];
  // "Actually fries too", "actually yes fries"
  if ((m = low.match(/^(?:(?:actually|yes|yeah|also)\s+)+(?:i\s+(?:had|ate)\s+|had\s+)?(.+?)(?:\s+(too|also|as well))?$/)) && (m[2] || /^actually\s+(?:yes|yeah|also)\b/.test(low)) && foodsIn(m[1]).length && !matchExercise(m[1])) return [`add ${m[1]}`];
  // "I only had 2 rotis", "I actually ate 4 rotis", "only ate one", "dinner was 2 rotis", "the rice was a full plate actually"
  if ((m = low.match(new RegExp(`^(?:(?:i|we)\\s+)?(?:only|actually)\\s+${ATE}\\s+(.+)$`)) ?? low.match(new RegExp(`^(?:i|we)\\s+${ATE}\\s+(?:only|actually)\\s+(.+)$`)) ?? low.match(new RegExp(`^(?:i\\s+)?${ATE}\\s+(.+?)\\s+(?:only|actually)$`)))) {
    if (known(m[1]) || (new RegExp(`^${COUNT}$`).test(m[1]) && has.size)) return [`actually ${m[1]}`];
  }
  if ((m = low.match(new RegExp(`^(?:my |today's )?(${SLOT_WORD})\\s+was\\s+(?:only\\s+|just\\s+|actually\\s+)*(${COUNT}\\b.+)$`))) && !/\b(?:not|instead)\b/.test(low)) {
    const [slot] = slotsIn(m[1]);
    const items = s.meals.filter((x) => x.date === dayKey() && x.slot === slot).flatMap((x) => x.items.map((i) => i.name));
    if (foodsIn(m[2]).some((f) => items.includes(f.name))) return [`actually ${m[1]} was ${m[2]}`];
  }
  if ((m = low.match(/^(?:the |my )?(.+?)\s+(?:was|were)\s+(.+?)\s+actually$/)) && known(m[1])) return [`change ${m[1]} to ${m[2]}`];
  // "Weight yesterday was 72.1 and today 71.9"
  if ((m = low.match(new RegExp(`^(?:my )?weight\\s+(yesterday|today)\\s+(?:was\\s+)?(${NUM}(?:\\s*(?:kg|lbs?))?)\\s*(?:,|and)\\s*(yesterday|today)\\s+(?:it\\s+)?(?:was\\s+|is\\s+)?(${NUM}(?:\\s*(?:kg|lbs?))?)$`)))) return [`my weight was ${m[2]} ${m[1]}`, `my weight was ${m[4]} ${m[3]}`];
  // "What about yesterday, I had pizza for dinner"
  if ((m = low.match(/^(?:what about|and|for|about)\s+(yesterday|last night)\s*[,:-]?\s+(?:i\s+)(had|ate|did|ran|drank)\s+(.+)$/))) return [`${m[1]} i ${m[2]} ${m[3]}`];
  // "I logged idli twice, remove one"
  if ((m = low.match(/^(?:i\s+|you\s+)?(?:logged|added|have|saved|put)\s+(?:the\s+)?(.+?)\s+(?:twice|two times|2 times|2x|double)\b.*$/)) && known(m[1])) return [`remove the second ${m[1]}`];
  // "On bench the last set was 8 reps", "bench last set was only 8"
  const set = ask(low).match(/^(?:actually\s+)?(?:on |for |in )?(?:my |the )?(.+?)[\s,]+(?:the |my )?((?:last|final|first|second|third|fourth|fifth|\d(?:st|nd|rd|th))\s+set\s+(?:was|were|is|should be)\s+.+)$/);
  if (set && matchExercise(set[1])) text = set[2].replace(/^(\w+ set)/, `$1 of ${set[1]}`);
  return [text];
}
