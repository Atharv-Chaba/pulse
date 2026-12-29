// Where to go after signing in, when a link needed an account first. Kept in sessionStorage
// because Google sign-in leaves the page and always lands on Today.
import { useSyncExternalStore } from 'react';

const KEY = 'pulse-return-to';
const MAX_AGE_MS = 30 * 60 * 1000;
const listeners = new Set<() => void>();

/** Only the consent screen may be returned to, never another site or page. */
export const isSafeReturn = (path: string) => path.startsWith('/oauth/consent?');

/** Reads the saved path (null when absent, expired or unsafe). */
export function getReturnTo(): `/oauth/consent?${string}` | null {
  try {
    const [at, path] = JSON.parse(window.sessionStorage.getItem(KEY) ?? '[]') as [number?, string?];
    if (!at || typeof path !== 'string' || Date.now() - at > MAX_AGE_MS || !isSafeReturn(path)) return null;
    return path as `/oauth/consent?${string}`;
  } catch {
    return null;
  }
}

export function setReturnTo(path: string | null) {
  try {
    if (path && isSafeReturn(path)) window.sessionStorage.setItem(KEY, JSON.stringify([Date.now(), path]));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the person starts again from Claude after signing in.
  }
  listeners.forEach((l) => l());
}

export function useReturnTo() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getReturnTo,
    () => null
  );
}
