// The current day, for screens that stay open past midnight. Calling dayKey() while rendering
// isn't enough: nothing re-renders at midnight, and React Compiler keeps the first answer.
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { dayKey, greeting } from '@/lib/dates';

const listeners = new Set<() => void>();
let stop: (() => void) | null = null;
const notify = () => listeners.forEach((l) => l());

/** Checks on every local hour (so midnight, and the greeting's noon and evening) and whenever the app comes back into view. */
function start() {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    const next = new Date();
    next.setHours(next.getHours() + 1, 0, 0, 50);
    timer = setTimeout(check, next.getTime() - Date.now());
  };
  // Timers pause while a phone sleeps, so each check also sets the timer again.
  const check = () => {
    clearTimeout(timer);
    wait();
    notify();
  };
  wait();
  const sub = AppState.addEventListener('change', check);
  if (Platform.OS === 'web') window.addEventListener('focus', check);
  return () => {
    clearTimeout(timer);
    sub.remove();
    if (Platform.OS === 'web') window.removeEventListener('focus', check);
  };
}

function subscribe(l: () => void) {
  listeners.add(l);
  stop ??= start();
  return () => {
    listeners.delete(l);
    if (listeners.size) return;
    stop?.();
    stop = null;
  };
}

const currentDay = () => dayKey();
const currentGreeting = () => greeting();

/** Today's key. Re-renders the screen when the day changes. */
export function useToday() {
  return useSyncExternalStore(subscribe, currentDay, currentDay);
}

export function useGreeting() {
  return useSyncExternalStore(subscribe, currentGreeting, currentGreeting);
}
