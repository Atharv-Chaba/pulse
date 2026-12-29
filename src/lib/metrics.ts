// The health metrics Pulse tracks: how each is read from the day's totals, formatted,
// charted and explained. The health screens are generated from this table.
import { addDays, dayKey, fmtMinutes, fmtNum } from './dates';
import type { SourceId } from './science';
import type { IconName } from '@/components/icon';
import type { DayHealth, State } from '@/store/types';
import { colors } from '@/theme/tokens';

export const METRIC_KEYS = ['steps', 'energy', 'sleep', 'heart', 'hrv', 'weight'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export type Metric = {
  key: MetricKey;
  title: string;
  icon: IconName;
  color: string;
  /** Bars for amounts that start at zero; a line for readings that move around a baseline. */
  chart: 'bar' | 'line';
  /** Adds up through the day, so today is unfinished and stays out of averages. */
  cumulative: boolean;
  format: (v: number) => string;
  /** Short axis tick. */
  tick: (v: number) => string;
  /** Tick spacing the axis snaps to. */
  step: number;
  goal?: (s: State) => { value: number; label: string };
  /** Which direction is an improvement; null when it depends on the person. */
  better: 'up' | 'down' | null;
  about: string;
  source?: SourceId;
};

const compact = (v: number) => (v >= 10000 ? `${Math.round(v / 1000)}K` : fmtNum(v));

export const METRICS: Record<MetricKey, Metric> = {
  steps: {
    key: 'steps', title: 'Steps', icon: 'steps', color: colors.accent, chart: 'bar', cumulative: true, step: 2500,
    format: fmtNum, tick: compact, better: 'up',
    goal: (s) => ({ value: s.goals.steps, label: `Goal ${fmtNum(s.goals.steps)}` }),
    about: 'Every walk counts, not only workouts. For most adults the benefit keeps rising up to about 8,000–10,000 steps a day.',
    source: 'steps',
  },
  energy: {
    key: 'energy', title: 'Active energy', icon: 'flame', color: colors.calories, chart: 'bar', cumulative: true, step: 200,
    format: (v) => `${fmtNum(v)} kcal`, tick: compact, better: 'up',
    about: 'Calories burned by moving, on top of what your body uses at rest. Watches estimate this, so follow the trend more than any single day.',
  },
  sleep: {
    key: 'sleep', title: 'Sleep', icon: 'moon', color: colors.sleep, chart: 'bar', cumulative: false, step: 120,
    format: (v) => fmtMinutes(Math.round(v)), tick: (v) => `${Math.round(v / 60)}h`, better: 'up',
    goal: () => ({ value: 420, label: 'Minimum 7h' }),
    about: 'Adults need 7–9 hours. Last night’s sleep is half of your readiness score.',
    source: 'sleep',
  },
  heart: {
    key: 'heart', title: 'Resting heart rate', icon: 'heart', color: colors.fat, chart: 'line', cumulative: false, step: 5,
    format: (v) => `${Math.round(v)} bpm`, tick: (v) => String(Math.round(v)), better: 'down',
    about: 'It tends to fall as you get fitter. Several days above your normal can follow hard training, poor sleep, alcohol or illness.',
  },
  hrv: {
    key: 'hrv', title: 'Heart rate variability', icon: 'pulse', color: colors.good, chart: 'line', cumulative: false, step: 10,
    format: (v) => `${Math.round(v)} ms`, tick: (v) => String(Math.round(v)), better: 'up',
    about: 'The variation between heartbeats. Normal differs a lot between people, so Pulse only compares you with your own average.',
  },
  weight: {
    key: 'weight', title: 'Weight', icon: 'scale', color: colors.protein, chart: 'line', cumulative: false, step: 1,
    format: (v) => `${v.toFixed(1)} kg`, tick: (v) => v.toFixed(0), better: null,
    about: 'Water and food move it by a kilo or more from one day to the next. The average over a week shows the real direction.',
  },
};

export const isMetric = (k: unknown): k is MetricKey => METRIC_KEYS.includes(k as MetricKey);

const FIELD: Record<Exclude<MetricKey, 'weight'>, (d: DayHealth) => number> = {
  steps: (d) => d.steps,
  energy: (d) => d.activeKcal,
  sleep: (d) => d.sleepMin,
  heart: (d) => d.restingHr,
  hrv: (d) => d.hrv,
};

export type Point = { date: string; value: number | null };

/** One point per day ending at `end`; null where nothing was recorded (sources report 0). */
export function series(s: State, key: MetricKey, days: number, end = dayKey()): Point[] {
  const weights = key === 'weight' ? new Map(s.weights.map((w) => [w.date, w.kg])) : null;
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(end, i - days + 1);
    const day = s.health[date];
    const raw = weights ? weights.get(date) : key !== 'weight' && day ? FIELD[key](day) : undefined;
    return { date, value: raw ? raw : null };
  });
}

