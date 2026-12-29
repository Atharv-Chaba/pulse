import type { DayHealth } from '@/store/types';

export type HealthAvailability =
  | { ok: true }
  | { ok: false; reason: 'expo-go' | 'unsupported' | 'not-installed' | 'update-required'; message: string };

/** One day of readings. 0 means "no data" for sleep, HRV and resting HR. */
export type DayReading = Omit<DayHealth, 'source'>;

export type WeighIn = { date: string; kg: number };

export interface HealthProvider {
  id: 'healthconnect' | 'healthkit' | 'googlehealth' | 'applehealth';
  label: string;
  availability(): Promise<HealthAvailability>;
  /** Shows the system permission sheet (or redirects to sign-in on web). Resolves true if at least steps can be read. */
  requestAccess(): Promise<boolean>;
  readDay(date: string): Promise<DayReading>;
  readWeights(sinceDate: string): Promise<WeighIn[]>;
  /** Cloud providers fetch a whole range in one request instead of day by day. */
  readRange?(from: string, to: string): Promise<{ days: DayReading[]; weights: WeighIn[] }>;
  disconnect?(): Promise<void>;
  openSettings?(): void;
}

export function dayBounds(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return { start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1) };
}

/** Sleep that ends on the morning of `date`: 6 pm the evening before until noon. */
export function sleepWindow(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return { start: new Date(y, m - 1, d - 1, 18), end: new Date(y, m - 1, d, 12) };
}
