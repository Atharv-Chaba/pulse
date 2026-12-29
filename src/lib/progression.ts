// Turns logged sets into the next session's targets (double progression), and spots
// improvements and stalls. Every logged set makes the next recommendation sharper.
import { fromKey } from './dates';
import { exerciseByName } from './exercises';
import { e1rm } from './parse';
import type { PlanExercise } from './plan';
import type { State, WorkoutSet } from '@/store/types';

export type Session = { date: string; at: number; sets: WorkoutSet[] };

/** Completed sets of one exercise per session, newest first. */
export function history(s: State, name: string): Session[] {
  return s.workouts
    .map((w) => ({ date: w.date, at: w.finishedAt ?? 0, sets: w.exercises.filter((e) => e.name === name).flatMap((e) => e.sets.filter((x) => x.done)) }))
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
  const h = history(s, plan.name);
  const base = { sets: plan.sets };

  if (ex?.kind === 'flow') return { ...base, kg: 0, reps: hi, note: '' };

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
  return history(s, name)
    .map((x) => ({ date: x.date, e1rm: Math.max(...x.sets.map((y) => (y.kg ? e1rm(y.kg, y.reps) : 0))) }))
    .filter((x) => x.e1rm > 0)
    .reverse();
}

/** Changes worth telling the user about after they log an exercise. */
export function compareToLast(s: State, name: string, sets: WorkoutSet[]) {
  const prev = history(s, name)[0];
  if (!prev) return `First time logging ${name}.`;
  const nowBest = Math.max(...sets.map((x) => (x.kg ? e1rm(x.kg, x.reps) : x.reps)));
  const thenBest = Math.max(...prev.sets.map((x) => (x.kg ? e1rm(x.kg, x.reps) : x.reps)));
  const when = fromKey(prev.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  if (nowBest > thenBest * 1.005) return `${name}: up from last time (${when}).`;
  if (nowBest < thenBest * 0.95) return `${name}: below last time; fine if you’re tired, watch sleep and food.`;
  return `${name}: matched last time.`;
}
