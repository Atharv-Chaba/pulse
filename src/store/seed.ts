// Sample history so the screens have something to show before health sync exists.
// Settings → "Clear sample data" removes it.
import { addDays, dayKey } from '@/lib/dates';
import type { DayHealth, State, Workout } from './types';

function sets(n: number, kg: number, reps: number) {
  return Array.from({ length: n }, () => ({ kg, reps, done: true }));
}

function wave(i: number) {
  // Deterministic pseudo-noise so sample charts look the same on every launch.
  return Math.sin(i * 1.7) * 0.5 + Math.sin(i * 0.37) * 0.3;
}

const SAMPLE_WEIGH_INS = 91;
const sampleKg = (daysAgo: number) => Math.round((78.2 + daysAgo * 0.033 + wave(daysAgo) * 0.35) * 10) / 10;

/**
 * Drops the sample weigh-ins from a weight history and keeps everything else. They are a fixed
 * run of days, so one that starts the history and matches day for day is the sample.
 * `keepLast` spares its final day, which setup replaces with the person's own weight.
 */
export function withoutSampleWeights(weights: State['weights'], keepLast = false): State['weights'] {
  if (!weights.length) return weights;
  const daysAgo = new Map(Array.from({ length: SAMPLE_WEIGH_INS }, (_, k) => [addDays(weights[0].date, k), SAMPLE_WEIGH_INS - 1 - k]));
  const isSample = (w: State['weights'][number]) => {
    const i = daysAgo.get(w.date);
    return i !== undefined && w.kg === sampleKg(i) && !(keepLast && i === 0);
  };
  return weights.filter(isSample).length < 30 ? weights : weights.filter((w) => !isSample(w));
}

export function seedState({ sample = true }: { sample?: boolean } = {}): State {
  const today = dayKey();
  const at = (daysAgo: number, hour: number) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 0, 0, 0);
    return d.getTime();
  };

  const workouts: Workout[] = [
    {
      id: 'seed-push', date: addDays(today, -7), name: 'Push · Chest & Shoulders', startedAt: at(7, 18), finishedAt: at(7, 19),
      exercises: [
        { name: 'Barbell Bench Press', sets: [...sets(3, 70, 8), { kg: 70, reps: 7, done: true }] },
        { name: 'Incline DB Press', sets: sets(3, 24, 10) },
        { name: 'Overhead Press', sets: sets(3, 40, 9) },
        { name: 'Dips', sets: sets(3, 0, 12) },
      ],
    },
    {
      id: 'seed-pull', date: addDays(today, -5), name: 'Pull · Back & Biceps', startedAt: at(5, 18), finishedAt: at(5, 19),
      exercises: [
        { name: 'Deadlift', sets: sets(3, 117.5, 5) },
        { name: 'Barbell Row', sets: sets(4, 60, 8) },
        { name: 'Lat Pulldown', sets: sets(3, 52.5, 10) },
        { name: 'Biceps Curl', sets: sets(3, 12, 12) },
      ],
    },
    {
      id: 'seed-legs', date: addDays(today, -3), name: 'Legs · Quads & Hamstrings', startedAt: at(3, 18), finishedAt: at(3, 19),
      exercises: [
        { name: 'Back Squat', sets: sets(4, 87.5, 6) },
        { name: 'Romanian Deadlift', sets: sets(2, 80, 8) },
        { name: 'Leg Press', sets: sets(3, 150, 12) },
      ],
    },
  ];

  const health: Record<string, DayHealth> = {};
  for (let i = 0; i < 14; i++) {
    const date = addDays(today, -i);
    health[date] = {
      date,
      steps: i === 0 ? 6812 : Math.round(9000 + wave(i) * 3500),
      restingKcal: 1780,
      activeKcal: i === 0 ? 420 : Math.round(700 + wave(i + 3) * 250),
      sleepMin: Math.round(420 + wave(i + 5) * 45),
      hrv: Math.round(52 + wave(i + 1) * 6),
      restingHr: Math.round(57 - wave(i + 2) * 2),
      source: 'sample',
    };
  }

  const weights = Array.from({ length: SAMPLE_WEIGH_INS }, (_, k) => {
    const i = SAMPLE_WEIGH_INS - 1 - k;
    return { date: addDays(today, -i), kg: sampleKg(i) };
  });

  return {
    accountId: null,
    savedAt: 0,
    healthLink: null,
    profileName: '',
    profile: null,
    program: null,
    goals: { kcal: 2350, protein: 160, carbs: 260, fat: 75, steps: 10000, waterMl: 3000 },
    meals: [],
    workouts: sample ? workouts : [],
    removed: [],
    activeWorkout: null,
    health: sample ? health : {},
    waterMl: {},
    weights: sample ? weights : [],
    chat: [
      {
        id: 'welcome',
        role: 'coach',
        text: 'Hi! Tell me what you ate or how you trained, in your own words. Try “3 eggs and 2 slices of toast”, “bench 4x8 at 70”, “3 sets of 12 push ups” or “plank 60s”. Every set you log sharpens your next targets.',
      },
    ],
  };
}
