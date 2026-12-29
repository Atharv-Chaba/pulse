// Web app (Vercel). Browsers can't read Apple Health or Health Connect directly, so:
//  - Google Health (Fitbit / Pixel Watch): read through /api/google/* with the account's Google access.
//  - Apple Health: an iPhone Shortcut uploads daily totals to /api/health/ingest; the app reads them back.
import type { DayReading, HealthProvider, WeighIn } from './types';

async function get<T>(path: string, expired: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error(expired);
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
  readRange: (from, to) => get(`/api/google/days?from=${from}&to=${to}`, 'Google sign-in expired. Tap Reconnect.'),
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
