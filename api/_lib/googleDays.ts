// Reads daily totals from the Google Health API for one user: Fitbit, Pixel Watch, and other
// apps such as Samsung Health whose records the Google Health app uploads from Health Connect.
// Every request uses the default data source family (all-sources), which includes those records.
import { healthGet, healthPost, HealthApiError, ReauthRequired, type ScopeGroup } from './google';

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
    interval?: { startTime?: string; endTime?: string; endUtcOffset?: string; civilEndTime?: { date?: CivilDate } };
    summary?: { minutesAsleep?: string; stagesSummary?: { type?: string; minutes?: string }[] };
    metadata?: { mainSleep?: boolean };
  };
};
type DailyPoint = {
  dailyRestingHeartRate?: { date?: CivilDate; beatsPerMinute?: string };
  dailyHeartRateVariability?: { date?: CivilDate; averageHeartRateVariabilityMilliseconds?: number };
};

export type Metric = 'steps' | 'activeKcal' | 'restingKcal' | 'sleepMin' | 'hrv' | 'restingHr';
/** null: Google has no reading. 0 only when Google reported a zero. */
export type GoogleDay = { date: string } & Record<Metric, number | null>;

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

/** A rounded reading; int64 fields arrive as strings, and an absent field is no reading, not zero. */
function num(v: string | number | undefined): number | null {
  const n = v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}
/** For readings that can't really be zero. */
const positive = (v: string | number | undefined) => num(v) || null;

/** One total per calendar day. Google allows 90 days per request and per page, but 14 for total-calories. */
async function dailyRollUp(token: string, type: string, from: string, toExclusive: string) {
  const res = await healthPost<{ rollupDataPoints?: Rollup[] }>(token, `users/me/dataTypes/${type}/dataPoints:dailyRollUp`, {
    range: { start: midnight(from), end: midnight(toExclusive) },
    windowSizeDays: 1,
    pageSize: type === 'total-calories' ? 14 : 90,
  });
  return res.rollupDataPoints ?? [];
}

/** Data points with overlapping records from several sources merged by Google (`list` would return each copy). */
async function reconcile<T>(token: string, type: string, filter: string, pageSize: number) {
  const out: T[] = [];
  let pageToken = '';
  for (let i = 0; i < 10; i++) {
    const params: Record<string, string> = { filter, pageSize: String(pageSize) };
    if (pageToken) params.pageToken = pageToken;
    const res = await healthGet<{ dataPoints?: T[]; nextPageToken?: string }>(token, `users/me/dataTypes/${type}/dataPoints:reconcile`, params);
    out.push(...(res.dataPoints ?? []));
    pageToken = res.nextPageToken ?? '';
    if (!pageToken) break;
  }
  return out;
}

/** Local calendar date a sleep session ended on (uses the recorded UTC offset, e.g. "19800s"). */
function sleepEndDay({ sleep }: SleepPoint) {
  const { endTime, endUtcOffset, civilEndTime } = sleep?.interval ?? {};
  if (civilEndTime?.date) return keyOf(civilEndTime.date);
  const end = Date.parse(endTime ?? '');
  if (Number.isNaN(end)) return '';
  return new Date(end + (parseInt(endUtcOffset ?? '0', 10) || 0) * 1000).toISOString().slice(0, 10);
}

/** Minutes asleep. Sleep from other apps can lack the summary, or stages: then use what it does have. */
function minutesAsleep({ sleep }: SleepPoint): number | null {
  const asleep = positive(sleep?.summary?.minutesAsleep);
  if (asleep) return asleep;
  const stages = (sleep?.summary?.stagesSummary ?? []).filter((s) => ['LIGHT', 'DEEP', 'REM', 'ASLEEP'].includes(s.type ?? ''));
  const staged = stages.reduce((m, s) => m + (num(s.minutes) ?? 0), 0);
  if (staged) return staged;
  const span = (Date.parse(sleep?.interval?.endTime ?? '') - Date.parse(sleep?.interval?.startTime ?? '')) / 60000;
  return span > 0 && span <= 1440 ? Math.round(span) : null;
}

export class NotLinked extends Error {}

/** Which permission each request needs, and the readings it feeds. */
const SOURCES = {
  steps: { scope: 'activity', feeds: ['steps'] },
  active: { scope: 'activity', feeds: ['activeKcal', 'restingKcal'] },
  total: { scope: 'activity', feeds: ['restingKcal'] },
  weight: { scope: 'measurements', feeds: [] },
  rhr: { scope: 'measurements', feeds: ['restingHr'] },
  hrv: { scope: 'measurements', feeds: ['hrv'] },
  sleep: { scope: 'sleep', feeds: ['sleepMin'] },
} satisfies Record<string, { scope: ScopeGroup; feeds: Metric[] }>;
type Source = keyof typeof SOURCES;

