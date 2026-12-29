// On-device natural-language parser (no AI): "3 eggs, 2 slices sourdough and an oat latte",
// "bench 4x8 at 70, dips 3x12". Words it doesn't use come back in `notes` or `unknown`,
// so the reply can say so instead of dropping them.
import { dayKey } from './dates';
import { Exercise, exerciseByName, findExercises } from './exercises';
import { FoodInfo, FoodItem, Hit, findFoods } from './foods';
import { MEALTIME, N, SLOT, SLOTS, WHEN, isQuestion, joinCounts, normalize, quote, re, readAt, readWhen, said, sentences, spread } from './parse-text';
import { followActivity, minutesText, readActivity } from './activities';
import { Draft, NOT_ME, SHORT_FOR, SetsSaid, VAGUE, countedAs, doneOnly, finish, finishSession, follow, hasReps, hurts, namedIn, nearExercise, oneSet, pairOfDumbbells, plainSquats, readGroups, readSets, readyTraining, restoreSession, sessionIn, settle, shareSets, tidySets, withDumbbells, withoutSession } from './parse-sets';
import { FoodPiece, cutUp, gather, oddDishes, ownFigures, readFood, readyFood, smallTalk, tidyFood } from './parse-food';
import type { MealSlot } from '@/store/types';

export { dateIn, isQuestion, normalize, slotIn, withoutDay } from './parse-text';
export { MAX_SETS, oddSets, setsIn } from './parse-sets';

export type Unit = 'reps' | 'sec' | 'min';
/** `km`: how far, for an activity; its `reps` are minutes, 0 when no time was said. */
export type ParsedSet = { kg: number; reps: number; km?: number };
export type ParsedExercise = { name: string; sets: ParsedSet[]; unit: Unit };

export type ParseResult = {
  foods: FoodItem[];
  exercises: ParsedExercise[];
  /** The same foods and sets, apart by day and meal. No date means today, no slot means it wasn't said. */
  meals: { date?: string; slot?: MealSlot; /** HH:MM, when a clock time was said. */ time?: string; items: FoodItem[] }[];
  workouts: { date?: string; exercises: ParsedExercise[] }[];
  /** Phrases that matched nothing. */
  unknown: string[];
  /** Sentences about what was left out or guessed. */
  notes: string[];
  /** Questions in the message. They are never logged. */
  questions: string[];
};

// ---- Putting it together -----------------------------------------------------------

// "with" separates foods ("chicken with rice") unless it introduces a weight ("4x8 with 70").
const SPLIT = re(
  `[,;\\n&]|\\.(?!\\d)|\\+(?!\\s*${N}\\s*(?:kgs?|lbs?)\\b)|(?:\\b(?:and|plus|then|along with|followed by|with)\\b|\\bw/)(?!\\s*${N}\\s*(?:kgs?|lbs?)?\\s*(?:$|[,;.]|\\band\\b))`
);
const NEGATED = /\b(?:didn't|didnt|did not|don't|dont|haven't|havent|have not|never|no|not|skipped|skip|missed|couldn't|wasn't)\b/;
/** Minutes of these are not training. */
const NOT_TRAINING = /\b(?:sle(?:pt|ep)|nap(?:ped)?|rest(?:ed)?|sat|commute|drive|drove|wait(?:ed)?|fast(?:ed)?|work(?:ed)?(?!\s*out)|cook(?:ed)?|meditat\w*|stud(?:y|ied|ying)|read|reading|meetings?|call|clean(?:ed|ing)?|watch(?:ed|ing)?|shower|play(?:ed)? (?:games|cards|chess))\b/;

type Named = Hit<{ ex: Exercise; food?: undefined } | { food: FoodInfo; ex?: undefined }>;

function namesIn(text: string): Named[] {
  const all: Named[] = [
    ...findExercises(text).map((h) => ({ ...h, of: { ex: h.of } })),
    ...findFoods(text).map((h) => ({ ...h, of: { food: h.of } })),
  ].sort((a, b) => b.end - b.start - (a.end - a.start));
  // "Cardio: 20 min treadmill" and "bench warm up 40x10" name a label and the thing itself.
  const label = (h: Named) => !!h.of.ex && /^(?:Cardio|Warm-up|Cool-down)$/.test(h.of.ex.name) && (/\d\s*x\s*\d|\bsets?\b/.test(text) || all.some((k) => k.of.ex && k.of.ex !== h.of.ex));
  // "Cauliflower rice" is logged as rice, and the reply says what was left out.
  const veg = (h: Named) => h.of.food?.name === 'Cauliflower' && /^\s+rice\b/.test(text.slice(h.end));
  const kept: Named[] = [];
  for (const h of all.filter((x) => !label(x) && !veg(x))) if (!kept.some((k) => h.start < k.end && h.end > k.start)) kept.push(h);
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
    // "Bench 3x8 60 20 min treadmill": the time belongs to the activity after it.
    const next = groups[i + 1];
    const nextOwn = /\d/.test(text.slice(next.at(-1)!.end, groups[i + 2]?.[0].start));
    const amounts = [...between.matchAll(/\d[\d.]*\s*(?:mins?|minutes?|hours?|hrs?|k|kms?|miles?)\b/g)];
    if (next[0].of.ex?.kind === 'activity' && !nextOwn && groups[i][0].of.ex && amounts.length > (/^(?:load|bodyweight)$/.test(groups[i][0].of.ex!.kind) ? 0 : 1)) {
      cuts.push(from + amounts.at(-1)!.index);
      continue;
    }
    // "Treadmill 20 min 3x10 squats": what follows the time belongs to the lift.
    const timed = groups[i][0].of.ex?.kind === 'activity' && next[0].of.ex && !nextOwn && between.match(/^\D*\d[\d.:]*\s*(?:mins?|minutes?|hours?|hrs?|k|kms?|miles?)\b\s*(?=\d)/);
    if (timed) {
      cuts.push(from + timed[0].length);
      continue;
    }
    cuts.push(digit < 0 || keeps ? to : from + digit);
  }
  return [0, ...cuts].map((start, i) => {
    const end = cuts[i] ?? text.length;
    return { text: text.slice(start, end), hits: groups[i].map((h) => ({ ...h, start: h.start - start, end: h.end - start })) };
  });
}

