// This week's training per muscle against the weekly set target. Sets count toward an
// exercise's main muscle, the same way the plan and Coach's review count them.
import { isActivity } from './activities';
import { addDays, dayKey } from './dates';
import { exerciseByName, Muscle } from './exercises';
import { weeklySetTarget } from './science';
import type { State } from '@/store/types';

export const MUSCLES: readonly Muscle[] = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'core', 'glutes', 'quads', 'hamstrings', 'calves'];

export const muscleName = (m: Muscle) => m[0].toUpperCase() + m.slice(1);

export type LoadStatus = 'none' | 'under' | 'on' | 'over';
export type MuscleRow = { muscle: Muscle; sets: number; status: LoadStatus; /** Share of the target's low end, 0–1. */ level: number };
export type MuscleLoad = { target: [number, number]; rows: MuscleRow[]; reached: number };

export const STATUS_LABEL: Record<LoadStatus, string> = { none: 'Not trained', under: 'Below target', on: 'On target', over: 'Above target' };

/** Weekly set range for the user's goal; beginners grow on less, so their range starts lower. */
export function setTarget(s: State): [number, number] {
  const [low, high] = weeklySetTarget(s.profile?.goal ?? 'build_muscle');
  return [s.profile?.experience === 'beginner' ? low - 2 : low, high];
}

/** Finished sets per muscle over the last seven days, today included. */
export function weeklySets(s: State, today = dayKey()): Record<Muscle, number> {
  const sets = Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Record<Muscle, number>;
  const from = addDays(today, -7);
  for (const w of s.workouts) {
    if (w.date <= from || w.date > today) continue;
    for (const e of w.exercises) {
      // Minutes of yoga or sport aren't sets for a muscle.
      const m = isActivity(e) ? undefined : exerciseByName(e.name)?.muscles[0];
      if (m) sets[m] += e.sets.filter((x) => x.done).length;
    }
  }
  return sets;
}

export function muscleLoad(s: State, today = dayKey()): MuscleLoad {
  const target = setTarget(s);
  const sets = weeklySets(s, today);
  const rows = MUSCLES.map((muscle): MuscleRow => {
    const n = sets[muscle];
    const status = !n ? 'none' : n < target[0] ? 'under' : n <= target[1] ? 'on' : 'over';
    return { muscle, sets: n, status, level: Math.min(1, n / target[0]) };
  });
  return { target, rows, reached: rows.filter((r) => r.sets >= target[0]).length };
}