/**
 * Daily totals for [from, to] inclusive (max 14 days) plus 90 days of weigh-ins.
 * `failed` names readings Google didn't answer for, so the app can keep the ones it has.
 */
export async function readGoogleDays(token: string, from: string, to: string, missing: ScopeGroup[] = []) {
  const toExclusive = addDays(to, 1);
  const range = (field: string) => `${field} >= "${from}" AND ${field} < "${toExclusive}"`;

  // Each request is independent: one failing shouldn't drop the rest.
  const errors: unknown[] = [];
  const failed = new Set<Metric>();
  let asked = 0;
  async function read<T>(source: Source, request: () => Promise<T[]>): Promise<T[]> {
    const { scope, feeds } = SOURCES[source];
    if (missing.includes(scope)) return [];
    asked++;
    try {
      return await request();
    } catch (e) {
      errors.push(e);
      feeds.forEach((m) => failed.add(m));
      console.error('google health', source, e instanceof HealthApiError ? e.status : 'error');
      return [];
    }
  }
  const [steps, active, total, weight, rhr, hrv, sleep] = await Promise.all([
    read('steps', () => dailyRollUp(token, 'steps', from, toExclusive)),
    read('active', () => dailyRollUp(token, 'active-energy-burned', from, toExclusive)),
    read('total', () => dailyRollUp(token, 'total-calories', from, toExclusive)),
    read('weight', () => dailyRollUp(token, 'weight', addDays(toExclusive, -90), toExclusive)),
    read('rhr', () => reconcile<DailyPoint>(token, 'daily-resting-heart-rate', range('daily_resting_heart_rate.date'), 90)),
    read('hrv', () => reconcile<DailyPoint>(token, 'daily-heart-rate-variability', range('daily_heart_rate_variability.date'), 90)),
    read('sleep', () => reconcile<SleepPoint>(token, 'sleep', range('sleep.interval.civil_end_time'), 25)),
  ]);
  if (errors.some((e) => e instanceof HealthApiError && e.notLinked)) throw new NotLinked('Google Health profile not linked');
  if (errors.some((e) => e instanceof HealthApiError && e.status === 401)) throw new ReauthRequired('Google access expired');
  if (errors.length === asked) throw errors[0];

  const days: Record<string, GoogleDay> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days[d] = { date: d, steps: null, activeKcal: null, restingKcal: null, sleepMin: null, hrv: null, restingHr: null };
  }
  const set = (date: string, metric: Metric, value: number | null) => {
    if (days[date]) days[date][metric] = value;
  };

  for (const p of steps) set(keyOf(p.civilStartTime?.date), 'steps', num(p.steps?.countSum));
  for (const p of active) set(keyOf(p.civilStartTime?.date), 'activeKcal', num(p.activeEnergyBurned?.kcalSum));
  // Without active energy there is no telling how much of the total was resting.
  for (const p of total) {
    const date = keyOf(p.civilStartTime?.date);
    const all = num(p.totalCalories?.kcalSum);
    const moving = days[date]?.activeKcal ?? null;
    if (all !== null && moving !== null && all > moving) set(date, 'restingKcal', all - moving);
  }
  for (const { dailyRestingHeartRate: r } of rhr) set(keyOf(r?.date), 'restingHr', positive(r?.beatsPerMinute));
  for (const { dailyHeartRateVariability: r } of hrv) set(keyOf(r?.date), 'hrv', positive(r?.averageHeartRateVariabilityMilliseconds));

  // Sleep: one session per night. Google flags the main one; without a flag, take the longest,
  // because adding them up could count a night twice.
  const nights: Record<string, { min: number; main: boolean }> = {};
  for (const p of sleep) {
    const day = sleepEndDay(p);
    const min = minutesAsleep(p);
    if (!min) continue;
    const main = p.sleep?.metadata?.mainSleep === true;
    const best = nights[day];
    if (!best || (main && !best.main) || (main === best.main && min > best.min)) nights[day] = { min, main };
  }
  for (const [day, { min }] of Object.entries(nights)) set(day, 'sleepMin', min);

  const weights = weight.flatMap((p) => {
    const date = keyOf(p.civilStartTime?.date);
    const grams = p.weight?.weightGramsAvg;
    return date && grams ? [{ date, kg: Math.round(grams / 100) / 10 }] : [];
  });

  return { days: Object.values(days), weights, failed: [...failed], missing };
}
