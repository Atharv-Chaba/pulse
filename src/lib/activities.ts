// Walks, runs, sports and classes: reading their time and distance from words, and showing
// them. An activity is stored as one set of minutes (`reps`) and, when it was told, `km`.
// They count as training, but never as sets for a muscle.
import { fmtNum } from './dates';
import { Exercise, exerciseByName } from './exercises';
import { quote, re, said, wordSet } from './parse-text';
import type { State, Workout, WorkoutExercise } from '@/store/types';

type Kept = { reps: number; km?: number };
type Named = Pick<WorkoutExercise, 'unit'> & { name?: string };

/** Timed or counted without training a muscle. A name Pulse doesn't know is one if it was told in minutes. */
export function isActivity({ name, unit }: Named) {
  const ex = name ? exerciseByName(name) : undefined;
  // Five minutes of burpees is time, not five reps.
  if (unit === 'min') return true;
  return ex ? ex.kind === 'activity' || ex.kind === 'flow' || ex.kind === 'count' : /(?:^| )Workout$/.test(name ?? '');
}

const tidy = (n: number, places: number) => Number(n.toFixed(places));

// ---- Showing ---------------------------------------------------------------------

/** 28 → "28 min", 27.75 → "27:45 min", 90 → "1 h 30 min", 0.5 → "30 sec". */
export function minutesText(min: number) {
  const sec = Math.round(min * 60);
  if (sec < 60) return `${sec} sec`;
  if (sec % 60) return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min`;
  const m = sec / 60;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export const kmText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${tidy(km, 2)} km`);

/** "5 km in 28 min", or the half that was told. */
const one = ({ reps, km }: Kept) => (km ? `${kmText(km)}${reps ? ` in ${minutesText(reps)}` : ''}` : minutesText(reps));

/** "5 km in 28 min", "8 × 400 m", "30 min, 20 min". */
export function activityLine(sets: Kept[]) {
  const all = sets.map(one);
  return all.length > 1 && all.every((x) => x === all[0]) ? `${all.length} × ${all[0]}` : all.join(', ');
}

