// Reads daily totals from the Google Health API for one user (Fitbit / Pixel Watch).
import { healthGet, healthPost, HealthApiError } from './google';

type CivilDate = { year: number; month: number; day: number };
type Rollup = {
  civilStartTime?: { date?: CivilDate };
  steps?: { countSum?: string };
  totalCalories?: { kcalSum?: number };
  activeEnergyBurned?: { kcalSum?: number };
  weight?: { weightGramsAvg?: number };
};
type SleepPoint = {
  sleep?: {
    interval?: { endTime?: string; endUtcOffset?: string };
    summary?: { minutesAsleep?: string };
    metadata?: { main?: boolean };
    mainSleep?: boolean;
  };
};
type DailyPoint = {
  dailyRestingHeartRate?: { date?: CivilDate; beatsPerMinute?: string };
  dailyHeartRateVariability?: { date?: CivilDate; averageHeartRateVariabilityMilliseconds?: number };
};

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d?: CivilDate) => (d ? `${d.year}-${pad(d.month)}-${pad(d.day)}` : '');
const civil = (key: string): CivilDate => {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
};
export function addDays(key: string, n: number) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const midnight = (key: string) => ({ date: civil(key), time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } });

async function dailyRollUp(token: string, type: string, from: string, toExclusive: string) {
  const res = await healthPost<{ rollupDataPoints?: Rollup[] }>(token, `users/me/dataTypes/${type}/dataPoints:dailyRollUp`, {
    range: { start: midnight(from), end: midnight(toExclusive) },
    windowSizeDays: 1,
    pageSize: 90,
  });
  return res.rollupDataPoints ?? [];
}

async function listAll<T>(token: string, type: string, filter: string, pageSize: number) {
  const out: T[] = [];
  let pageToken = '';
  for (let i = 0; i < 10; i++) {
    const params: Record<string, string> = { filter, pageSize: String(pageSize) };
    if (pageToken) params.pageToken = pageToken;
    const res = await healthGet<{ dataPoints?: T[]; nextPageToken?: string }>(token, `users/me/dataTypes/${type}/dataPoints`, params);
    out.push(...(res.dataPoints ?? []));
    pageToken = res.nextPageToken ?? '';
    if (!pageToken) break;
  }
  return out;
}

/** Local calendar date a sleep session ended on (uses the recorded UTC offset, e.g. "19800s"). */
function sleepEndDay(p: SleepPoint) {
  const end = p.sleep?.interval?.endTime;
  if (!end) return '';
  const offsetSec = parseInt(p.sleep?.interval?.endUtcOffset ?? '0', 10) || 0;
  return new Date(new Date(end).getTime() + offsetSec * 1000).toISOString().slice(0, 10);
}

export class NotLinked extends Error {}

/** Daily totals for [from, to] inclusive (max 14 days) plus 90 days of weigh-ins. */
export async function readGoogleDays(token: string, from: string, to: string) {
  const toExclusive = addDays(to, 1);
  const dateRange = (field: string) => `${field} >= "${from}" AND ${field} < "${toExclusive}"`;
  // Each metric is independent: one failing (e.g. no HRV on this device) shouldn't drop the rest.
  const [steps, total, active, weight, rhr, hrv, sleep] = await Promise.allSettled([
    dailyRollUp(token, 'steps', from, toExclusive),
    dailyRollUp(token, 'total-calories', from, toExclusive),
    dailyRollUp(token, 'active-energy-burned', from, toExclusive),
    dailyRollUp(token, 'weight', addDays(toExclusive, -90), toExclusive),
    listAll<DailyPoint>(token, 'daily-resting-heart-rate', dateRange('dailyRestingHeartRate.date'), 90),
    listAll<DailyPoint>(token, 'daily-heart-rate-variability', dateRange('dailyHeartRateVariability.date'), 90),
    listAll<SleepPoint>(token, 'sleep', dateRange('sleep.interval.civil_end_time'), 25),
  ]);

  const warnings: string[] = [];
  const ok = <T,>(r: PromiseSettledResult<T[]>, name: string): T[] => {
    if (r.status === 'fulfilled') return r.value;
    const err = r.reason;
    warnings.push(`${name}: ${err instanceof HealthApiError ? `${err.status} ${err.body.slice(0, 200)}` : String(err)}`);
    return [];
  };

  const linked = [steps, total, active, rhr, hrv, sleep].find(
    (r) => r.status === 'rejected' && r.reason instanceof HealthApiError && r.reason.body.includes('ACCOUNT_NOT_LINKED')
  );
  if (linked) throw new NotLinked('Google Health profile not linked');

  const days: Record<string, { date: string; steps: number; activeKcal: number; restingKcal: number; sleepMin: number; hrv: number; restingHr: number }> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days[d] = { date: d, steps: 0, activeKcal: 0, restingKcal: 0, sleepMin: 0, hrv: 0, restingHr: 0 };
  }
  const totals: Record<string, number> = {};

  for (const p of ok(steps, 'steps')) {
    const d = days[keyOf(p.civilStartTime?.date)];
    if (d) d.steps = Number(p.steps?.countSum ?? 0);
  }
  for (const p of ok(active, 'active-energy-burned')) {
    const d = days[keyOf(p.civilStartTime?.date)];
    if (d) d.activeKcal = Math.round(p.activeEnergyBurned?.kcalSum ?? 0);
  }
  for (const p of ok(total, 'total-calories')) totals[keyOf(p.civilStartTime?.date)] = p.totalCalories?.kcalSum ?? 0;
  for (const d of Object.values(days)) d.restingKcal = Math.max(0, Math.round((totals[d.date] ?? 0) - d.activeKcal));

  for (const p of ok(rhr, 'daily-resting-heart-rate')) {
    const d = days[keyOf(p.dailyRestingHeartRate?.date)];
    if (d) d.restingHr = Number(p.dailyRestingHeartRate?.beatsPerMinute ?? 0);
  }
  for (const p of ok(hrv, 'daily-heart-rate-variability')) {
    const d = days[keyOf(p.dailyHeartRateVariability?.date)];
    if (d) d.hrv = Math.round(p.dailyHeartRateVariability?.averageHeartRateVariabilityMilliseconds ?? 0);
  }

  // Sleep: count the main sleep of each night; with no session flagged as main, add them all.
  const sleepPoints = ok(sleep, 'sleep');
  const byDay: Record<string, SleepPoint[]> = {};
  for (const p of sleepPoints) (byDay[sleepEndDay(p)] ??= []).push(p);
  for (const [day, points] of Object.entries(byDay)) {
    const d = days[day];
    if (!d) continue;
    const main = points.filter((p) => p.sleep?.metadata?.main || p.sleep?.mainSleep);
    d.sleepMin = (main.length ? main : points).reduce((m, p) => m + Number(p.sleep?.summary?.minutesAsleep ?? 0), 0);
  }

  const weights = ok(weight, 'weight')
    .filter((p) => p.weight?.weightGramsAvg)
    .map((p) => ({ date: keyOf(p.civilStartTime?.date), kg: Math.round((p.weight!.weightGramsAvg! / 1000) * 10) / 10 }));

  return { days: Object.values(days), weights, warnings };
}