export function mean(points: Point[]): number | null {
  const v = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export type Summary = {
  points: Point[];
  average: number | null;
  /** Change against the period of the same length before this one; null without enough data. */
  change: number | null;
  high: Point | null;
  low: Point | null;
  goalDays: { hit: number; of: number } | null;
};

export function summarize(s: State, key: MetricKey, days: number, today = dayKey()): Summary {
  const m = METRICS[key];
  const points = series(s, key, days, today);
  const complete = m.cumulative ? points.filter((p) => p.date !== today) : points;
  const recorded = complete.filter((p): p is { date: string; value: number } => p.value !== null);
  const before = series(s, key, days, addDays(today, -days));
  const average = mean(complete);
  const previous = mean(before);
  // Half the earlier period must be recorded for the comparison to mean anything.
  const comparable = before.filter((p) => p.value !== null).length >= days / 2;
  const sorted = [...recorded].sort((a, b) => a.value - b.value);
  const goal = m.goal?.(s).value;
  return {
    points,
    average,
    change: average !== null && previous !== null && comparable ? average - previous : null,
    high: sorted.at(-1) ?? null,
    low: sorted[0] ?? null,
    goalDays: goal && recorded.length ? { hit: recorded.filter((p) => p.value >= goal).length, of: recorded.length } : null,
  };
}

/** One plain sentence on what the last week shows. */
export function takeaway(s: State, key: MetricKey, today = dayKey()): string {
  const m = METRICS[key];
  const week = summarize(s, key, 7, today);
  if (week.average === null) return 'Nothing recorded this week.';
  const usual = mean(series(s, key, 28, addDays(today, -7)));

  if (key === 'steps' && week.goalDays) {
    const { hit, of } = week.goalDays;
    const short = s.goals.steps - week.average;
    return short > 0
      ? `You reached your goal on ${hit} of ${of} days. A ${Math.max(5, Math.round(short / 100 / 5) * 5)}-minute walk each day would close the gap.`
      : `You reached your goal on ${hit} of ${of} days, and your average is above it.`;
  }
  if (key === 'sleep' && week.goalDays) {
    const under = week.goalDays.of - week.goalDays.hit;
    return under
      ? `${under} of ${week.goalDays.of} nights were under 7 hours. Try going to bed ${week.average < 390 ? '45' : '20'} minutes earlier.`
      : `Every night was 7 hours or more. That is enough for recovery.`;
  }
  if (usual === null) return `Averaging ${m.format(week.average)}. Pulse needs a few more weeks to know your normal.`;

  const diff = week.average - usual;
  if (key === 'heart') {
    if (diff >= 4) return `${Math.round(diff)} bpm above your normal of ${m.format(usual)}. Consider an easier day.`;
    return diff <= -2 ? `${Math.round(-diff)} bpm below your normal of ${m.format(usual)}, a sign of improving fitness.` : `Steady, close to your normal of ${m.format(usual)}.`;
  }
  if (key === 'hrv') {
    const pct = Math.round((diff / usual) * 100);
    if (pct <= -10) return `${-pct}% below your normal of ${m.format(usual)}. Your body may still be recovering.`;
    return pct >= 10 ? `${pct}% above your normal of ${m.format(usual)}. You are recovering well.` : `Steady, close to your normal of ${m.format(usual)}.`;
  }
  if (key === 'weight') {
    return Math.abs(diff) < 0.3 ? `Holding steady around ${m.format(week.average)}.` : `${diff < 0 ? 'Down' : 'Up'} ${Math.abs(diff).toFixed(1)} kg on the four weeks before.`;
  }
  const pct = Math.round((diff / usual) * 100);
  return Math.abs(pct) < 5 ? `In line with your usual ${m.format(usual)} a day.` : `${Math.abs(pct)}% ${pct > 0 ? 'above' : 'below'} your usual ${m.format(usual)} a day.`;
}