const apart = (a: string, b: string) => Math.abs(Number(a.slice(0, 2)) * 60 + Number(a.slice(3)) - Number(b.slice(0, 2)) * 60 - Number(b.slice(3)));

/** Gives food its meal: "9am idli, 1pm thali", "lunch biryani, evening chai". Times of training are left to it. */
function mealtimes(pieces: FoodPiece[], notes: string[]): FoodPiece[] {
  const out: FoodPiece[] = [];
  let run: FoodPiece[] = [];
  const flush = () => {
    const done: FoodPiece[] = spread(run, 'at', MEALTIME, readAt);
    const times = new Set(done.flatMap((p) => (p.at?.time ? [p.at] : [])));
    const [only] = times;
    if (times.size === 1 && !/breakfast|brunch|lunch|dinner|supper|snack/.test(only.typed) && done.some((p) => findFoods(p.text).length)) notes.push(`I put it under ${only.slot.toLowerCase()}, from ${quote(only.typed)}.`);
    out.push(...done);
    run = [];
  };
  for (const p of pieces) {
    if (findExercises(p.text).length) {
      flush();
      out.push(...(spread([p], 'at', SLOT, (m) => ({ slot: SLOTS[m[1]], typed: m[0] })) as FoodPiece[]));
    } else run.push(p);
  }
  flush();
  return out;
}

