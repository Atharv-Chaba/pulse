// Web app (Vercel). Browsers can't read Apple Health or Health Connect directly, so:
//  - Google Health (Fitbit, Pixel Watch, and Samsung Health through Health Connect): read through
//    /api/google/* with the account's Google access.
//  - Apple Health: an iPhone Shortcut uploads daily totals to /api/health/ingest; the app reads them back.
import { getState } from '@/store';
import type { DayReading, HealthProvider, WeighIn } from './types';

async function get<T>(path: string, expired: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error(body.error === 'signed-out' ? 'Signed out. Log in again to sync.' : expired);
  if (res.status === 409) throw new Error('Link your Google Health profile in the Google Health app, then reconnect.');
  if (!res.ok) throw new Error(body.message ?? body.error ?? `Server error ${res.status}`);
  return body as T;
}

function rangeProvider(base: Omit<HealthProvider, 'readDay' | 'readWeights'> & Required<Pick<HealthProvider, 'readRange'>>): HealthProvider {
  let last: { days: DayReading[]; weights: WeighIn[] } | null = null;
  const provider: HealthProvider = {
    ...base,
    async readRange(from, to) {
      last = await base.readRange(from, to);
      return last;
    },
    async readDay(date) {
      const { days } = await provider.readRange!(date, date);
      return days[0] ?? { date, steps: 0, activeKcal: 0, restingKcal: 0, sleepMin: 0, hrv: 0, restingHr: 0 };
    },
    async readWeights() {
      return last?.weights ?? [];
    },
  };
  return provider;
}

const READINGS = ['steps', 'activeKcal', 'restingKcal', 'sleepMin', 'hrv', 'restingHr'] as const;
type Reading = (typeof READINGS)[number];
type GoogleDays = { days: ({ date: string } & Record<Reading, number | null>)[]; weights: WeighIn[]; failed: Reading[] };

/**
 * Google marks a missing reading as null; the app stores those as 0, its "no data" value. A day with
 * no readings is left out, and readings Google failed to answer for keep the value synced before.
 */
function toReadings({ days, failed }: GoogleDays): DayReading[] {
  const synced = getState().health;
  return days.flatMap((d) => {
    const before = synced[d.date]?.source === 'googlehealth' ? synced[d.date] : null;
    const values = READINGS.map((r) => [r, d[r] ?? (before && failed.includes(r) ? before[r] : null)] as const);
    if (values.every(([, v]) => v === null)) return [];
    return [{ date: d.date, ...(Object.fromEntries(values.map(([r, v]) => [r, v ?? 0])) as Record<Reading, number>) }];
  });
}

export const googleHealth = rangeProvider({
  id: 'googlehealth',
  label: 'Google Health',
  async availability() {
    return { ok: true };
  },
  async requestAccess() {
    // Leaves the app for Google's consent screen; it returns here with ?google=connected.
    const back = window.location.pathname.startsWith('/onboarding') ? 'onboarding' : 'connect';
    window.location.assign(`/api/google/start?return=${back}`);
    return new Promise<boolean>(() => {});
  },
  async readRange(from, to) {
    const res = await get<GoogleDays>(`/api/google/days?from=${from}&to=${to}`, 'Google access expired. Tap Reconnect.');
    return { days: toReadings(res), weights: res.weights };
  },
  async disconnect() {
    await fetch('/api/google/disconnect', { method: 'POST', credentials: 'same-origin' });
  },
});

export const appleHealth = rangeProvider({
  id: 'applehealth',
  label: 'Apple Health',
  async availability() {
    return { ok: true };
  },
  // Access is granted on the iPhone when the Shortcut first runs; the app only needs a sync key.
  async requestAccess() {
    return true;
  },
  readRange: (from, to) => get(`/api/health/days?from=${from}&to=${to}`, 'Signed out. Log in again to sync.'),
});

export const healthProviders: Record<string, HealthProvider> = { googlehealth: googleHealth, applehealth: appleHealth };

/** Default when nothing is connected yet. */
export const healthProvider = googleHealth;