/** "5:36 per km" or "21.4 km/h", when both time and distance are known for every set. */
export function paceText(name: string, sets: Kept[]) {
  const how = exerciseByName(name)?.speed;
  if (!how || !sets.length || sets.some((x) => !x.km || !x.reps)) return '';
  const km = sets.reduce((n, x) => n + x.km!, 0);
  const min = sets.reduce((n, x) => n + x.reps, 0);
  if (how === 'kmh') return `${tidy((km / min) * 60, 1)} km/h`;
  const sec = Math.round((min / km) * 60);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} per km`;
}

/** Strength sets, and the time and distance of activities, kept apart. */
export function sessionTotals(w: Workout) {
  const t = { sets: 0, min: 0, km: 0, kg: 0, activities: 0 };
  for (const e of w.exercises) {
    const done = e.sets.filter((x) => x.done);
    if (!done.length) continue;
    if (isActivity(e)) {
      t.activities++;
      if (e.unit === 'min') for (const x of done) [t.min, t.km] = [t.min + x.reps, t.km + (x.km ?? 0)];
    } else {
      t.sets += done.length;
      for (const x of done) t.kg += x.kg * x.reps;
    }
  }
  return t;
}

/** "3 sets, 20 min" for a list of workouts. */
export function sessionLine(w: Workout) {
  const t = sessionTotals(w);
  const parts = [t.sets ? `${t.sets} set${t.sets > 1 ? 's' : ''}` : '', t.min ? minutesText(t.min) : t.km ? kmText(t.km) : ''].filter(Boolean);
  return parts.join(' + ') || `${t.activities} activit${t.activities === 1 ? 'y' : 'ies'}`;
}

// ---- Calories --------------------------------------------------------------------

// METs by speed, from the 2024 Adult Compendium: [from km/h, METs].
const WALKING = [[0, 2.3], [3.2, 2.8], [4, 3], [4.5, 3.8], [5.6, 4.8], [6.4, 5.5], [7.2, 7], [8, 8.5]];
const RUNNING = [[0, 3.3], [6.4, 6.5], [6.9, 7.8], [8, 8.5], [8.8, 9], [9.6, 9.3], [10.7, 10.5], [11.2, 11], [12, 11.8], [12.8, 12], [13.8, 12.5], [14.4, 13], [14.9, 14.8], [17.7, 16.8], [19.3, 18.5], [20.9, 19.8]];
const CYCLING = [[0, 3.5], [10, 4], [15, 5.8], [16, 6.8], [19.3, 8], [22.5, 10], [25.7, 12], [32.1, 16.8]];
const BY_SPEED: Record<string, number[][]> = { Walk: WALKING, 'Treadmill Walk': WALKING, Run: RUNNING, Jog: RUNNING, 'Treadmill Run': RUNNING, Cycling: CYCLING };

function metOf(name: string, { reps, km }: Kept) {
  const kmh = km && reps ? (km / reps) * 60 : 0;
  const table = name === 'Treadmill' ? (kmh >= 7.5 ? RUNNING : WALKING) : BY_SPEED[name];
  if (kmh && table) return table.findLast(([from]) => kmh >= from)![1];
  // Lifting for a stretch of time, told without its sets ("leg day, 45 min").
  return exerciseByName(name)?.met ?? (/ Workout$/.test(name) ? 3.5 : undefined);
}

export const bodyWeight = (s: State) => s.weights.at(-1)?.kg ?? s.profile?.weightKg ?? null;

/** Estimated kcal for the activities whose effort is published, or 0 when it can't be worked out. */
export function burnOf(exercises: WorkoutExercise[], kg: number | null) {
  if (!kg) return 0;
  let kcal = 0;
  for (const e of exercises) {
    if (e.unit !== 'min' || !isActivity(e)) continue;
    for (const x of e.sets) kcal += (metOf(e.name, x) ?? 0) * kg * (x.reps / 60);
  }
  return Math.round(kcal / 5) * 5;
}

export const BURN_NOTE = 'It isn’t added to your burned calories, because a watch may already count it.';
export const burnText = (kcal: number) => `About ${fmtNum(kcal)} kcal, an estimate from typical effort and your weight.`;

// ---- Reading ---------------------------------------------------------------------

/** What one phrase says about an activity. */
export type ActivitySaid = {
  secs?: number;
  km?: number;
  /** "8 x 400 m", "2 x 20 min": how many times, and what each one was. */
  sets?: number;
  each?: 'km' | 'secs';
  /** Numbers without a unit. */
  bare: number[];
  steps?: number;
  /** Laps of a length that wasn't said. */
  laps?: number;
  extra: string[];
  notes: string[];
  left: string;
};

const N = '\\d+(?:\\.\\d+)?';
const KM = '(?:k|kms?|klms?|kilomet(?:er|re)s?)\\b';
const MILE = '(?:miles?|mi)\\b';
const METRE = '(?:met(?:er|re)s?|mtrs?|yards?|yds?)\\b';
const HOUR = '(?:hours?|hrs?|h)\\b';
const MIN = "(?:minutes?|minuts?|mins?|mints?|m)\\b";
const SEC = '(?:seconds?|secs?|s)\\b';
const LENGTH = `(${N})\\s*(${KM}|${MILE}|${METRE}|m\\b)`;

/** Words around an activity that change nothing about its time or distance. */
const PLAIN = wordSet(
  'went go going played playing play game match practice practise class session round nonstop straight continuous easy light slow slowly fast quick quickly brisk hard moderate steady casual gentle intense long short nice great good outside outdoors outdoor indoor indoors park ground court pool gym beach road track trail street office work home school dog dogs friend friends wife husband kids son daughter brother sister family team colleague colleagues covered covering distance total altogether duration lasted took time machine pace morning evening afternoon night noon early late while watching freestyle walk run running walking up down floor rope club studio online video almost nearly over under just only myself alone both way back lunch dinner breakfast bit little post pre without stopping break which that non stop flat minute hour cardio workout warm cool tempo recovery interval intervals doubles singles nets reformer hill hills boys guys girls race cross country trail planned block once twice times room living house garden terrace roof balcony stick'
);

const metres = (n: number, unit: string) => (/^(?:k)/.test(unit) ? n * 1000 : /^mi/.test(unit) ? n * 1609.344 : /^y/.test(unit) ? n * 0.9144 : n);

/** Shared shapes, before anything splits on "/" or "and": km/h, "an hour and a half", "a mile". */
export function tidyActivity(text: string) {
  return text
    .replace(/\b(\d+(?:\.\d+)?)[\s-]*milers?\b/g, '$1 miles')
    .replace(/\b(?:avg|average)\s+(?=pace|speed)/g, '')
    .replace(/\b(\d+)\s*(?:halves|quarters|periods)\s*(?:of|x)?\s*(?=\d)/g, '$1 x ')
    .replace(/\b(?:kms?|kilomet(?:er|re)s?)\s*(?:\/|per\s+|an?\s+)\s*(?:h|hr|hour)\b/g, 'kmph')
    .replace(/\b(?:miles?|mi)\s*(?:\/|per\s+|an?\s+)\s*(?:h|hr|hour)\b/g, 'mph')
    .replace(/\bkph\b/g, 'kmph')
    .replace(/(\d)\s*(?:mins?|minutes?)?\s*\/\s*(kms?|k|miles?|mi)\b/g, '$1 per $2')
    .replace(/\b(?:an?|1)\s+(?:hour|hr)\s+and\s+(?=\d+\s*m)/g, '1 hour ')
    .replace(/(\d)\s*(?:hours?|hrs?)\s+and\s+(?=\d+\s*m)/g, '$1 hour ')
    .replace(/\b(?:(?:an?|1)\s+)?(?:hour|hr)\s+and\s+(?:0\.5|a half)\b/g, '1.5 hour')
    .replace(/\b(\d+)\s*(?:hours?|hrs?)\s+and\s+0\.5\b/g, '$1.5 hour')
    .replace(/\ban?\s+(?=(?:hour|hr|minute|min|mile|km|kilomet(?:er|re))\b)/g, '1 ');
}

/** Reads a phrase about an activity, after its name is taken out. `ex` settles laps and unclear times. */
export function readActivity(text: string, ex?: Exercise): ActivitySaid {
  const out: ActivitySaid = { bare: [], extra: [], notes: [], left: '' };
  let s = ` ${tidyActivity(text)} `;
  const take = (pattern: string) => {
    const m = s.match(re(pattern));
    if (m) s = s.replace(m[0], ' | ');
    return m;
  };
  const ignore = (pattern: string) => {
    for (let m = take(pattern); m; m = take(pattern)) out.extra.push(m[0].trim());
  };
  let m: RegExpMatchArray | null;
  // "1 hr 15 min" is a time; "hr 140" is a heart rate.
  s = s.replace(/(\d)\s*hrs?\b/g, '$1 hours');

  if ((m = take(`(${N})\\s*(k)?\\s*steps?\\b`))) out.steps = Math.round(Number(m[1]) * (m[2] ? 1000 : 1));
  // Rest between repeats isn't time spent moving.
  ignore(`(?:\\bwith\\s+)?${N}\\s*(?:${MIN}|${SEC})\\s*(?:of\\s+)?(?:rests?|recovery|break)\\b(?:\\s+(?:between|in between)(?:\\s+\\w+)?)?|\\b(?:rest(?:ed|ing)?|recovery)\\s*(?:of|for|:)?\\s*${N}\\s*(?:${MIN}|${SEC})`);
  // Where it went, and with whom, changes nothing.
  s = s.replace(/\b(?:to|around|through|along|near|via|from|round)\s+(?:(?:the|my|our|a|an)\s+)?[a-z]+(?=\s|$)(?:\s+and\s+back)?/g, ' ');
  // When it happened isn't how long it took.
  take(`${N}\\s*(?:${HOUR}|${MIN})\\s+ago\\b`);
  ignore(`(?:\\b(?:at|from|around|by)\\s+)?\\d{1,2}(?::\\d\\d)?\\s*[ap]\\.?m\\b\\.?(?:\\s*(?:to|-|till|until)\\s*\\d{1,2}(?::\\d\\d)?\\s*[ap]\\.?m\\b)?`);
  ignore(`(?:\\b(?:at|with|and|on)\\s+)?(?:an?\\s+)?(?:\\b(?:incline|gradient|grade)\\s*(?:of|at|was|:)?\\s*${N}(?!\\s*(?:kmph|mph|${MIN}|${KM}))\\s*(?:%|percent)?|${N}\\s*(?:%|percent)?\\s*(?:incline|gradient|grade)\\b(?!\\s*(?:of|at)?\\s*\\d))`);
  ignore(`(?:\\b(?:at|on|with)\\s+)?\\b(?:level|resistance|gear)\\s*(?:of|at)?\\s*${N}`);
  ignore(`(?:\\b(?:avg|average)\\s+)?\\b(?:hr|heart rate)\\s*(?:of|was|at)?\\s*${N}(?:\\s*bpm)?|${N}\\s*(?:bpm|watts?)\\b`);
  ignore(`(?:\\bburn(?:ed|t|ing)?\\s+)?(?:about\\s+)?${N}\\s*(?:kcals?|cals?|calories)\\b(?:\\s+burn(?:ed|t))?`);
  ignore(`(?:\\brpe\\s*${N}|${N}\\s*(?:rpe|floors?|flights?|goals?|runs|overs?|wickets?|points?|holes?)\\b)`);
  ignore(`(?:\\bwith\\s+)?(?:an?\\s+)?${N}\\s*(?:kgs?|lbs?|pounds?)\\b(?:\\s*(?:vest|backpack|bag))?`);

  // A range is taken at its low end, and said so.
  s = s.replace(re(`(${N})\\s*(?:-|to)\\s*(${N})(?=\\s*(?:${KM}|${MILE}|${METRE}|${HOUR}|${MIN}))`, 'g'), (all, a, b) => {
    if (Number(b) <= Number(a)) return all;
    out.notes.push(`I counted ${quote(all)} as ${a}.`);
    return a;
  });

  let kmh = 0;
  if ((m = take(`(?:\\b(?:at|with)\\s+)?(?:an?\\s+)?(?:\\b(?:speed|pace)\\s*(?:of|at|was|:)?\\s*)?(${N})\\s*(kmph|mph)\\b(?:\\s*speed)?`))) kmh = Number(m[1]) * (m[2] === 'mph' ? 1.609344 : 1);
  else if ((m = take(`(?:\\b(?:at|with)\\s+)?\\bspeed\\s*(?:of|at|was|:)?\\s*(${N})(?![:\\d])`))) kmh = Number(m[1]);
  else if ((m = take(`(?:\\bat\\s+)?(?:an?\\s+)?(?:\\bpace\\s*(?:of|was|:)?\\s*)?(\\d{1,2})[:.]([0-5]\\d)\\s*(?:mins?\\s*)?(?:per|a)\\s*(kms?|k|kilomet(?:er|re)|miles?|mi)\\b(?:\\s*pace)?`)) || (m = take(`(?:\\bat\\s+)?(?:an?\\s+)?\\bpace\\s*(?:of|was|:)?\\s*(\\d{1,2}):([0-5]\\d)`)) || (m = take(`(?:\\bat\\s+)?(?:an?\\s+)?(\\d{1,2}):([0-5]\\d)\\s*pace\\b`)) || (m = take(`(?:\\bat\\s+)?(\\d{1,2})()\\s*(?:mins?\\s*)?per\\s*(kms?|k|miles?|mi)\\b`))) {
    const min = Number(m[1]) + Number(m[2] || 0) / 60;
    if (min) kmh = (60 / min) * (/^mi/.test(m[3] ?? '') ? 1.609344 : 1);
  }
  const spoken = m?.[0].replace(/kmph/, 'km/h').trim() ?? '';

  // Laps need the length of the pool or track.
  if ((m = take(`(\\d+)\\s*(?:laps?|lengths?|rounds?)\\s*(?:(?:of|in|x)\\s*)?(?:an?\\s+|the\\s+)?(${N})\\s*(${METRE}|m\\b)(?:\\s*(?:pool|track|each|long))?`)) || (m = take(`(\\d+)\\s*x\\s*(${N})\\s*(${METRE}|m\\b)\\s*(?:laps?|lengths?)`))) {
    out.km = tidy((Number(m[1]) * metres(Number(m[2]), m[3])) / 1000, 3);
    out.notes.push(`I counted ${m[1]} × ${m[2]} ${/^y/.test(m[3]) ? 'yards' : 'm'} as ${kmText(out.km)}.`);
  } else if ((m = take('(\\d+)\\s*(?:laps?|lengths?)\\b'))) out.laps = Number(m[1]);

  const smallMetres = ex?.name === 'Swim' ? 25 : 100;
  const isLength = (n: string, unit: string) => unit !== 'm' || Number(n) >= smallMetres;
  if (out.km === undefined && (m = s.match(re(`(\\d+)\\s*(?:x|(?:sets?|rounds?|times)\\s*(?:of|x)?)\\s*${LENGTH}`))) && isLength(m[2], m[3])) {
    s = s.replace(m[0], ' | ');
    [out.sets, out.each] = [Number(m[1]), 'km'];
    out.km = tidy(metres(Number(m[2]), m[3]) / 1000, 3);
  }
  if (out.km === undefined && (m = s.match(re(`${LENGTH}\\s*x\\s*(\\d+)(?![\\d.:])`))) && isLength(m[1], m[2])) {
    s = s.replace(m[0], ' | ');
    [out.sets, out.each] = [Number(m[3]), 'km'];
    out.km = tidy(metres(Number(m[1]), m[2]) / 1000, 3);
  }
  if (out.km === undefined) {
    for (const d of s.matchAll(re(LENGTH, 'g'))) {
      if (!isLength(d[1], d[2])) continue;
      s = s.replace(d[0], ' | ');
      out.km = tidy(metres(Number(d[1]), d[2]) / 1000, 3);
      break;
    }
  }

  // Times.
  s = s
    .replace(re(`(\\d{1,2}):([0-5]\\d):([0-5]\\d)(?:\\s*${HOUR})?`, 'g'), (_, h, a, b) => `${Number(h) * 3600 + Number(a) * 60 + Number(b)}~`)
    .replace(re(`(${N})\\s*${HOUR}(?:\\s*(\\d+)(?![\\d.]|\\s*x)(?:\\s*${MIN})?)?`, 'g'), (_, h, a) => `${Math.round(Number(h) * 3600 + Number(a ?? 0) * 60)}~`)
    .replace(re(`(${N})h(\\d\\d)\\b`, 'g'), (_, h, a) => `${Number(h) * 3600 + Number(a) * 60}~`)
    .replace(re(`(${N})\\s*${MIN}\\s*(?:and\\s+)?(\\d+)\\s*${SEC}`, 'g'), (_, a, b) => `${Number(a) * 60 + Number(b)}~`)
    .replace(re(`(\\d{1,3}):([0-5]\\d)(?!\\d)(?:\\s*(${HOUR}|${MIN}))?`, 'g'), (all, a, b, unit) => {
      const asMin = Number(a) * 60 + Number(b);
      const tooFast = out.km && out.each !== 'km' && out.km / (asMin / 3600) > (ex?.speed === 'kmh' ? 70 : 25);
      const hours = /^h/.test(unit ?? '') || (!unit && Number(a) < 5 && (!out.km || tooFast));
      if (hours && !unit) out.notes.push(`I read ${quote(all)} as ${minutesText(asMin)}.`);
      return `${hours ? asMin * 60 : asMin}~`;
    })
    .replace(re(`(${N})\\s*${MIN}`, 'g'), (_, a) => `${Math.round(Number(a) * 60)}~`)
    .replace(re(`(${N})\\s*${SEC}`, 'g'), (_, a) => `${Math.round(Number(a))}~`);
  if ((m = take('(\\d+)\\s*(?:x|(?:sets?|rounds?|times)\\s*(?:of|x|for)?)\\s*(\\d+)~')) || (m = take('(\\d+)~\\s*x\\s*(\\d+)(?![\\d~])'))) {
    const flip = /~\s*x/.test(m[0]);
    const n = Number(m[flip ? 2 : 1]);
    const secs = Number(m[flip ? 1 : 2]);
    // "5 km, 2 x 20 min" is 5 km over both.
    if (out.km !== undefined && out.each !== 'km') {
      out.secs = n * secs;
      out.notes.push(`I counted ${n} × ${minutesText(secs / 60)} as ${minutesText(out.secs / 60)} in total.`);
    } else [out.sets, out.each, out.secs] = [n, out.each ?? 'secs', secs];
  } else if ((m = take('(\\d+)~(\\s*each\\b)?'))) {
    out.secs = Number(m[1]);
    if (!m[2] && out.each === 'km' && out.sets) {
      // One time for all the repeats: keep the total rather than guess each one.
      const total = tidy(out.km! * out.sets, 3);
      out.notes.push(`I logged ${out.sets} × ${kmText(out.km!)} as ${kmText(total)} in total, because you gave one time.`);
      out.km = total;
      out.sets = out.each = undefined;
    }
  }
  // Another time in the same phrase could be rest or a second go, so it isn't added in.
  for (let more = take('(\\d+)~(?:\\s*(?:of\\s+)?(?:rest|break))?'); more; more = take('(\\d+)~(?:\\s*(?:of\\s+)?(?:rest|break))?')) out.extra.push(minutesText(Number(more[1]) / 60) + (/rest|break/.test(more[0]) ? ' rest' : ''));

  if (kmh) {
    if (out.secs && out.km === undefined) {
      out.km = tidy((kmh * out.secs) / 3600, 2);
      out.notes.push(`I worked out ${kmText(out.km)} from ${minutesText(out.secs / 60)} at ${spoken.replace(/^(?:at|with)\s+/, '')}.`);
    } else if (out.km && !out.secs) {
      out.secs = Math.round((out.km / kmh) * 3600);
      out.notes.push(`I worked out ${minutesText(out.secs / 60)} from ${kmText(out.km)} at ${spoken.replace(/^(?:at|with)\s+/, '')}.`);
    } else out.extra.push(spoken);
  }
  ignore('\\d+\\s*(?:sets?|games?|match(?:es)?|rounds?|innings?|times)\\b');
  for (let b = take(`(?:^|[\\s|,])(${N})(?=[\\s|,.]|$)`); b; b = take(`(?:^|[\\s|,])(${N})(?=[\\s|,.]|$)`)) out.bare.push(Number(b[1]));
  out.left = said(s).filter((w) => !PLAIN.has(w) && w !== '|').join(' ');
  return out;
}

/** Adds what a later phrase says ("in 28 min") to an activity. False when it's another go at it. */
export function followActivity(prev: ActivitySaid, g: ActivitySaid) {
  if ((g.secs && prev.secs) || (g.km && prev.km) || (g.sets && prev.sets)) return false;
  for (const k of ['secs', 'km', 'sets', 'each', 'steps', 'laps'] as const) if (g[k] !== undefined) (prev[k] as unknown) = g[k];
  prev.bare.push(...g.bare);
  prev.extra.push(...g.extra);
  prev.notes.push(...g.notes);
  prev.left = `${prev.left} ${g.left}`.trim();
  return true;
}

/** Distances the person's own legs and arms can't cover in the time: a slip in a number. */
const TOP_KMH: Record<string, number> = { Walk: 12, 'Treadmill Walk': 12, Hike: 12, Swim: 9, Rowing: 25, Cycling: 80, 'Stationary Bike': 80, 'Spin Class': 80 };
export const MAX_KM = 400;

export function oddActivity(name: string, { reps, km }: Kept): string | null {
  if (reps > 600) return minutesText(reps);
  if (!km) return null;
  if (km > MAX_KM) return kmText(km);
  const top = TOP_KMH[name] ?? 30;
  return reps && (km / reps) * 60 > top ? `${kmText(km)} in ${minutesText(reps)}` : null;
}

const RACES: Record<string, number> = { 'half marathon': 21.1, marathon: 42.2 };

/** The sets an activity comes to. Null, with a question in `notes`, when there's no time or distance. */
export function finishActivity(name: string, ex: Exercise | undefined, groups: ActivitySaid[], notes: string[], typed = ''): { kg: number; reps: number; km?: number }[] | null {
  const lower = name.toLowerCase();
  const race = Object.keys(RACES).find((r) => typed.includes(r));
  const steps = groups.find((g) => g.steps)?.steps;
  if (steps) notes.push(`I didn’t log ${fmtNum(steps)} steps, because steps come from your connected health source.`);
  const sets: { kg: number; reps: number; km?: number }[] = [];
  let ask = '';
  for (const g of groups) {
    let { secs, km } = g;
    if (race && km === undefined) {
      km = RACES[race];
      notes.push(`I logged the ${race} as ${km} km.`);
    }
    const bare = [...g.bare];
    if (!secs && bare.length === 1 && (ex?.kind === 'flow' || bare[0] >= 15 || km)) {
      secs = bare[0] * 60;
      bare.length = 0;
      notes.push(`I read ${quote(String(secs / 60))} as minutes.`);
    } else if (!secs && !km && bare.length === 1) {
      ask = ex?.speed ? `Is that ${bare[0]} km or ${bare[0]} minutes? Try “${lower} ${bare[0]} km”.` : `Is that ${bare[0]} minutes? Try “${lower} ${bare[0]} min”.`;
      bare.length = 0;
    }
    notes.push(...g.notes);
    if (g.laps && secs) g.extra.push(`${g.laps} laps`);
    const ignored = [...g.extra, ...(bare.length ? [bare.join(', ')] : []), ...(g.left ? [g.left] : [])];
    if (secs || km) {
      if (ignored.length) notes.push(`For ${name} I didn’t use ${ignored.map(quote).join(' or ')}.`);
      const n = Math.min(g.sets ?? 1, 50);
      for (let i = 0; i < n; i++) sets.push({ kg: 0, reps: tidy((secs ?? 0) / 60, 2), ...(km && { km }) });
    } else if (g.laps) ask = `How long was each lap? Try “${g.laps} laps of 25 m”, or give the time, such as “${lower} 30 min”.`;
  }
  if (!sets.length) {
    if (ask) notes.push(ask);
    else if (steps) notes.push(`To log the ${lower}, give its time or distance, such as “${lower} 40 min”.`);
    else notes.push(`How long ${name === 'Stairs' ? 'were' : 'was'} the ${/^HIIT|^CrossFit/.test(name) ? name : lower}? Try “${lower} ${ex?.speed ? '5 km in 30 min' : '30 min'}”.`);
    return null;
  }
  const odd = sets.map((x) => oddActivity(name, x)).find(Boolean);
  if (odd) {
    notes.push(`${odd} for ${name} looks wrong, so I left it out. Check the number and send it again.`);
    return null;
  }
  return sets;
}