function read(text: string, loose: boolean): ParseResult {
  const out: ParseResult = { foods: [], exercises: [], meals: [], workouts: [], unknown: [], notes: [], questions: [] };
  let body = '';
  for (const s of sentences(text)) {
    if (!loose && isQuestion(s)) out.questions.push(s.trim());
    else body += (loose ? s : doneOnly(s, out.notes)).replace(/[?!]+\s*$/, '. ');
  }
  const training = readyTraining(tidyFood(normalize(readyFood(body)), out.notes, loose).replace(/\b(?:last|this|past)\s+week(?:end)?\b|\bthe other day\b/g, (m) => {
    out.notes.push(`I can’t tell which day ${quote(m)} was, so say the day, such as “that was yesterday”.`);
    return ' ';
  }), out.notes);
  const clean = joinCounts(training.text);
  let pieces: FoodPiece[] = gather(cutUp(clean, re(`${SPLIT.source}|\\/(?=[a-z])`)), out.notes, (s) => findExercises(s).length > 0);
  pieces = spread(pieces, 'when', WHEN, readWhen);
  pieces = mealtimes(pieces, out.notes);

  const foods: { item: FoodItem; piece: FoodPiece }[] = [];
  const drafts: Draft[] = [];
  const sessions: Draft[] = [];
  let open: Draft | null = null;
  // Sets told before their exercise: "worked up 60x5, 100x5, 140x3 on squat".
  let early: { typed: string; groups: SetsSaid[] }[] = [];
  const dropEarly = () => {
    for (const x of early) {
      if (/[a-wyz]{4,}/.test(x.typed.replace(/\b(?:reps?|sets?)\b/g, ''))) out.notes.push(`Which exercise was ${quote(x.typed)} for? Say it with the sets, such as “squat ${x.typed}”.`);
      else out.unknown.push(x.typed);
    }
    early = [];
  };
  for (const whole of pieces) {
    if (!loose && NEGATED.test(whole.text) && (namesIn(whole.text).some((h) => h.start > whole.text.search(NEGATED)) || sessionIn(whole.text.slice(whole.text.search(NEGATED)), training))) {
      const at = whole.text.search(NEGATED);
      // "No cardio but did bench 3x8": only the first part didn't happen.
      const but = whole.text.slice(at).search(/\bbut\b/);
      const denied = but > 0 && namesIn(whole.text.slice(at, at + but)).length ? whole.text.slice(at, at + but) : whole.text.slice(at);
      out.notes.push(`I didn’t log ${quote(restoreSession(denied, training))}, because you said it didn’t happen.`);
      whole.text = `${whole.text.slice(0, at)}${whole.text.slice(at + denied.length).replace(/^but\b/, ' ')}`;
    }
    const them = loose ? -1 : whole.text.search(NOT_ME);
    if (them >= 0) {
      out.notes.push(`I didn’t log ${quote(whole.text.slice(them))}, because it wasn’t you.`);
      whole.text = whole.text.slice(0, them);
      open = null;
      if (!whole.text.trim()) continue;
    }
    if (whole.spelledOut) continue;
    if (!findExercises(whole.text).length) {
      const own = ownFigures(whole.text, out, !!whole.at);
      if (own.item) foods.push({ item: own.item, piece: whole });
      whole.text = oddDishes(own.text, out);
      if (!whole.text.trim()) continue;
    }
    // "Last set 6 reps" changes the sets before it, unless each set is being listed.
    const last = oneSet(whole.text);
    let change: string | null = null;
    if (last.set && !namesIn(last.change).length) {
      whole.text = last.text;
      change = last.change;
    }
    for (const part of whole.text.trim() || change === null ? cutByName(whole.text) : []) {
      const piece = { ...whole, text: part.text.replace(/:(?!\d)/g, ' ') };
      const [first] = part.hits;
      const session = sessionIn(piece.text, training);
      if (session) {
        const rest = withoutSession(piece.text);
        const g = readSets(rest, false);
        if (first || (hasReps(g) && !g.timed && (g.left || open))) {
          // Only says where or which day: the exercises follow.
          for (const h of part.hits) [h.start, h.end] = [h.start, h.end].map((i) => withoutSession(piece.text.slice(0, i)).length);
          piece.text = rest;
        } else {
          open = { name: session.name, groups: [], acts: [readActivity(rest)], piece };
          sessions.push(open);
          continue;
        }
      }
      let named = piece.text;
      for (const h of [...part.hits].reverse()) named = `${named.slice(0, h.start)}|${named.slice(h.end)}`;
      if (first?.of.food) {
        dropEarly();
        open = null;
        const plural = part.hits.some((h) => /s$/.test(part.text.slice(h.start, h.end)));
        const item = readFood(named, piece.text, first.of.food, out, { ...whole, plural });
        if (item) foods.push({ item, piece });
        continue;
      }
      if (first?.of.ex) {
        let { ex } = first.of;
        let rest = named.replace(/\|/g, ' ');
        // "Row 2 km" is the machine; "rows 3x10" is the lift.
        if (/^rows?$/.test(piece.text.slice(first.start, first.end)) && !/\d\s*x\s*\d+(?!\d|\s*(?:k|kms?|m|mins?)\b)|\b(?:reps?|sets?)\b/.test(rest) && /\d\s*(?:k|kms?|m|met(?:er|re)s?|mins?|minutes?|hours?|hrs?)\b/.test(rest)) ex = exerciseByName('Rowing')!;
        if (plainSquats(ex, piece.text.slice(0, first.start), piece.text.slice(first.end))) {
          ex = exerciseByName('Bodyweight Squat')!;
          out.notes.push('I read squats without a weight as bodyweight squats.');
        }
        rest = pairOfDumbbells(ex, rest, out.notes);
        const version = countedAs(ex, rest) ?? withDumbbells(ex, rest);
        if (version) ({ ex, text: rest } = version);
        const timed = ex.kind === 'activity' || ex.kind === 'flow';
        const groups = timed ? [] : readGroups(tidySets(rest, ex, out.notes), ex.kind === 'hold');
        if (!timed && early.length && /\d/.test(piece.text.slice(0, first.start))) {
          groups.unshift(...early.flatMap((x) => x.groups));
          early = [];
        }
        dropEarly();
        open = { ex, name: ex.name, groups, piece, typed: piece.text, ...(timed && { acts: [readActivity(rest, ex)] }) };
        drafts.push(open);
        continue;
      }
      if (hurts(piece.text) && !/\d/.test(piece.text)) {
        out.notes.push(`I didn’t store ${quote(piece.text)}. If it lasts more than a few days, see a doctor or physiotherapist.`);
        continue;
      }
      if (open?.acts) {
        const g = readActivity(piece.text, open.ex);
        const prev = open.acts.at(-1)!;
        // "Basketball with Rahul 45 mins": the time is what was missing.
        const missing = !prev.secs && !prev.km && !!(g.secs || g.km) && !NOT_TRAINING.test(piece.text) && g.left.split(' ').length <= 2;
        const another = /^(?:Warm-up|Cool-down|Cardio)$/.test(open.name) && !!g.km && !!(prev.km || prev.secs);
        if (!another && (g.secs || g.km || g.sets || g.bare.length || g.extra.length || g.laps) && (!g.left || missing)) {
          if ((piece.when?.date ?? dayKey()) !== (open.piece.when?.date ?? dayKey())) {
            // "5k yesterday and 3k this morning" are two days.
            open = { ...open, acts: [g], piece, typed: piece.text };
            drafts.push(open);
          } else if (!followActivity(prev, g)) open.acts.push(g);
          continue;
        }
      }
      const walked = piece.text.match(/\b(\d+(?:\.\d+)?)\s*(k)?\s*steps\b/);
      if (walked) {
        out.notes.push(`I didn’t log ${quote(walked[0])}, because steps come from your connected health source.`);
        continue;
      }
      // "8k in 47:30": nothing else is told as a distance and a time to the second.
      const course = readActivity(piece.text);
      if (course.km && course.km >= 0.1 && !namedIn(course.left.replace(/\b(?:race|parkrun|track|strides?|repeats?)\b/g, '')) && (!open || open.acts)) {
        dropEarly();
        open = { ex: exerciseByName('Run'), name: 'Run', groups: [], acts: [course], piece, typed: piece.text, guess: true };
        drafts.push(open);
        continue;
      }
      const tidied = tidySets(pairOfDumbbells(open?.ex, piece.text, out.notes), open?.ex, out.notes);
      if (open && !tidied.trim()) continue;
      const groups = readGroups(tidied, open?.ex?.kind === 'hold');
      const [g] = groups;
      const told = hasReps(g) || !!g.sets || !!g.kgs || !!g.bare.length || !!g.extra.length;
      // Talk around the sets ("worked up", "backoffs", "felt strong") is never an exercise.
      const names = namedIn(groups.map((x) => x.left).join(' ').replace(/\d\S*/g, ' '));
      if (open && !open.acts && told && !names) {
        const version = open.ex && withDumbbells(open.ex, piece.text)?.ex;
        if (version) [open.ex, open.name] = [version, version.name];
        for (const x of groups) follow(open, { ...x, left: /\d/.test(x.left) ? x.left : '' });
        continue;
      }
      if (/\bwater\b/.test(piece.text)) {
        out.notes.push('I haven’t logged that water. To add some, say “a glass of water”.');
        open = null;
        continue;
      }
      if (hasReps(g) && !g.timed && !names) {
        early.push({ typed: piece.text.replace(/\//g, ', ').trim(), groups });
        open = null;
        continue;
      }
      dropEarly();
      // An exercise that isn't in the library keeps the name it was given.
      const name = g.left.replace(/^(?:played|playing|practi[cs]ed)\s+/, '').replace(/\s+class$/, '').replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
      if ((hasReps(g) || (g.sets && g.kgs)) && name && name.split(' ').length <= 4 && !NOT_TRAINING.test(piece.text)) {
        if (!g.timed && VAGUE.test(name)) {
          out.notes.push(`Which exercise was ${quote(piece.text)}? Say its name, such as “chest press 3x10 at 40”.`);
          open = null;
          continue;
        }
        const near = exerciseByName(SHORT_FOR[name] ?? '') ?? nearExercise(name);
        if (near) out.notes.push(`I read ${quote(name)} as ${near.name}.`);
        else if (!g.timed) out.notes.push(`${quote(name)} isn’t in my exercise list, so it’s logged under that name and won’t count toward a muscle.`);
        open = near ? { ex: near, name: near.name, groups: groups.map((x) => ({ ...x, left: '' })), piece } : { name: name.replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase()), groups: [{ ...g, left: /\d/.test(g.left) ? g.left.replace(/[a-z'-]+/g, ' ').trim() : '' }], piece };
        drafts.push(open);
        continue;
      }
      open = null;
      if (said(piece.text).length) out.unknown.push(restoreSession(piece.text, training).replace(/\s+/g, ' ').replace(/\//g, ', ').trim());
    }
    if (change !== null) {
      const g = readSets(tidySets(change, open?.ex, out.notes), open?.ex?.kind === 'hold');
      const counted = open?.groups.some((x) => settle(x, open!.ex).count !== undefined);
      if (!open || open.acts) out.unknown.push(`${last.set} set ${change}`.trim());
      else if (counted) (open.edits ??= []).push({ set: last.set!, said: g });
      else follow(open, g);
    }
  }
  dropEarly();
  if (training.superset) shareSets(drafts, out.notes);

  for (const { item, piece } of foods) {
    const date = piece.when?.date;
    const slot = piece.at?.slot ?? piece.when?.hint;
    const time = piece.at?.time;
    out.foods.push(item);
    const meal = out.meals.find((m) => (m.date ?? dayKey()) === (date ?? dayKey()) && m.slot === slot && (!time || !m.time || apart(time, m.time) < 60));
    if (meal) meal.items.push(item);
    else out.meals.push({ date, slot, ...(time ? { time } : {}), items: [item] });
  }
  const others = drafts.filter((d) => !/^(?:Cardio|Warm-up|Cool-down)$/.test(d.name));
  const whole = sessions.find((d) => d.name !== 'Workout') ?? sessions[0];
  if (whole) {
    const acts = sessions.flatMap((d) => d.acts!);
    const act = acts.find((a) => a.secs) ?? acts[0];
    if (!drafts.length) drafts.push({ ...whole, acts: [act], ask: true });
    else if (act.secs) out.notes.push(`I didn’t add ${minutesText(act.secs / 60)} for the whole session, because its exercises are logged.`);
  }
  for (const d of drafts) {
    // "Cardio: ran 5 km": the heading isn't a second activity.
    if (others.length && !others.includes(d) && d.acts?.every((a) => !a.secs && !a.km && !a.bare.length)) continue;
    // "Squat day: bench 3x8" names the day, not a set.
    if (drafts.length > 1 && /\bday\b/.test(d.typed ?? '') && !d.acts && !/\d/.test(d.typed ?? '') && d.groups.every((g) => !hasReps(g) && !g.bare.length)) continue;
    if (d.guess) {
      const [a] = d.acts!;
      const runners = /\b(?:track|strides?|intervals?|tempo|race|repeats?)\b/.test(d.typed!);
      const kmh = a.secs ? (a.km! * (a.each ? 1 : a.sets ?? 1)) / (a.secs / 3600) : 0;
      if (a.secs ? kmh < 7 : !runners) {
        out.notes.push(`What was the ${quote(d.typed!)}? Say it with the activity, such as “ran 5 km in 30 min”.`);
        continue;
      }
      out.notes.push(`I logged ${quote(d.typed!)} as a run. If it wasn’t one, say what it was.`);
    }
    const e = d.ask ? finishSession(d.name, d.acts![0], out.notes) : finish(d, out.notes);
    if (!e) continue;
    const date = d.piece.when?.date;
    out.exercises.push(e);
    const day = out.workouts.find((w) => (w.date ?? dayKey()) === (date ?? dayKey()));
    if (day) day.exercises.push(e);
    else out.workouts.push({ date, exercises: [e] });
  }
  // Small talk around a workout has nothing in it to log.
  if (out.exercises.length) out.unknown = out.unknown.filter((u) => /\d/.test(u) || namedIn(u));
  // "I ate moussaka" is quoted back as "moussaka".
  out.unknown = out.unknown.map((u) => u.replace(/^(?:(?:i|i've|we|had|have|ate|eaten|then|and|also|was|is|it|did|some|the|an?)\s+)+(?=\S)/, ''));
  if (out.foods.length || out.exercises.length) out.unknown = out.unknown.filter((u) => !smallTalk(u));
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
