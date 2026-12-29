// Turns logged sets into the next session's targets (double progression), and spots
// improvements and stalls. Every logged set makes the next recommendation sharper.
import { BURN_NOTE, bodyWeight, burnOf, burnText, isActivity, kmText, minutesText, paceText } from './activities';
import { fromKey } from './dates';
import { exerciseByName, unitOf } from './exercises';
import { e1rm } from './parse';
import type { PlanExercise } from './plan';
import type { State, WorkoutExercise, WorkoutSet } from '@/store/types';

export type Session = { date: string; at: number; sets: WorkoutSet[] };

/** Completed sets of one exercise per session, newest first. With a unit, only the sets told in it. */
export function history(s: State, name: string, unit?: WorkoutExercise['unit']): Session[] {
  const usual = unitOf(exerciseByName(name));
  return s.workouts
    .map((w) => ({ date: w.date, at: w.finishedAt ?? 0, sets: w.exercises.filter((e) => e.name === name && (!unit || (e.unit ?? usual) === unit)).flatMap((e) => e.sets.filter((x) => x.done)) }))
    .filter((x) => x.sets.length)
    .sort((a, b) => b.at - a.at);
}

export type Recommendation = { kg: number; reps: number; sets: number; note: string; switchTo?: string };

const round = (n: number, to: number) => Math.round(n / to) * to;

function increment(name: string, kg: number) {
  const ex = exerciseByName(name);
  if (/dumbbell|db |lateral|curl|extension/i.test(name)) return 2;
  if (ex?.lower) return kg >= 60 ? 5 : 2.5;
  return 2.5;
}

const best = (sets: WorkoutSet[]) => sets.reduce((m, x) => Math.max(m, x.reps), 0);

export function recommend(s: State, plan: PlanExercise): Recommendation {
  const ex = exerciseByName(plan.name);
  const [lo, hi] = plan.reps;
  const h = history(s, plan.name, plan.unit);
  const base = { sets: plan.sets };

  // Minutes and km have no rep range to climb.
  if (isActivity(plan) || (plan.unit === 'sec' && ex?.kind !== 'hold')) return { ...base, kg: 0, reps: hi, note: '' };

  if (!h.length) {
    if (ex?.kind === 'load' || (!ex && plan.kg)) {
      return { ...base, kg: plan.kg ?? 0, reps: lo, note: 'First time: choose a weight you could lift for 2–3 more reps.' };
    }
    if (ex?.kind === 'hold') return { ...base, kg: 0, reps: lo, note: `Hold ${lo}s with good form.` };
    return { ...base, kg: 0, reps: lo, note: `Aim for ${lo}–${hi} clean reps.` };
  }

  const last = h[0].sets;
  const unitWord = ex?.kind === 'hold' ? 's' : ' reps';

  if (ex?.kind === 'hold') {
    const all = last.every((x) => x.reps >= hi);
    const r = all ? hi + 10 : Math.min(hi, best(last) + 5);
    return { ...base, kg: 0, reps: r, note: all ? `Held ${hi}s on every set → ${r}s.` : `Last best ${best(last)}s → try ${r}s.` };
  }

  if (ex?.kind === 'bodyweight' || (!ex && last.every((x) => !x.kg))) {
    const all = last.length >= Math.min(2, plan.sets) && last.every((x) => x.reps >= hi);
    if (all && ex?.next) {
      return { ...base, kg: 0, reps: lo, note: `${hi}+ reps on every set: ready for ${ex.next}.`, switchTo: ex.next };
    }
    if (all) return { ...base, kg: 0, reps: hi + 2, note: `Top of the range → aim for ${hi + 2}, or add a backpack.` };
    const r = Math.min(hi, best(last) + 1);
    return { ...base, kg: 0, reps: r, note: `Last best ${best(last)}${unitWord} → aim for ${r}.` };
  }

  // Weighted: double progression on the heaviest working sets.
  const top = Math.max(...last.map((x) => x.kg));
  const working = last.filter((x) => x.kg === top);
  const hitTop = working.length >= Math.min(2, plan.sets) && working.every((x) => x.reps >= hi);
  const missed = working.some((x) => x.reps < lo);
  const prev = h[1]?.sets.filter((x) => x.kg >= top);
  const missedTwice = missed && !!prev?.length && prev.some((x) => x.reps < lo);

  if (hitTop) {
    const inc = increment(plan.name, top);
    return { ...base, kg: top + inc, reps: lo, note: `${hi} reps on every set at ${top} kg → +${inc} kg.` };
  }
  if (missedTwice) {
    const kg = round(top * 0.9, 2.5);
    return { ...base, kg, reps: lo, note: `Below ${lo} reps twice → reset to ${kg} kg and build back up.` };
  }
  const r = Math.min(hi, best(working) + 1);
  return { ...base, kg: top, reps: r, note: `Stay at ${top} kg, aim for ${r} reps.` };
}

/** Best estimated 1-rep max per session for a weighted exercise, oldest first. */
export function strengthTrend(s: State, name: string) {
  if (isActivity({ name })) return [];
  return history(s, name)
    .map((x) => ({ date: x.date, e1rm: Math.max(...x.sets.map((y) => (y.kg ? e1rm(y.kg, y.reps) : 0))) }))
    .filter((x) => x.e1rm > 0)
    .reverse();
}

/** An activity against the one before: how far or how long, its pace, and roughly what it burned. */
function compareActivity(s: State, name: string, sets: WorkoutSet[], prev: Session | undefined) {
  const sum = (xs: WorkoutSet[], of: (x: WorkoutSet) => number | undefined) => xs.reduce((n, x) => n + (of(x) ?? 0), 0);
  const [km, min] = [sum(sets, (x) => x.km), sum(sets, (x) => x.reps)];
  const pace = paceText(name, sets);
  const known = exerciseByName(name);
  const counted = known?.kind === 'count';
  let then = `First time logging ${name}.`;
  if (prev) {
    const [wasKm, wasMin] = [sum(prev.sets, (x) => x.km), sum(prev.sets, (x) => x.reps)];
    const last = km && wasKm ? kmText(wasKm) : min && wasMin ? (counted ? String(wasMin) : minutesText(wasMin)) : '';
    const more = km && wasKm ? km - wasKm : min - wasMin;
    then = last ? `${name}: ${more > 0 ? `up from ${last} last time` : more < 0 ? `${last} last time` : 'matched last time'}.` : '';
  }
  const kcal = burnOf([{ name, unit: counted ? 'reps' : 'min', sets }], bodyWeight(s));
  return [then, pace && `Your average was ${pace}.`, kcal && `${burnText(kcal)} ${BURN_NOTE}`].filter(Boolean).join(' ');
}

/** Changes worth telling the user about after they log an exercise. */
export function compareToLast(s: State, name: string, sets: WorkoutSet[], unit?: WorkoutExercise['unit']) {
  const prev = history(s, name, unit)[0];
  if (sets[0]?.km || isActivity({ name, unit })) return compareActivity(s, name, sets, prev);
  if (!prev) return `First time logging ${name}.`;
  const nowBest = Math.max(...sets.map((x) => (x.kg ? e1rm(x.kg, x.reps) : x.reps)));
  const thenBest = Math.max(...prev.sets.map((x) => (x.kg ? e1rm(x.kg, x.reps) : x.reps)));
  const when = fromKey(prev.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  if (nowBest > thenBest * 1.005) return `${name}: up from last time (${when}).`;
  if (nowBest < thenBest * 0.95) return `${name}: below last time; fine if you’re tired, watch sleep and food.`;
  return `${name}: matched last time.`;
}
