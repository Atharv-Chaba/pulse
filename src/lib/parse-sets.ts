// Reading sets, reps, weights and times: "4x8 at 70", "60 for 8, 8, 6", "3x45 sec".
import { ActivitySaid, MAX_KM, finishActivity, readActivity, tidyActivity } from './activities';
import { fmtNum } from './dates';
import { ALL_EXERCISES, Exercise, exerciseByName, findExercises, unitOf } from './exercises';
import { FOODS, findFoods } from './foods';
import { N, PREPARED, Piece, QUALIFIER, SILENT, joinCounts, normalize, quote, re, said, wordSet } from './parse-text';
import { ParsedExercise, ParsedSet, Unit } from './parse';

// ---- Exercises -------------------------------------------------------------------

/** What one phrase says about sets, before deciding what each number means. */
export type SetsSaid = {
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

export const LIST = `${N}(?:/${N})*`;
export const nums = (s: string) => s.split('/').map(Number);
export const toKg = (n: number, unit?: string) => (unit && /^(?:lb|pound)/.test(unit) ? Math.round(n * 0.4536 * 2) / 2 : n);
/** "1 min 30 sec", "1:30" and "90s" become "90~s"; whole minutes become "120~m". */
export function markTimes(s: string, clock: boolean) {
  return s
    .replace(re(`(${N})\\s*(?:h|hrs?|hours?)\\b(?:\\s*(\\d+)\\s*(?:m|mins?|minutes?)\\b)?`, 'g'), (_, h, m) => `${Math.round(Number(h) * 3600 + Number(m ?? 0) * 60)}~m`)
    .replace(re(`(${N})\\s*(?:m|mins?|minutes?)\\s*(\\d+)\\s*(?:s|secs?|seconds?)\\b`, 'g'), (_, m, x) => `${Math.round(Number(m) * 60 + Number(x))}~s`)
    .replace(/(\d{1,2}):([0-5]\d)(?!\d)(?:\s*(?:mins?|minutes?)\b)?/g, (all, m, x) => (clock ? `${Number(m) * 60 + Number(x)}~s` : all))
    .replace(re(`(${N})\\s*(?:mins?|minutes?)\\b`, 'g'), (_, m) => `${Math.round(Number(m) * 60)}~${Number(m) % 1 ? 's' : 'm'}`)
    // "400m" is a distance.
    .replace(re(`(${N})\\s*m\\b`, 'g'), (all, m) => (Number(m) < 100 ? `${Math.round(Number(m) * 60)}~${Number(m) % 1 ? 's' : 'm'}` : all))
    .replace(re(`(${N})\\s*(?:s|secs?|seconds?)\\b`, 'g'), '$1~s');
}
export const plainTimes = (s: string) => s.replace(/(\d+)~([sm])/g, (_, n, u) => (u === 'm' ? `${Number(n) / 60} min` : `${n} sec`));

export function readSets(text: string, clock: boolean): SetsSaid {
  let s = ` ${markTimes(text, clock)} `;
  const out: SetsSaid = { bare: [], extra: [], left: '' };
  const take = (pattern: string) => {
    const m = s.match(re(pattern));
    if (m) s = s.replace(m[0], ' | ');
    return m;
  };
  const T = `(${N})~([sm])`;
  for (const p of [`(?:with\\s+)?${T}\\s*(?:of\\s+)?rests?\\b(?:\\s+(?:between|in between)(?:\\s+sets)?)?`, `(?:with\\s+)?\\brest(?:ing|ed)?\\s*(?:of|for|was|:)?\\s*${T}(?:\\s+between(?:\\s+sets)?)?`, `@?\\s*\\brpe\\s*${N}`, `@?\\s*${N}\\s*(?:rpe|rir)\\b`, `\\brir\\s*${N}`, `\\btempo\\s*[\\d-]+`, `(?:\\b(?:last|final)\\s+set\\s+)?(?:\\b(?:to|till|until)\\s+)?\\bfailure\\b`, `\\bamrap\\b`, `(?:\\b(?:for|in)\\s+)?${N}\\s*(?:k|kms?|kilomet(?:er|re)s?|miles?|mi|met(?:er|re)s?|m|steps?)\\b`]) {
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
export type SetsRead = { count?: number; reps?: number[]; kgs?: number[]; /** Of an activity. */ km?: number; unit: Unit; notes: string[]; /** Only about this set: "the last single was 205". */ one?: 'first' | 'last' };

export function settle(g: SetsSaid, ex: Exercise | undefined, unitWas?: Unit): SetsRead {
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
    } else if (bare.length === 1 || !weighted || ((kgs || flat.length > 2) && Math.max(...flat) <= 50)) vals = flat;
    else unused.push(...bare);
    bare.length = 0;
  }
  if (vals && vals.length > 1 && weighted && !kgs && !sets && !g.pair && !g.timed && vals[0] > 20 && vals[0] >= 2 * Math.max(...vals.slice(1))) {
    // "bench 70, 8 reps"
    kgs = [vals[0]];
    vals = vals.slice(1);
  }
  // "3x5 80 85 90" gives each set its own weight.
  if (!kgs && unit === 'reps' && bare.length > 1 && bare.flat().length === (sets ?? vals?.length)) {
    kgs = bare.flat();
    bare.length = 0;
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
  if (ex ? ex.kind === 'activity' || ex.kind === 'flow' : unitWas === 'min') {
    const a = readActivity(s, ex);
    const min = a.secs ? a.secs / 60 : !a.km && a.bare.length === 1 ? a.bare[0] : undefined;
    return { count: a.sets, reps: min ? [Number(min.toFixed(2))] : undefined, km: a.km, unit: 'min', notes: a.notes };
  }
  const one = s.match(/\b(last|final|first)\s+(?:set|single|double|triple)\b/)?.[1];
  if (one) return { ...settle(readSets(joinCounts(s.replace(/\b(?:last|final|first)\s+(?:set|single|double|triple)\b/, ' ')).replace(/,/g, ' '), true), ex, unitWas), one: one === 'first' ? 'first' : 'last' };
  return settle(readSets(joinCounts(s).replace(/,/g, ' '), true), ex, unitWas);
}

export const MAX_SETS = 20;
export const MAX_KG = 500;

/** Why sets can't be right, or null. */
export function oddSets(sets: ParsedSet[], unit: Unit, maxReps = 500): string | null {
  if (sets.length > MAX_SETS) return `${sets.length} sets`;
  const kg = Math.max(...sets.map((x) => x.kg));
  if (kg > MAX_KG) return `${fmtNum(kg)} kg`;
  const reps = Math.max(...sets.map((x) => x.reps));
  if (reps > (unit === 'reps' ? maxReps : unit === 'sec' ? 3600 : 600)) return `${fmtNum(reps)} ${unit}`;
  const km = Math.max(...sets.map((x) => x.km ?? 0));
  if (km > MAX_KM) return `${fmtNum(km)} km`;
  return null;
}

/** An exercise being read: later phrases without a name ("70 kg", "65x6") still belong to it. */
export type Draft = {
  ex?: Exercise;
  name: string;
  groups: SetsSaid[];
  piece: Piece;
  /** For an activity, in place of `groups`. */
  acts?: ActivitySaid[];
  /** A session told without its exercises. */
  ask?: boolean;
  /** The name as it was typed. */
  typed?: string;
  /** A distance told without saying it was a run. */
  guess?: boolean;
  /** "Last set 6 reps": changes to one set. */
  edits?: { set: 'first' | 'last'; said: SetsSaid }[];
};

export const hasReps = (g: SetsSaid) => !!(g.vals || g.pair);

export function follow(d: Draft, g: SetsSaid) {
  const prev = d.groups.at(-1)!;
  const clash = (g.kgs && prev.kgs) || (g.sets && prev.sets) || (hasReps(g) && hasReps(prev));
  if (clash) {
    d.groups.push(g);
    return;
  }
  d.groups[d.groups.length - 1] = { ...prev, ...g, bare: [...prev.bare, ...g.bare], extra: [...prev.extra, ...g.extra], left: `${prev.left} ${g.left}`.trim() };
}

export function finish(d: Draft, notes: string[]): ParsedExercise | null {
  // "8x12, 10x10, 12x8" on dumbbells: once one is a weight, the rest of the list are too.
  const listed = (g: SetsSaid) => !!g.pair && !g.kgs && !g.sets && !g.bare.length;
  if (d.ex?.kind === 'load' && d.groups.some((g) => listed(g) && g.pair![0] > 10)) {
    d.groups = d.groups.map((g) => (listed(g) && g.pair![0] >= 6 ? { ...g, kgs: [g.pair![0]], vals: g.pair![1], pair: undefined } : g));
  }
  if (d.acts) {
    const done = finishActivity(d.name, d.ex, d.acts, notes, d.typed);
    return done && { name: d.name, unit: 'min', sets: done };
  }
  const sets: ParsedSet[] = [];
  let unit: Unit = 'reps';
  let noKg = false;
  for (const g of d.groups) {
    const r = settle(g, d.ex);
    notes.push(...r.notes);
    const left = namedIn(g.left) || /\d/.test(g.left) ? g.left : '';
    const ignored = [...g.extra, ...(left ? [left] : [])];
    if (ignored.length) notes.push(`For ${d.name} I didn’t use ${ignored.map(quote).join(' or ')}.`);
    if (!r.reps?.length || r.reps.some((x) => !x) || r.count === 0) {
      if (sets.length) notes.push('One of the sets had no reps, so I left it out.');
      continue;
    }
    if (d.ex?.kind === 'hold' && !g.timed && Math.max(...r.reps) < 10) {
      notes.push(`Is that seconds or minutes? Try “${d.name.toLowerCase()} ${r.reps[0]} min”.`);
      return null;
    }
    // "20 min" after sets of push-ups isn't another set of them.
    if (sets.length && r.unit !== unit) {
      notes.push(`I didn’t use ${quote(r.reps.map((x) => `${x} ${r.unit}`).join(', '))} for ${d.name}, because I don’t know what it was for.`);
      continue;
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
    const eg = d.ex?.kind === 'hold' || d.name === 'Farmer’s Walk' ? '3x45 sec' : d.ex?.kind === 'flow' ? '20 min' : `3x8${kg ? ` at ${kg}` : ''}`;
    notes.push(`I need the ${d.ex?.kind === 'hold' || d.ex?.kind === 'flow' ? 'time' : 'sets and reps'} for ${d.name}. Try “${d.name.toLowerCase()} ${eg}”.`);
    return null;
  }
  for (const { set, said: g } of d.edits ?? []) {
    const r = settle(g, d.ex);
    const at = set === 'last' ? sets.length - 1 : 0;
    if (r.reps?.length === 1 && r.unit === unit) sets[at] = { ...sets[at], reps: r.reps[0] };
    if (r.kgs?.length === 1) sets[at] = { ...sets[at], kg: r.kgs[0] };
    const ignored = [...g.extra, ...(g.left ? [g.left] : [])];
    if (ignored.length) notes.push(`For the ${set} set of ${d.name} I didn’t use ${ignored.map(quote).join(' or ')}.`);
  }
  const odd = oddSets(sets, unit, d.ex?.kind === 'count' ? 10000 : undefined);
  if (odd) {
    notes.push(`${odd} for ${d.name} looks wrong, so I left it out. Check the number and send it again.`);
    return null;
  }
  if (noKg && d.ex?.kind === 'load') notes.push(`You didn’t give a weight for ${d.name}. Say “actually 40 kg” to set one.`);
  return { name: d.name, unit, sets };
}

// ---- How people write training ---------------------------------------------------------

const PLATES_OK = /\b(?:bench|squat|deadlift|press|row|thrust)\b/i;
const usesBar = (ex: Exercise) => ex.equipment.includes('barbell') || /^(?:Barbell|Sumo Deadlift|Box Squat|Rack Pull|Pendlay|Close-grip Bench|Decline Bench|Good Morning|Power Clean|Push Press)/.test(ex.name);

const SINGLES: Record<string, number> = { single: 1, double: 2, triple: 3 };

/** Settles gym shorthand in a phrase about one exercise: ranges, plates, weight per side, added weight. */
export function tidySets(text: string, ex: Exercise | undefined, notes: string[]) {
  const name = ex?.name ?? 'that';
  const metres = /Walk|Crawl/.test(name) ? text.replace(/(\d)\s*m\b/g, '$1 metres') : text;
  let s = (/lunge/i.test(name) ? metres.replace(/(\d+)\s*steps(?:\s*x\s*(\d+))?/g, (_, n, sets) => `${sets ? `${sets}x` : ''}${n}${sets ? '' : ' reps'}`) : metres)
    .replace(/^\s*day\b/, ' ')
    // "100/110/120 x 5" is five reps at each weight.
    .replace(re(`(${N}(?:/${N})+)\\s*(kgs?|lbs?)?\\s*x\\s*(\\d+)(?![\\d/])`, 'g'), (all, list: string, unit, reps) => (nums(list)[0] > 10 ? list.split('/').map((w) => `${w}${unit ?? 'kg'} x ${reps}`).join(' ') : all))
    .replace(/(\d+\s*(?:reps?|times))\s+each\b(?!\s+(?:side|leg|arm|hand|foot))/g, '$1')
    .replace(/\b([1-4]?\d|50)\s+(?:reps?\s+)?(\d+)\s*times\b(?!\s*(?:of\s+)?\d)/g, '$2x$1')
    .replace(/\b(?:no|without(?: any)?) weights?\b/g, ' ')
    .replace(/(\d+)\s*times\s*(?:of\s+)?(?=\d)/g, '$1x')
    .replace(/\bfor\s+(?:a|1)?\s*(?:heavy\s+)?(single|double|triple)\b/g, (_, w: string) => `for ${SINGLES[w]} reps`)
    .replace(re(`(?:\\b(\\d+|an?)\\s+)?(?:heavy\\s+)?\\b(single|double|triple)s?\\s*(?:at|@|with|of)?\\s*(${N})\\s*(kgs?|lbs?)?`, 'g'), (_, n, w: string, kg, unit) => `${Number(n) || 1}x${SINGLES[w]} at ${kg} ${unit ?? 'kg'} `)
    .replace(/(\d+)\s*x\s*(?=amrap|(?:to\s+)?failure|max\b)/g, '$1 sets ')
    .replace(re(`\\b(?:bw|body\\s?weight)\\s*(?:\\+|plus)\\s*(${N})\\s*(?:kgs?|kilos?)?`, 'g'), ' +$1 kg ')
    .replace(re(`\\badded\\s+(${N})\\s*(?=kgs?|lbs?)`, 'g'), '+$1 ')
    .replace(/\b(?:new\s+)?(?:pr|pb)\b/g, ' ')
    .replace(/(kgs?|kilos?|lbs?|pounds?)\s+(?:dumbbells?|dbs?|barbell|bar|kettlebells?|kbs?|plates?(?!\s+\w+\s+side))\b/g, '$1')
    .replace(/\b(?:second|third|fourth|2nd|3rd|4th|next)\s+set\b/g, ' ')
    .replace(/\b(?:weighted|drop\s?-?sets?|then|only|straight|working|top|back(?:ed)?[\s-]?offs?|down sets?)\b(?=\s|$)/g, ' ')
    .replace(re(`(\\d+)\\s*(?:-|to)\\s*(\\d+)\\s*(?=reps?\\b|$|\\s(?:at|@|with)\\b|\\s${N}\\s*(?:kg|lb))`, 'g'), (all, a, b, at: number, whole: string) => {
      if (Number(b) <= Number(a) || !/(?:x|sets?|of|for|^)\s*$/.test(whole.slice(0, at))) return all;
      notes.push(`For ${name} I counted ${quote(`${a}-${b} reps`)} as ${a}. Say the exact reps to change it.`);
      return `${a} `;
    });
  // "50 burpees in 10 min" is fifty reps, and "30 sec each side" is one side's time.
  if (ex && ex.kind !== 'hold') {
    s = s.replace(re(`(\\d.*?)\\b(?:in|within)\\s+${N}\\s*(?:mins?|minutes?|secs?|seconds?)\\b`), (all, reps) => {
      notes.push(`For ${name} I didn’t use ${quote(all.slice(reps.length))}.`);
      return reps;
    });
  }
  s = s.replace(/(\d\s*(?:s|secs?|seconds?|mins?|minutes?))\s+(?:(?:on\s+)?(?:per|each|every|a|either)\s+(?:side|leg|arm))\b/g, (_, time) => {
    notes.push(`I logged the time of ${name} for one side.`);
    return time;
  });
  s = s.replace(/\b(?:with\s+|and\s+|after\s+)?(\d+)\s*(?:light\s+)?warm\s?-?up\s+sets?\b(?!\s*(?:of\s*)?\d)/g, (all) => {
    notes.push(`For ${name} I didn’t use ${quote(all)}, because you didn’t give their weight and reps.`);
    return ' ';
  });
  if (/\bwarm(?:ed|ing)?\s?-?up\b/.test(s)) {
    s = s.replace(/\b(?:as\s+(?:a\s+)?)?warm(?:ed|ing)?\s?-?up(?:\s+(?:sets?|with))?\b/g, ' ');
    if (/\d/.test(s)) notes.push(`I logged the warm-up sets of ${name} along with the rest.`);
  }
  // Without an exercise, a plate is something to eat from.
  if (ex) s = s.replace(re(`(?:\\b(?:with|at)\\s+)?\\b(${N}|a|an)\\s*plates?\\b(?:\\s*(?:on\\s+)?(?:per|each|a|an|either)\\s+side)?`, 'g'), (all, n) => {
    const each = Number(n) || 1;
    if (/side/.test(all) && ex && usesBar(ex) && PLATES_OK.test(ex.name)) {
      const kg = 20 + 40 * each;
      notes.push(`I counted ${quote(all.trim())} as ${fmtNum(kg)} kg: 20 kg plates and a 20 kg bar.`);
      return ` ${kg} kg `;
    }
    notes.push(`I can’t tell the weight from ${quote(all.trim())}. Say it in kg.`);
    return ' ';
  });
  s = s.replace(re(`(${N})\\s*(kgs?|kilos?|lbs?|pounds?)\\s*(?:(?:on\\s+)?(?:per|each|a|an|either)\\s+side|(?:plates?\\s+)?a side)\\b`, 'g'), (all, n, unit) => {
    const side = toKg(Number(n), unit);
    if (ex && usesBar(ex)) {
      notes.push(`I counted ${quote(all)} as ${fmtNum(side * 2 + 20)} kg, with a 20 kg bar.`);
      return `${side * 2 + 20} kg`;
    }
    if (ex?.kind === 'load' && !/Dumbbell|DB|Curl|Raise|Lunge|One-arm/.test(ex.name)) {
      notes.push(`I counted ${quote(all)} as ${fmtNum(side * 2)} kg for both sides.`);
      return `${side * 2} kg`;
    }
    return `${n} ${unit}`;
  });
  // The weight of one dumbbell is the usual way to say it.
  s = s.replace(re(`(${N})\\s*(kgs?|kilos?|lbs?|pounds?)?\\s*(?:dumbbells?\\s+|dbs?\\s+)?(?:(?:in|per|each|a|every)\\s+(?:each\\s+)?(?:hand|arm|dumbbell|db)s?)\\b`, 'g'), (all, n, unit, at: number, whole: string) => {
    if (!unit && (/(?:x|of|for|\/)\s*$/.test(whole.slice(0, at)) || !/\d/.test(whole.replace(all, '')))) {
      notes.push(`I logged ${n} reps of ${name} as the count for one side.`);
      return n;
    }
    notes.push(`I logged ${name} by the weight in one hand, ${n} ${unit && /^(?:lb|p)/.test(unit) ? 'lb' : 'kg'}.`);
    return `${n} ${unit ?? 'kg'}`;
  });
  s = s.replace(/(\d+)\s*(?:reps?\s*)?(?:(?:on\s+)?(?:per|each|every|a|either)\s+(?:side|leg|foot)|each\b)/g, (_, n) => {
    notes.push(`I logged ${n} reps of ${name} as the count for one side.`);
    return `${n} `;
  });
  if (ex?.name === 'Assisted Pull-up') {
    s = s.replace(re(`(?:\\b(?:with|at)\\s+|@\\s*)?${N}\\s*(?:kgs?|lbs?)\\b(?:\\s+(?:assist(?:ance|ed)?|help))?`, 'g'), (all) => {
      notes.push(`I didn’t store ${quote(all)}, because it’s help, not weight lifted.`);
      return ' ';
    });
  }
  return s;
}

const WITH_DUMBBELLS: Record<string, string> = { 'Overhead Press': 'Dumbbell Shoulder Press', 'Barbell Bench Press': 'Dumbbell Bench Press', 'Incline Bench Press': 'Incline DB Press', 'Back Squat': 'Dumbbell Squat', Deadlift: 'Dumbbell Deadlift', 'Romanian Deadlift': 'Dumbbell Romanian Deadlift', 'Reverse Lunge': 'Dumbbell Lunge', 'Barbell Row': 'One-arm Dumbbell Row' };
/** "Shoulder press with 12 kg dumbbells" is the dumbbell version of the lift. */
export function withDumbbells(ex: Exercise, text: string): { ex: Exercise; text: string } | null {
  const to = exerciseByName(WITH_DUMBBELLS[ex.name] ?? '');
  const said = /\b(?:with\s+(?:the\s+)?)?(?:dumbbells?|dbs?)\b/;
  return to && said.test(text) ? { ex: to, text: text.replace(said, ' ') } : null;
}

/** "22.5s 3x10" is a pair of 22.5 kg dumbbells; "3x40s" is still seconds. */
export function pairOfDumbbells(ex: Exercise | undefined, text: string, notes: string[]) {
  if (!ex || (ex.kind !== 'load' && !(ex.kind === 'bodyweight' && /^(?:lunge|squat)$/.test(ex.pattern))) || !/\d\s*x\s*\d|\b(?:reps?|sets?)\b|\d(?:\s+|\/)\d/.test(text)) return text;
  return text.replace(re(`(^|[^\\d.x]\\s*)(${N})s\\b(?!\\s*(?:of\\s+)?(?:rest|hold|pause|break|each|per|x))`, 'g'), (all, pre: string, n, at: number, whole: string) => {
    if (/(?:\bx|\bof|\brest(?:ed|ing)?(?:\s+(?:for|was))?|\bhold)\s*$/.test(whole.slice(0, at + pre.length))) return all;
    notes.push(`I read ${quote(`${n}s`)} as ${n} kg dumbbells.`);
    return `${pre}${n} kg dumbbells `;
  });
}

/** One phrase can list several: "60x10 70x8 80x5", "3x8 60kg 3x5 80kg". */
export function readGroups(text: string, clock: boolean): SetsSaid[] {
  const weight = `(?:\\s*(?:at|@)?\\s*${N}\\s*(?:kgs?|lbs?)?)?`;
  const cut = text.replace(re(`(${N}\\s*(?:kgs?|lbs?)?\\s*x\\s*\\d+(?:\\s*reps?\\b)?${weight})\\s+(?=${N}\\s*(?:kgs?|lbs?)?\\s*x\\s*\\d)`, 'g'), '$1 ; ');
  return cut.split(' ; ').map((x) => readSets(x, clock));
}

const CHATTER = wordSet(
  'but maybe perhaps probably roughly more like worked work working warm warmed up ramped ramp ramping built build building down to back off offs backoff backoffs backed top heavy light lighter heavier easy hard tough smooth solid strong weak tired good great bad okay felt feel feels feeling form pump burn burnout finisher finish finished finishing ended end ending start started starting opener main lift lifts exercise exercises movement accessory accessories volume giant cluster drop drops dropped pyramid ascending descending reverse straight final last first second third fourth next another more extra few couple both sides side left right total got managed hit went same weight weights again today max pr pb new personal best single singles double doubles triple triples amrap failure sets set reps rep rounds round circuit circuits superset supersets then later followed only just about around kg kgs lb lbs bar barbell dumbbell dumbbells db dbs plates plate bodyweight bw kettlebell kettlebells kb was is it did do in on for at with of and the a my i day session routine stuff thing things slow slower fast faster moved moving nice nicely well really super very so got getting there here this that these those each per tried used using packed busy amazing awesome fantastic decent alright ok so sbd chest shoulders shoulder arms arm legs leg biceps triceps bicep tricep tris bis abs core glutes quads hamstrings upper lower full body push pull work home gym morning evening hello hi hey coach'
);
/** What a phrase names once the talk around the sets is taken away; '' when it names nothing. */
/** Squats counted before their name, without a weight ("100 squats"), are bodyweight squats. */
export const plainSquats = (ex: Exercise, before: string, after: string) => ex.name === 'Back Squat' && (/\b(?:no|without(?: any)?) weights?\b/.test(`${before} ${after}`) || /(?:^|[^\d.x])\d+\s*$/.test(before) && !/\d/.test(after) && !/\d\s*(?:kg|lb)|\bat\b|@/.test(before));

export const namedIn = (left: string) => left.split(/\s+/).filter((w) => /[a-z]/.test(w) && !CHATTER.has(w)).join(' ');

/** Words that leave open which exercise it was. */
export const VAGUE = /^(?:(?:the|a|some|cable|smith)\s+)?(?:machines?|press(?:es)?|raises?|extensions?|pulls?|push(?:es)?|cables?|isolation|free weights?|squat rack|rack)$/;
export const SHORT_FOR: Record<string, string> = { incline: 'Incline Bench Press', decline: 'Decline Bench Press', flat: 'Barbell Bench Press', hammers: 'Hammer Curl', bridge: 'Glute Bridge' };

/** Somebody else's training. */
export const NOT_ME = /\b(?:(?:my|his|her|our|the)\s+)?(?:friend|wife|husband|brother|sister|son|daughter|dad|mom|mum|father|mother|kids?|partner|trainer|buddy|girlfriend|boyfriend|colleague)s?\s+(?:also\s+)?(?:ran|did|walked|lifted|benched|squatted|cycled|played|swam|trained|jogged)\b/;

/** The library's exercise for a misspelled name ("bnchpress"), if one is close enough. */
export function nearExercise(name: string): Exercise | undefined {
  const plain = name.replace(/[\s'-]/g, '');
  const max = Math.min(3, Math.floor(plain.length / 4));
  let best: { ex?: Exercise; off: number } = { off: max + 1 };
  if (plain.length < 5) return undefined;
  for (const ex of ALL_EXERCISES)
    for (const a of [ex.name.toLowerCase(), ...ex.aliases]) {
      const b = a.replace(/[^a-z]/g, '');
      if (b[0] !== plain[0] || b.length < 5) continue;
      const off = distance(plain, b, max);
      if (off < best.off) best = { ex, off };
    }
  return best.ex;
}

/** Skipping or sun salutations told as a number of times, not minutes, are logged under a name of their own. */
export function countedAs(ex: Exercise, text: string): { ex: Exercise; text: string } | null {
  const twin = ex.counted ? exerciseByName(ex.counted) : undefined;
  if (!twin || re(`\\d\\s*(?:h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\\b|\\d:\\d`).test(text) || !/\d/.test(text)) return null;
  const n = Number(text.match(/\d+/)![0]);
  if (!/\d\s*(?:x|times|rounds?|reps?|sets?|skips?|jumps?)/.test(text) && ex.name === 'Skipping' && n < 100) return null;
  return { ex: twin, text: text.replace(/(\d+)\s*(?:rounds?|times|skips?|jumps?|sets?)\b(?!\s*(?:of\s*)?\d)/g, '$1 reps') };
}

const PARTS = '(?:upper\\s?body|lower\\s?body|full\\s?body|chest|back|legs?|arms?|shoulders?|biceps?|triceps?|abs|core|glutes?|calves|hamstrings?|quads|push|pull)';
const PART_LIST = `${PARTS}(?:\\s*(?:,|&|/|and|\\+)\\s*${PARTS})*`;
const SESSION = re(
  `\\b(?:(?:did|done|do|trained?|training|hit|worked(?:\\s+on)?|finished|completed|crushed|smashed|killed|had)\\s+(?:my\\s+|some\\s+|a\\s+)?(${PART_LIST})(?:\\s+(?:day|workout|session|training))?` +
    `|(?:(?:did|had|finished|completed|hit)\\s+)?(?:my\\s+|a\\s+)?(${PART_LIST})\\s+(?:day|workout|session|training)(?:\\s+(?:done|finished|complete))?` +
    `|(?:(?:went\\s+to|go\\s+to|goto|going\\s+to|hit|been\\s+(?:to|at)|was\\s+(?:at|in)|did|had|finished|at|in|from|to)\\s+)?(?:the\\s+|a\\s+|my\\s+)?\\bgym(?:med|ming)?(?:\\s+(?:session|workout|time|done|today))?` +
    `|(?:(?:did|had|finished|completed|done\\s+with)\\s+)?(?:(?:my|a|an|the|some)\\s+)?(?:(?:good|great|quick|hard|short|long|intense|heavy|light|solid)\\s+)*(?:work(?:ed|ing)?\\s?-?outs?|exercised|exercising|lifted(?:\\s+weights)?|(?:strength|weight|resistance)\\s+training|weightlifting|trained|training)(?:\\s+(?:session|done|today))?|(?:did\\s+|had\\s+)?(?:(?:some|my|light|home|morning|evening|a bit of|little)\\s+)+exercises?(?:\\s+at\\s+home)?)`,
  'g'
);
/** What may follow a session's name; any other word makes it something else ("workout plan"). */
const SESSION_END = /^\s*(?:$|[,.;:!&|+\d-]|(?:and|then|with|today|yesterday|this|last|for|at|in|on|was|is|done|it|but|because|early|by|again|tomorrow|tonight|every|once|twice|session|hard|well|after|before)\b)/;
const TOKEN = /zz(q+)zz/;
const TOKENS = /zz(q+)zz/g;
/** "Chest day" and "went to the gym", kept whole under a stand-in word while the message is taken apart. */
export type Sessions = { text: string; said: { typed: string; name: string }[] };
export const sessionIn = (text: string, s: Sessions) => s.said[(text.match(TOKEN)?.[1].length ?? 0) - 1];
export const withoutSession = (text: string) => text.replace(TOKENS, ' ');
export const restoreSession = (text: string, s: Sessions) => text.replace(TOKENS, (_, q: string) => s.said[q.length - 1]?.typed ?? '');

const TITLE: Record<string, string> = { leg: 'Leg', legs: 'Leg', arm: 'Arm', arms: 'Arm', shoulder: 'Shoulder', shoulders: 'Shoulder', bicep: 'Biceps', tricep: 'Triceps', glute: 'Glutes', hamstring: 'Hamstrings', upperbody: 'Upper Body', lowerbody: 'Lower Body', fullbody: 'Full Body' };
function sessionName(parts: string | undefined) {
  if (!parts) return 'Workout';
  const names = parts.split(/\s*(?:,|&|\/|\band\b|\+)\s*/).filter(Boolean).map((p) => TITLE[p.replace(/\s/g, '')] ?? p[0].toUpperCase() + p.slice(1));
  return `${[...new Set(names)].join(' & ')} Workout`;
}

function markSessions(text: string): Sessions {
  const out: Sessions = { text: '', said: [] };
  const hits = findExercises(text);
  out.text = text.replace(SESSION, (all, a, b, ...rest) => {
    const at = rest.find((x) => typeof x === 'number') as number;
    const end = at + all.length;
    const before = text.slice(0, at);
    // "Before the gym" says when, and "back squat" isn't a back day.
    if (hits.some((h) => at < h.end && end > h.start) || /\b(?:after|before|pre|post|during|next|since|start|plan)[\s-]*(?:my |the |a )?$/.test(before)) return all;
    if (!SESSION_END.test(text.slice(end)) && !hits.some((h) => !text.slice(end, h.start).trim() && h.start >= end)) return all;
    out.said.push({ typed: all.trim(), name: sessionName(a ?? b) });
    return ` zz${'q'.repeat(out.said.length)}zz `;
  });
  return out;
}

const EXAMPLE: [RegExp, string][] = [[/Chest|Push/, 'bench 3x8 at 60'], [/Back|Pull/, 'lat pulldown 3x10 at 50'], [/Leg|Lower|Quads|Glutes|Hamstrings|Calves/, 'squat 3x8 at 80'], [/Shoulder/, 'overhead press 3x8 at 40'], [/Arm|Biceps|Triceps/, 'curls 3x12 at 12'], [/Core|Abs/, 'crunches 3x20']];

/** A session told without its exercises: timed when a time is given, otherwise one question. */
export function finishSession(name: string, g: ActivitySaid, notes: string[]): ParsedExercise | null {
  if (g.secs) return finish({ name, groups: [], acts: [g], piece: { text: '' } }, notes);
  const eg = EXAMPLE.find(([r]) => r.test(name))?.[1] ?? 'squat 3x8 at 80';
  notes.push(`What did you do${name === 'Workout' ? '' : ` in your ${name.toLowerCase()}`}? Try “${eg}”, or give the time, such as “${name.toLowerCase()} 45 min”.`);
  return null;
}

// ---- Things that aren't a session ----------------------------------------------------------

const FUTURE = /\b(?:(?:i'm |im |am |are |is )?(?:going to|going for|gonna|planning(?: to| on)?|plan to|about to|hoping to)|(?:i |we )?(?:will|want to|wanna|need to|have to|might|may|should)|i'll|we'll|let's|lets|(?:(?:(?:my|the) )?[a-z]+ )?(?:told|advised|asked|wants?|reminded) (?:me|us) to)\b(?!\s+(?:log|add|record|save|track|tell|say|note)\b)/;
const LATER = /\b(?:tomorrow|next week|later(?=\s*(?:$|[.,!]|today|tonight|this))|will)\b/;
/** Said to be coming up. "As planned" and "did my planned 5k" are done. */
const PLANNED = /\b(?:(?!as\s)\w+\s+)?(?:planned|scheduled|supposed to|meant to|on the (?:plan|schedule)|coming up|upcoming)\b/;
const DONE = /\b(?:did|done|ran|walked|went|finished|completed|cycled|swam|played|lifted|got through|as planned)\b/;
const HABIT = /\b(?:usually|normally|always|every (?:day|week|morning|evening|other day|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|daily|used to|(?:\d+|once|twice)(?: (?:times|days))? (?:a|per|every) week)\b/;
const PAIN = /\b(?:hurt(?:s|ing)?|pain(?:s|ful)?|ach(?:e|es|ing)|injur(?:y|ed|ies)|sprain(?:ed)?|strained|twinge|tweaked|dislocated)\b/;
const BODY = /\b(?:knees?|back|shoulders?|elbows?|wrists?|ankles?|hips?|neck|hamstrings?|calf|calves|chest|legs?|arms?|groin|achilles|foot|feet|shins?)\b/;
export const hurts = (text: string) => PAIN.test(text);
const REST = /\b(?:(?:took|take|taking|having|had)\s+(?:a\s+)?)?(?:(?:active\s+)?(?:rest|recovery|off)\s+day|day\s+off|day of rest|rested today|no (?:workout|training|gym|exercise)(?:\s+today)?)\b/;

/** A sentence with anything that isn't finished training taken out, saying why in `notes`. */
export function doneOnly(sentence: string, notes: string[]): string {
  let s = sentence;
  const text = () => markSessions(normalize(s));
  const about = (t: Sessions) => Math.min(...[findExercises(t.text)[0]?.start, t.text.search(TOKEN)].filter((x): x is number => x !== undefined && x >= 0));
  // A greeting at the start isn't the barbell exercise.
  s = s.replace(/^\s*(?:(?:hi|hey|hello|good (?:morning|afternoon|evening|night))\b(?!\s*(?:\d|with|at\b|@))[\s,!.]*)+(?:coach\b[\s,!.]*)?/i, '');
  if (PLANNED.test(normalize(s))) {
    const parts = normalize(s).split(/(\s*(?:,|;|\bbut\b|\bthen\b)\s*)/);
    const out: string[] = [];
    const left: string[] = [];
    for (const [i, x] of parts.entries()) {
      if (i % 2) continue;
      if (PLANNED.test(x) && !DONE.test(x)) {
        // "Long run today, 28k planned": the run is the planned one.
        const [before] = out.slice(-1);
        if (before && !/\d/.test(before) && !DONE.test(before)) left.push(out.pop()!);
        left.push(x);
      } else out.push(x);
    }
    const what = left.join(', ');
    if (left.length && (findExercises(what).length || markSessions(what).said.length || /\d\s*(?:k|kms?|miles?)\b/.test(what))) {
      notes.push(`I didn’t log ${quote(what)}, because it’s planned, not done. Tell me once it’s done.`);
      s = out.join(', ');
      if (!s.trim()) return '';
    }
  }
  let t = text();
  const training = Number.isFinite(about(t));
  if (PAIN.test(t.text) && (training || BODY.test(t.text)) && !/\d/.test(t.text)) {
    notes.push(
      /\bchest\b/.test(t.text)
        ? 'I didn’t log anything. Chest pain needs care: stop exercising, and get medical help now if it’s strong, spreads or comes with breathlessness.'
        : 'I didn’t log anything. Stop the movement that hurts and try a lighter or easier version. If it’s sharp, swollen or lasts more than a few days, see a doctor or physiotherapist.'
    );
    return '';
  }
  const rest = normalize(s).match(REST);
  if (rest) {
    const other = normalize(s).replace(REST, ' ');
    if (!findExercises(other).length && !findFoods(other).length) {
      notes.push('Rest days don’t need logging. Recovery is part of the plan.');
      return '';
    }
    s = other;
    t = text();
  }
  if (!training) return s;
  const start = about(t);
  if (HABIT.test(t.text) && !findFoods(t.text).length) {
    notes.push('I log one session at a time, so I didn’t log that. Tell me what you did today, such as “walked 30 min”.');
    return '';
  }
  const f = t.text.match(FUTURE);
  const near = f && f.index! < start && !/[,;]|\band\b|\bthen\b/.test(t.text.slice(f.index!, start)) && t.text.slice(f.index! + f[0].length, start).trim().split(/\s+/).length <= 5;
  const goingToGym = t.said.some((x) => /^going to/.test(x.typed) && x.name === 'Workout');
  if (near || goingToGym || (LATER.test(t.text) && !/\b(?:did|went|ran|done|finished|walked|yesterday)\b/.test(t.text))) {
    const at = near ? f.index! : 0;
    notes.push(`I didn’t log ${quote(restoreSession(t.text.slice(at), t))}, because it hasn’t happened yet. Tell me once it’s done.`);
    return restoreSession(t.text.slice(0, at), t);
  }
  return s;
}

// ---- Before a message is cut into phrases ------------------------------------------------------

const TYPO_OK = wordSet('waking spring crunchy plants planted hiding liking talking walkers recycling string strings banned pressed dressed shipping snipping raisins squash squads lunches fridge dinner brunch bunches bleach branch french trench broken biking training strain cooking looking parking baking rolling pulled pushed string swigs strips straps thirst drives dining during morning evening planets planned stretchy dancer runner runners walker cricketer');
const wordsOf = (aliases: string[]) => aliases.flatMap((a) => a.toLowerCase().split(/[^a-z]+/));
const GYM_WORDS = [...new Set(wordsOf(ALL_EXERCISES.flatMap((e) => [e.name, ...e.aliases])).flatMap((w) => (w.length > 4 && !w.endsWith('s') ? [w, `${w}s`] : [w])))].filter((w) => w.length >= 6 && !['machine', 'played', 'playing', 'indoor', 'single', 'standing', 'seated', 'bottle', 'bicycle', 'double', 'morning', 'mornings', 'american'].includes(w));
const FOOD_WORDS = new Set(FOODS.flatMap((f) => wordsOf([f.name, ...f.aliases])));

/** Short gym words worth correcting, and everyday words one letter away from them. */
const SHORT = ['bench', 'press', 'squat', 'curl', 'curls', 'lunge', 'plank', 'shrug', 'raise', 'raises', 'dips', 'swing', 'swings', 'thrust', 'crunch', 'pushup', 'pullup', 'situp', 'burpee', 'squats', 'lunges', 'planks', 'shrugs'];
const SHORT_OK = wordSet('prep preps pies bunch beach branch bend bent benches brunch lunch lounge lounges plan plans plant plants planet blank curly curd curds cure cured cups cuts card cards curry rise rises rose rice race races raised praise tips dish discs disc disk days dino drip drips diet dive dive sling sting string strings swim swims swung wing trust pressed pressure presto prose dress crush crunchy clunch pull push squad squads squid squash shrub shrubs shrunk pushed pulled pushups pullups situps punch pinch');

/** Letters to add, drop, change or swap to turn one word into the other, up to `max`. */
function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** "Deadlfit 3x5" is read as deadlift, and said so. Only longer words, and never one that could be a food. */
function fixTypos(text: string, notes: string[]) {
  if (!/\d|\b(?:went|did|played|done)\b/.test(text)) return text;
  let fixedSoFar = text;
  const shaped = /\d\s*x\s*\d|\d\s*(?:kgs?|lbs?|reps?|sets?)\b|\b(?:reps|sets)\b|\d+\s+\d+\s+\d/.test(text);
  // Short words need the shape of a set nearby, because so many are one letter from another word.
  if (/\d/.test(text)) {
    for (const [w] of text.matchAll(/[a-z]{4,6}/g)) {
      if ((!shaped && w.length < 5) || SHORT.includes(w) || SHORT.includes(w.replace(/s$/, '')) || SHORT_OK.has(w) || SILENT.has(w) || PREPARED.has(w) || QUALIFIER.has(w) || FOOD_WORDS.has(w)) continue;
      const [to] = SHORT.filter((x) => x[0] === w[0] && x[x.length - 1] === w.replace(/s$/, (e) => (x.endsWith('s') ? e : '')).at(-1) && distance(w, x, 1) <= 1).concat(SHORT.filter((x) => x[0] === w[0] && distance(w, x, 1) <= 1));
      if (!to) continue;
      const at = fixedSoFar.search(re(`\\b${w}\\b`));
      if (at < 0 || [...findExercises(fixedSoFar), ...findFoods(fixedSoFar)].some((h) => at < h.end && at + w.length > h.start && h.end - h.start > w.length)) continue;
      const next = `${fixedSoFar.slice(0, at)}${to}${fixedSoFar.slice(at + w.length)}`;
      // "Bnch pres" is only an exercise once a word is right, so either word may be the first.
      if (!findExercises(next).some((h) => at < h.end && at + to.length > h.start)) continue;
      notes.push(`I read ${quote(w)} as ${to}.`);
      fixedSoFar = next;
    }
  }
  text = fixedSoFar;
  const known = [...findExercises(text), ...findFoods(text)];
  return text.replace(/[a-z]{6,}/g, (w, at: number) => {
    if (known.some((h) => at < h.end && at + w.length > h.start) || SILENT.has(w) || PREPARED.has(w) || QUALIFIER.has(w) || TYPO_OK.has(w) || FOOD_WORDS.has(w) || GYM_WORDS.includes(w)) return w;
    const max = w.length >= 9 || (shaped && w.length === 7) || (shaped && w.length === 8) ? 2 : 1;
    const near = (words: Iterable<string>) => {
      let best = { word: '', off: max + 1 };
      for (const x of words) {
        if (x[0] !== w[0] || x.length < 5) continue;
        const off = distance(w, x, max);
        // Two slips in a shorter word need the same last letter too.
        if (off > 1 && w.length < 9 && x.at(-1) !== w.at(-1)) continue;
        if (off < best.off) best = { word: x, off };
      }
      return best;
    };
    const gym = near(GYM_WORDS);
    if (!gym.word || near(FOOD_WORDS).off <= gym.off) return w;
    const fixed = `${text.slice(0, at)}${gym.word}${text.slice(at + w.length)}`;
    if (!findExercises(fixed).some((h) => at < h.end && at + gym.word.length > h.start)) return w;
    notes.push(`I read ${quote(w)} as ${gym.word}.`);
    return gym.word;
  });
}

/** "3 rounds of 10 burpees, 15 squats, 20 sit ups" is three sets of each. */
function expandCircuits(text: string, notes: string[]) {
  const spell = (n: string, body: string) => {
    // "20 squats 20 push ups" lists them without commas.
    const list = /,|&|\+|\band\b/.test(body) ? body : body.replace(/^[a-z\s]*(?=\d)/, '').replace(/([a-z])\s+(?=\d+\s+[a-z])/g, '$1, ');
    const parts = list.split(/(\s*(?:,|&|\+|\band\b|\bthen\b)\s*(?:and\s+)?)/);
    const items = parts.filter((_, i) => i % 2 === 0);
    if (items.length < 2 || items.some((x) => !/\d/.test(x) || !findExercises(x).length || /\d\s*x\s*\d|\bsets?\b/.test(x))) return null;
    notes.push(`I logged the ${n} rounds as ${n} sets of each exercise.`);
    return parts
      .map((x, i) => {
        if (i % 2) return x;
        const [hit] = findExercises(x);
        let y = x;
        if (hit.of.name === 'Back Squat' && !/\d\s*(?:kg|lb)|\bat\b|@/.test(x)) {
          notes.push('I read the squats in the circuit as bodyweight squats.');
          y = `${x.slice(0, hit.start)}bodyweight squats${x.slice(hit.end)}`;
        }
        return y.replace(/\d+/, (d) => `${n}x${d}`);
      })
      .join('');
  };
  return text
    .replace(/\b(\d+)\s*(?:rounds?|circuits?|times through)\s*(?:each\s+)?(?:of|:|-|,)?\s*(?=\d)((?:[^.;\n]|\.(?=\d))+?)(?=\s*(?:$|[.;\n]|\bfollowed by\b|\bthen\b))/g, (all, n, body) => spell(n, body) ?? all)
    .replace(/(^|[.;\n:])((?:[^.;\n:]|\.(?=\d))+?)[\s,]+(?:(?:x|for|repeat(?:ed)?)?\s*(\d+)\s*(?:rounds?|circuits?|times|x)(?:\s+total)?|x\s*(\d+))(?=\s*(?:$|[.;\n]))/g, (all, start, body, a, b) => {
      const n = a ?? b;
      const done = spell(n, body);
      return done === null ? all : `${start}${done}`;
    });
}

const ON_FOOT = '(walk(?:ed|ing|s)?|run(?:ning|s)?|ran|jog(?:ged|ging|s)?)';
const foot = (w: string) => (w.startsWith('walk') ? 'treadmill walk' : 'treadmill run');

/** Gets the training in a message ready to be cut into phrases. Leaves a message without any alone. */
export function readyTraining(text: string, notes: string[]): Sessions & { superset: boolean } {
  let s = fixTypos(text, notes);
  s = s.replace(/\bskipp?(?:ed|ing)?\s+(?=rope|ropes)|\bskipped\s+(?=(?:for\s+)?\d+\s*(?:m|mins?|minutes?|times)\b)/g, 'skipping ').replace(/\bskipping (?:the )?ropes?\b/g, 'skipping rope');
  s = s.replace(/\b(?:with\s+)?(?:no|without(?: any)?|minimal) rests?\b/g, ' ');
  if (/\b\d+\s*(?:laps?|lengths?)\b.*\bpool\b/.test(s) && !/\bsw[aiu]m/.test(s)) s = s.replace(/\b(?=\d+\s*(?:laps?|lengths?)\b)/, 'swim ');
  s = s.replace(/\bran\s+(out|errands|late|into|away)\b/g, 'went $1');
  const marked = markSessions(s);
  if (!marked.said.length && !findExercises(s).length && !re(`\\d\\s*(?:k|kms?|miles?)\\b`).test(s)) return { text, said: [], superset: false };
  s = tidyActivity(marked.text);
  s = s
    .replace(re(`\\b${ON_FOOT}\\b([^,;.\\n]*?)\\s*\\b(?:on|using)\\s+(?:the\\s+|a\\s+|my\\s+)?tread\\s?mill\\b`, 'g'), (_, w, mid) => `${foot(w)}${mid}`)
    .replace(re(`\\b${ON_FOOT}((?:(?!\\b(?:and|then)\\b)[^,;.\\n])*?\\d(?:(?!\\b(?:and|then)\\b)[^,;.\\n])*?)\\btread\\s?mill\\b(?!\\s*\\w*\\s*\\d)`, 'g'), (_, w, mid) => `${foot(w)}${mid}`)
    .replace(re(`\\btread\\s?mill\\b((?:(?!\\b(?:and|then)\\b)[^,;.\\n])*?)\\b${ON_FOOT}\\b(?!\\s+\\d)`, 'g'), (_, mid, w) => `${foot(w)}${mid}`)
    .replace(/\b(?:cycl(?:ed|ing|e)|rode|bik(?:ed|ing))\b([^,;.\n]*?)\s*\b(?:on|using)\s+(?:the\s+|a\s+|my\s+)?((?:stationary|exercise|gym|assault|spin)\s+(?:bike|cycle))\b/g, '$2 $1')
    .replace(re(`\\b(?:bw|body\\s?weight)\\s*(?:\\+|plus)\\s*(${N})\\s*(?:kgs?|kilos?)?`, 'g'), ' +$1 kg ')
    // Said without a number, these only tell when something else happened.
    .replace(/\b(?:after|before|post|pre|during)[\s-]*(?:my\s+|the\s+|a\s+|an\s+)?(?:(?:morning|evening|quick|long|short)\s+)?([a-z]+(?:\s[a-z]+)?)\b(?!\s*(?:x|for|of|at)?\s*\d)/g, (all, name) => {
      const hit = findExercises(name)[0];
      const only = hit?.start === 0 && (hit.of.kind === 'activity' || hit.of.kind === 'flow');
      return only ? ` ${name.slice(hit.end)} ` : all;
    });
  // "3 sets: 60x10, 70x8, 80x6" counts the sets it then lists.
  s = s.replace(/\b(\d+)\s*sets?\s*[:-]\s*((?:[^.;\n]|\.(?=\d))*)/g, (all, n, list: string) => ((list.match(/\d\s*(?:kgs?|lbs?)?\s*x\s*\d+/g)?.length ?? 0) === Number(n) ? list : all));
  // "45 lbs x 12, 95 x 10": the unit is said once.
  s = s.replace(re(`${N}\\s*(lbs?|pounds?)\\s*x\\s*\\d+(?:\\s*,?\\s*(?:and\\s+|then\\s+)?${N}\\s*x\\s*\\d+)+`, 'g'), (all, unit) => {
    notes.push(`I read all of ${quote(all)} in pounds.`);
    return all.replace(re(`(${N})\\s*x`, 'g'), (one, w, at: number, whole: string) => (/\d\s*x\s*$/.test(whole.slice(0, at)) ? one : `${w} ${unit} x`));
  });
  s = s.replace(/(\d)\s*(kgs?|lbs?)x\s*(?=\d)/g, '$1 $2 x ').replace(/\b(?:bw|body\s?weight)\s*x\s*(\d+)(?:\s*x\s*(\d+))?/g, (_, reps, sets) => (sets ? `${sets}x${reps}` : `${reps} reps`));
  // "60 for 10, 65 for 8" is a list too, weight first.
  const FORS = re(`\\b(${N})(?:\\s*(kgs?|lbs?))?\\s+for\\s+(\\d{1,2})(?=\\s*(?:reps?\\s*)?(?:$|[,;.]|and\\b|then\\b|${N}\\s*(?:kgs?|lbs?)?\\s+for\\b))`, 'g');
  if ((s.match(FORS)?.length ?? 0) > 1) s = s.replace(FORS, (_, kg, unit, reps) => `${kg} ${unit ?? 'kg'} x ${reps}`);
  // "10 at 60, 8 at 70" is a list of sets, reps first.
  const ATS = re(`(^|[^\\dx./]\\s*)\\b(\\d{1,2})\\s*(?:reps?\\s*(?:at|@|with|of)?|at|@|with)\\s*(${N})(?:\\s*(kgs?|lbs?))?(?=\\s*(?:$|[,;.]|and\\b|then\\b|\\d{1,2}\\s*(?:reps?|at\\b|@)))`, 'g');
  if ((s.match(ATS)?.length ?? 0) > 1) s = s.replace(ATS, (all, pre, reps, kg, unit, at: number, whole: string) => (/(?:\bx|\bsets?(?: of)?)\s*$/.test(whole.slice(0, at + pre.length)) ? all : `${pre}${kg} ${unit ?? 'kg'} x ${reps}`));
  s = s
    // "CrossFit 1 hour: 5 rounds of…" lists what came after the time.
    .replace(/(\d\s*(?:mins?|minutes?|hours?|hrs?|kms?))\s*:\s*/g, '$1, ')
    // A pace, before it can be taken for a time of day.
    .replace(/\bat\s+(?=\d{1,2}:\d\d\s+per\s)/g, 'pace ')
    .replace(/\bwith\s+(?:a\s+|some\s+|my\s+|two\s+|2\s+)?water bottles?\b/g, () => {
      notes.push('I didn’t store a weight for the water bottles.');
      return ' ';
    })
    .replace(/\bwith\s+(?:(?:the|my|some|a|an|our)\s+)?((?:walking\s+)?[a-z]+)\b/g, (all, who, at: number, whole: string) => {
      const clause = whole.slice(0, at).split(/[,;.\n]|\bthen\b/).at(-1)!;
      const hit = findExercises(clause).at(-1);
      const company = hit?.of.kind === 'activity' && !/^(?:walking )?(?:dumbbells?|dbs?|weights?|vest|barbell|kettlebells?|bands?|incline|speed|pace|level|resistance|no|zz\w*)$/.test(who) && !findFoods(who).length && (who.startsWith('walking ') || !findExercises(who).length);
      return company ? ' ' : all;
    })
    .replace(/\bwith\s+(?:(?:the|my|some|a)\s+)?(?:boys|guys|girls|gang|friends?|family|colleagues|team|wife|husband|kids|son|daughter|brother|sister|partner|coach|trainer)\b/g, ' ');
  const superset = /\bsuper\s?-?set/.test(s);
  if (superset) {
    s = s.replace(/\b(?:(?:as\s+)?an?\s+)?super\s?-?set(?:ted|s)?\b(?:\s*(?:of|:))?/g, ' ');
    notes.push('I logged the superset as separate exercises.');
  }
  return { text: expandCircuits(s, notes), said: marked.said, superset };
}

/** "Curls 3x12 with pushdowns 20 kg": in a superset, one count of sets and reps covers both. */
export function shareSets(drafts: Draft[], notes: string[]) {
  for (const [i, d] of drafts.entries()) {
    const g = d.groups[0];
    if (d.acts || !g || hasReps(g) || g.sets) continue;
    const from = [drafts[i - 1], drafts[i + 1]].find((x) => x && !x.acts && x.groups[0] && hasReps(x.groups[0]))?.groups[0];
    if (!from) continue;
    const kgs = g.kgs ?? (d.ex?.kind === 'load' && g.bare.length === 1 ? g.bare[0] : undefined);
    if (g.bare.length && !kgs) continue;
    d.groups[0] = { ...g, sets: from.sets, vals: from.vals, pair: from.pair, timed: from.timed, kgs, bare: [] };
    notes.push(`I used the same sets and reps for ${d.name}.`);
  }
}

const ONE_SET = /\b(?:(?:and|with|but)\s+)?(?:the\s+|my\s+)?(last|final|first)\s+set\b(?:\s+(?:was|of|at|for|only|just|with))*\s*(?::\s*)?(?=[^,;]*\d)/;
/** Splits "4x8 70 last set 6 reps" into the sets and the change to one of them. */
export function oneSet(text: string): { text: string; set?: 'first' | 'last'; change: string } {
  const m = text.match(ONE_SET);
  if (!m) return { text, change: '' };
  return { text: text.slice(0, m.index), set: m[1] === 'first' ? 'first' : 'last', change: text.slice(m.index! + m[0].length) };
}
