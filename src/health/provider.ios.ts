// Apple Health (HealthKit) on iPhone, including Apple Watch data.
import Constants, { ExecutionEnvironment } from 'expo-constants';

import { dayKey } from '@/lib/dates';
import { dayBounds, HealthProvider, sleepWindow } from './types';

type HK = typeof import('@kingstinct/react-native-healthkit');

const READ = [
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierBasalEnergyBurned',
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierBodyMass',
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKWorkoutTypeIdentifier',
] as const;

// Asleep values of HKCategoryValueSleepAnalysis (unspecified, core, deep, REM); excludes in-bed and awake.
const ASLEEP = new Set([1, 3, 4, 5]);

let mod: HK | null = null;
async function hk(): Promise<HK> {
  if (!mod) mod = await import('@kingstinct/react-native-healthkit');
  return mod;
}

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

/** Total minutes covered by possibly overlapping intervals (iPhone and Watch both record sleep). */
function mergedMinutes(intervals: { start: number; end: number }[]) {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  let total = 0;
  let cur: { start: number; end: number } | null = null;
  for (const i of sorted) {
    if (!cur || i.start > cur.end) {
      if (cur) total += cur.end - cur.start;
      cur = { ...i };
    } else cur.end = Math.max(cur.end, i.end);
  }
  if (cur) total += cur.end - cur.start;
  return total / 60000;
}

export const healthProvider: HealthProvider = {
  id: 'healthkit',
  label: 'Apple Health',

  async availability() {
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
      return { ok: false, reason: 'expo-go', message: 'Health sync needs the Pulse development build; Expo Go cannot read Apple Health.' };
    }
    try {
      const m = await hk();
      return m.isHealthDataAvailable() ? { ok: true } : { ok: false, reason: 'unsupported', message: 'Apple Health is not available on this device.' };
    } catch {
      return { ok: false, reason: 'unsupported', message: 'Apple Health could not be loaded in this build.' };
    }
  },

  async requestAccess() {
    const m = await hk();
    // iOS never reveals which read permissions were granted; a resolved request is the best signal.
    return m.requestAuthorization({ toRead: READ });
  },

  async readDay(date) {
    const m = await hk();
    const { start, end } = dayBounds(date);
    const night = sleepWindow(date);
    const filter = { date: { startDate: start, endDate: end } };
    const nightFilter = { date: { startDate: night.start, endDate: night.end } };

    const [steps, active, basal, rhr, hrv, sleep] = await Promise.all([
      safe(m.queryStatisticsForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], { filter, unit: 'count' }).then((r) => r.sumQuantity?.quantity ?? 0), 0),
      safe(m.queryStatisticsForQuantity('HKQuantityTypeIdentifierActiveEnergyBurned', ['cumulativeSum'], { filter, unit: 'kcal' }).then((r) => r.sumQuantity?.quantity ?? 0), 0),
      safe(m.queryStatisticsForQuantity('HKQuantityTypeIdentifierBasalEnergyBurned', ['cumulativeSum'], { filter, unit: 'kcal' }).then((r) => r.sumQuantity?.quantity ?? 0), 0),
      safe(m.queryStatisticsForQuantity('HKQuantityTypeIdentifierRestingHeartRate', ['discreteAverage'], { filter, unit: 'count/min' }).then((r) => r.averageQuantity?.quantity ?? 0), 0),
      safe(m.queryStatisticsForQuantity('HKQuantityTypeIdentifierHeartRateVariabilitySDNN', ['discreteAverage'], { filter: nightFilter, unit: 'ms' }).then((r) => r.averageQuantity?.quantity ?? 0), 0),
      safe(
        m.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { filter: nightFilter, limit: 0 }).then((samples) =>
          mergedMinutes(
            samples
              .filter((s) => ASLEEP.has(Number(s.value)))
              .map((s) => ({ start: new Date(s.startDate).getTime(), end: new Date(s.endDate).getTime() }))
          )
        ),
        0
      ),
    ]);

    return {
      date,
      steps: Math.round(steps),
      activeKcal: Math.round(active),
      restingKcal: Math.round(basal),
      sleepMin: Math.round(sleep),
      hrv: Math.round(hrv),
      restingHr: Math.round(rhr),
    };
  },

  async readWeights(sinceDate) {
    const m = await hk();
    const { start } = dayBounds(sinceDate);
    const samples = await safe(
      m.queryQuantitySamples('HKQuantityTypeIdentifierBodyMass', { filter: { date: { startDate: start } }, limit: 0, unit: 'kg' }),
      []
    );
    return samples.map((s) => ({ date: dayKey(new Date(s.startDate)), kg: Math.round(s.quantity * 10) / 10 }));
  },
};

export const healthProviders: Record<string, HealthProvider> = { [healthProvider.id]: healthProvider };
