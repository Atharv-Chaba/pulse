import { addDays, dayKey } from './dates';
import { dayTotals } from '@/store';
import type { DayHealth, State } from '@/store/types';

/**
 * 0–100 readiness from last night's sleep and HRV relative to the 7-day baseline.
 * Uses sleep alone when the watch doesn't record HRV; null with no sleep data.
 */
export function readiness(s: State, date = dayKey()) {
  const h = s.health[date];
  if (!h || (!h.sleepMin && !h.hrv)) return null;
  const week = Array.from({ length: 7 }, (_, i) => s.health[addDays(date, -i - 1)]).filter((d): d is DayHealth => !!d?.hrv);
  const baseline = week.length ? week.reduce((a, d) => a + d.hrv, 0) / week.length : h.hrv;
  const sleep = h.sleepMin ? Math.min(100, (h.sleepMin / 480) * 100) : null;
  const hrv = h.hrv && baseline ? Math.min(100, (h.hrv / baseline) * 85) : null;
  const parts = [sleep, hrv].filter((x): x is number => x !== null);
  const score = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  const label = score >= 75 ? 'Good to push today' : score >= 55 ? 'Train, keep it moderate' : 'Take a recovery day';
  return { score, label, health: h };
}

export function dailyNudge(s: State, date = dayKey()) {
  const t = dayTotals(s, date);
  const proteinLeft = s.goals.protein - t.protein;
  const hour = new Date().getHours();
  if (!t.kcal) return 'Nothing logged yet today. Tell Coach what you had for breakfast, or snap a photo.';
  if (proteinLeft > 40 && hour >= 12)
    return `You're ${proteinLeft} g short on protein. A 200 g Greek yogurt plus one whey scoop closes most of the gap.`;
  if (t.kcal > s.goals.kcal) return `You're ${t.kcal - s.goals.kcal} kcal over today's target. A walk tonight helps; no need to compensate tomorrow.`;
  return `On track: ${s.goals.kcal - t.kcal} kcal and ${Math.max(0, proteinLeft)} g protein left for today.`;
}
