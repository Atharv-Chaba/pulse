import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { addDays, dayKey } from '@/lib/dates';
import { bmr } from '@/lib/plan';
import { actions, getState } from '@/store';
import type { DayHealth } from '@/store/types';
import { healthProvider, healthProviders } from './provider';
import type { DayReading, HealthProvider, WeighIn } from './types';

export { healthProvider, healthProviders };

/** The provider the user connected (Google Health or Apple Health on web). */
export function activeProvider(): HealthProvider {
  return healthProviders[getState().healthLink?.provider ?? ''] ?? healthProvider;
}

const DAYS = 14;
const MIN_INTERVAL_MS = 5 * 60 * 1000;
let running: Promise<void> | null = null;

// Whether a sync is in flight, so screens can show a loading state.
const syncListeners = new Set<() => void>();
function setRunning(p: Promise<void> | null) {
  running = p;
  syncListeners.forEach((l) => l());
}
export function useSyncing() {
  return useSyncExternalStore(
    (l) => {
      syncListeners.add(l);
      return () => syncListeners.delete(l);
    },
    () => running !== null,
    () => false
  );
}

/** Resting burn when the phone has no basal-energy data (iPhone without a watch): BMR from the profile. */
function restingFallback(date: string) {
  const p = getState().profile;
  if (!p) return 0;
  const full = bmr(p);
  if (date !== dayKey()) return Math.round(full);
  const now = new Date();
  return Math.round((full * (now.getHours() * 60 + now.getMinutes())) / 1440);
}

export async function syncHealth(force = false): Promise<void> {
  const link = getState().healthLink;
  if (!link) return;
  if (!force && link.lastSync && Date.now() - link.lastSync < MIN_INTERVAL_MS) return;
  if (running) return running;

  setRunning((async () => {
    try {
      const provider = activeProvider();
      const today = dayKey();
      let readings: DayReading[];
      let weights: WeighIn[];
      if (provider.readRange) {
        ({ days: readings, weights } = await provider.readRange(addDays(today, -(DAYS - 1)), today));
      } else {
        const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, -i));
        readings = await Promise.all(dates.map((d) => provider.readDay(d)));
        weights = await provider.readWeights(addDays(today, -365));
      }
      const days: DayHealth[] = readings.map((r) => ({
        ...r,
        restingKcal: r.restingKcal || restingFallback(r.date),
        source: provider.id,
      }));
      actions.mergeHealth(days, weights);
    } catch (e) {
      const cur = getState().healthLink;
      if (cur) actions.setHealthLink({ ...cur, error: (e as Error).message }, { background: true });
    } finally {
      setRunning(null);
    }
  })());
  return running ?? undefined;
}

/** Checks availability, asks for permission, then runs the first sync. Returns an error message or null. */
export async function connectHealth(provider: HealthProvider = healthProvider): Promise<string | null> {
  const avail = await provider.availability();
  if (!avail.ok) return avail.message;
  const granted = await provider.requestAccess();
  if (!granted) return `Pulse needs at least step access. You can change this in ${provider.label}.`;
  return finishCloudConnect(provider.id);
}

/** Marks a source connected and runs the first sync (e.g. back from Google sign-in). */
export async function finishCloudConnect(id: HealthProvider['id'] = healthProvider.id): Promise<string | null> {
  actions.setHealthLink({ provider: id, connectedAt: Date.now(), lastSync: null, error: null });
  await syncHealth(true);
  return getState().healthLink?.error ?? null;
}

export async function disconnectHealth() {
  await activeProvider().disconnect?.().catch(() => {});
  actions.setHealthLink(null);
}

/** Syncs on launch, whenever the app returns to the foreground, and every 5 minutes while it stays open. */
export function useHealthAutoSync() {
  useEffect(() => {
    syncHealth();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncHealth();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') syncHealth();
    }, MIN_INTERVAL_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);
}
