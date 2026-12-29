// Health Connect (Android). Samsung Health and Galaxy Watch data reach the app through it.
import Constants, { ExecutionEnvironment } from 'expo-constants';

import { dayKey } from '@/lib/dates';
import { dayBounds, HealthProvider, sleepWindow } from './types';

type HC = typeof import('react-native-health-connect');

const READ_TYPES = [
  'Steps',
  'ActiveCaloriesBurned',
  'TotalCaloriesBurned',
  'BasalMetabolicRate',
  'SleepSession',
  'HeartRateVariabilityRmssd',
  'RestingHeartRate',
  'Weight',
  'ExerciseSession',
] as const;

let mod: HC | null = null;
let ready = false;

async function hc(): Promise<HC> {
  if (!mod) mod = await import('react-native-health-connect');
  if (!ready) ready = await mod.initialize();
  return mod;
}

const range = (start: Date, end: Date) => ({ operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() });

/** Aggregates throw when a permission is missing; treat that as "no data". */
async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

export const healthProvider: HealthProvider = {
  id: 'healthconnect',
  label: 'Health Connect',

  async availability() {
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
      return { ok: false, reason: 'expo-go', message: 'Health sync needs the Pulse development build; Expo Go cannot read Health Connect.' };
    }
    try {
      const m = await import('react-native-health-connect');
      const status = await m.getSdkStatus();
      if (status === m.SdkAvailabilityStatus.SDK_AVAILABLE) return { ok: true };
      if (status === m.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
        return { ok: false, reason: 'update-required', message: 'Update Health Connect from the Play Store, then try again.' };
      }
      return { ok: false, reason: 'not-installed', message: 'Health Connect is not available on this phone.' };
    } catch {
      return { ok: false, reason: 'unsupported', message: 'Health Connect could not be loaded in this build.' };
    }
  },

  async requestAccess() {
    const m = await hc();
    const granted = await m.requestPermission(READ_TYPES.map((recordType) => ({ accessType: 'read' as const, recordType })));
    return granted.some((p) => 'recordType' in p && p.recordType === 'Steps');
  },

  async readDay(date) {
    const m = await hc();
    const { start, end } = dayBounds(date);
    const sleep = sleepWindow(date);
    const day = range(start, end);

    const [steps, active, total, basal, slept, rhr, hrv] = await Promise.all([
      safe(m.aggregateRecord({ recordType: 'Steps', timeRangeFilter: day }).then((r) => r.COUNT_TOTAL), 0),
      safe(m.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: day }).then((r) => r.ACTIVE_CALORIES_TOTAL.inKilocalories), 0),
      safe(m.aggregateRecord({ recordType: 'TotalCaloriesBurned', timeRangeFilter: day }).then((r) => r.ENERGY_TOTAL.inKilocalories), 0),
      safe(m.aggregateRecord({ recordType: 'BasalMetabolicRate', timeRangeFilter: day }).then((r) => r.BASAL_CALORIES_TOTAL.inKilocalories), 0),
      safe(m.aggregateRecord({ recordType: 'SleepSession', timeRangeFilter: range(sleep.start, sleep.end) }).then((r) => r.SLEEP_DURATION_TOTAL), 0),
      safe(m.aggregateRecord({ recordType: 'RestingHeartRate', timeRangeFilter: day }).then((r) => r.BPM_AVG), 0),
      safe(
        m.readRecords('HeartRateVariabilityRmssd', { timeRangeFilter: range(sleep.start, sleep.end) }).then(({ records }) =>
          records.length ? records.reduce((a, x) => a + x.heartRateVariabilityMillis, 0) / records.length : 0
        ),
        0
      ),
    ]);

    // Samsung Health writes total calories; some apps write active only. Derive what's missing.
    const activeKcal = active || Math.max(0, total - basal);
    const restingKcal = basal || Math.max(0, total - activeKcal);
    return {
      date,
      steps: Math.round(steps),
      activeKcal: Math.round(activeKcal),
      restingKcal: Math.round(restingKcal),
      sleepMin: Math.round(slept / 60),
      hrv: Math.round(hrv),
      restingHr: Math.round(rhr),
    };
  },

  async readWeights(sinceDate) {
    const m = await hc();
    const { start } = dayBounds(sinceDate);
    const { records } = await safe(m.readRecords('Weight', { timeRangeFilter: range(start, new Date()) }), { records: [] });
    return records.map((r) => ({ date: dayKey(new Date(r.time)), kg: Math.round(r.weight.inKilograms * 10) / 10 }));
  },

  openSettings() {
    import('react-native-health-connect').then((m) => m.openHealthConnectSettings());
  },
};

export const healthProviders: Record<string, HealthProvider> = { [healthProvider.id]: healthProvider };
