// Accounts on the client: who is signed in, and keeping this device's data in sync with
// the server copy. Data stays usable offline; changes upload a moment after they happen.
import { useSyncExternalStore } from 'react';

import { getState, isDemo, onLocalChange, sync } from '@/store';
import type { State } from '@/store/types';

export type AccountUser = {
  id: string;
  email: string | null;
  name: string;
  hasGoogleHealth: boolean;
  hasAppleIngest: boolean;
  lastIngestAt: string | null;
};

/**
 * loading: checking the session · signed-out: show sign-up · signed-in: synced ·
 * offline: signed in earlier, server unreachable now · local: no server (dev preview).
 */
export type AccountStatus = 'loading' | 'signed-out' | 'signed-in' | 'offline' | 'local';

type Snapshot = { status: AccountStatus; user: AccountUser | null; syncError: string | null; google: boolean };

let snap: Snapshot = { status: 'loading', user: null, syncError: null, google: false };
const listeners = new Set<() => void>();
function setSnap(patch: Partial<Snapshot>) {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
}

export function useAccount() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snap,
    () => snap
  );
}

export const isSignedIn = (s: AccountStatus) => s === 'signed-in' || s === 'offline' || s === 'local';

class ApiError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>
  ) {
    super(String(body.message ?? body.error ?? `Error ${status}`));
  }
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const body = isJson ? await res.json() : {};
  if (!isJson) throw new ApiError(res.status, { error: 'no-server' });
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

// ---- Data sync ------------------------------------------------------------------------

let serverUpdatedAt: string | null = null;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let stopListening: (() => void) | null = null;

/** The parts of the state worth keeping on the server. */
function payload(s: State) {
  const { accountId: _a, ...rest } = s;
  return rest;
}

async function push(retry = true): Promise<void> {
  try {
    const res = await api<{ updatedAt: string }>('/api/state', {
      method: 'PUT',
      body: JSON.stringify({ data: payload(getState()), baseUpdatedAt: serverUpdatedAt }),
    });
    serverUpdatedAt = res.updatedAt;
    setSnap({ syncError: null, status: 'signed-in' });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && retry) {
      // Another device saved first: merge its copy, then save the combined result.
      const body = e.body as { data: State; updatedAt: string };
      sync.applyRemote(body.data);
      serverUpdatedAt = body.updatedAt;
      return push(false);
    }
    if (e instanceof ApiError && e.status === 401) return signedOut();
    setSnap({ syncError: 'Changes will upload when you’re back online.', status: snap.user ? 'offline' : snap.status });
  }
}

function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(), 1500);
}

async function signedIn(user: AccountUser) {
  setSnap({ user, status: 'signed-in' });
  try {
    const remote = await api<{ data: State | null; updatedAt: string | null }>('/api/state');
    serverUpdatedAt = remote.updatedAt;
    sync.attach(user.id, remote.data);
    await push();
  } catch {
    sync.attach(user.id, null);
    setSnap({ status: 'offline' });
  }
  stopListening?.();
  stopListening = onLocalChange(schedulePush);
}

function signedOut() {
  stopListening?.();
  stopListening = null;
  serverUpdatedAt = null;
  setSnap({ status: 'signed-out', user: null });
}

// ---- Public actions ---------------------------------------------------------------------

/** Called once at launch. */
export async function bootAccount() {
  // A link ending in ?demo=1 opens the demo, unless this device already holds someone's data.
  const { accountId, profile } = getState();
  const wantsDemo = typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').has('demo');
  if (wantsDemo && !accountId && !profile) return startDemo();
  if (isDemo(getState())) return setSnap({ status: 'local', user: null });
  try {
    const { user, google } = await api<{ user: AccountUser; google: boolean }>('/api/auth/me');
    setSnap({ google });
    await signedIn(user);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      setSnap({ google: e.body.google === true });
      return signedOut();
    }
    // No server (local dev preview), no database yet, or no network: keep using this device's data.
    const local = e instanceof ApiError && (e.body.error === 'no-server' || e.body.error === 'setup');
    setSnap({ status: getState().accountId && !local ? 'offline' : local ? 'local' : 'signed-out' });
  }
}

export async function signUp(email: string, password: string, name: string) {
  const { user } = await api<{ user: AccountUser }>('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, password, name }) });
  await signedIn(user);
}

export async function logIn(email: string, password: string) {
  const { user } = await api<{ user: AccountUser }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  await signedIn(user);
}

/** Opens the app with sample data and no account; everything stays on this device. */
export function startDemo() {
  sync.startDemo();
  setSnap({ status: 'local', user: null, syncError: null });
}

export function exitDemo() {
  sync.detach();
  signedOut();
  void bootAccount(); // the demo skips the server, so find out now what it offers
}

export function continueWithGoogle() {
  window.location.assign('/api/google/login');
}

export async function logOut() {
  clearTimeout(pushTimer);
  await push().catch(() => {});
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  sync.detach();
  signedOut();
}

/** Re-reads the account (e.g. after connecting a health source). */
export async function refreshUser() {
  try {
    const { user } = await api<{ user: AccountUser }>('/api/auth/me');
    setSnap({ user });
    return user;
  } catch {
    return snap.user;
  }
}

/** Creates a new Apple Health sync key; shown to the user once. */
export async function createAppleKey() {
  const { key, user } = await api<{ key: string; user: AccountUser }>('/api/health/key', { method: 'POST' });
  setSnap({ user });
  return key;
}

export async function deleteAppleKey() {
  const { user } = await api<{ user: AccountUser }>('/api/health/key', { method: 'DELETE' });
  setSnap({ user });
}

export { ApiError };
