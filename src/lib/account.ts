// Accounts on the client: who is signed in, and keeping this device's data in sync with
// the server copy. Data stays usable offline; changes upload a moment after they happen.
import { writeSaved } from '@/store/persist';
import { useSyncExternalStore } from 'react';

import { getState, isDemo, onLocalChange, sync } from '@/store';
import type { State } from '@/store/types';

export type AccountUser = {
  id: string;
  email: string | null;
  name: string;
  hasGoogleHealth: boolean;
  /** Kinds of Google Health data the person chose not to share. */
  googleHealthMissing?: ('activity' | 'measurements' | 'sleep')[];
  hasAppleIngest: boolean;
  lastIngestAt: string | null;
};

/**
 * loading: checking the session · signed-out: show sign-up · signed-in: synced ·
 * offline: signed in earlier, server unreachable now · local: no server (dev preview).
 */
export type AccountStatus = 'loading' | 'signed-out' | 'signed-in' | 'offline' | 'local';

type Snapshot = {
  status: AccountStatus;
  user: AccountUser | null;
  syncError: string | null;
  /** Signing in with Google is available. */
  google: boolean;
  /** Google Health can be connected; separate from signing in with Google. */
  googleHealth: boolean;
};

let snap: Snapshot = { status: 'loading', user: null, syncError: null, google: false, googleHealth: false };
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

export const getAccount = () => snap;

export const isSignedIn = (s: AccountStatus) => s === 'signed-in' || s === 'offline' || s === 'local';

class ApiError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>
  ) {
    super(String(body.message ?? body.error ?? `Error ${status}`));
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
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
// Counts local changes; ahead of `uploaded` means something hasn't reached the server yet.
let changes = 0;
let uploaded = 0;

/** Uploads and downloads run one at a time, so a slow one can't overwrite a newer one. */
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** The parts of the state worth keeping on the server. */
function payload(s: State) {
  const { accountId: _a, ...rest } = s;
  return rest;
}

async function push(retries = 3): Promise<void> {
  const sent = getState();
  const upTo = changes;
  try {
    const res = await api<{ updatedAt: string }>('/api/state', {
      method: 'PUT',
      body: JSON.stringify({ data: payload(sent), baseUpdatedAt: serverUpdatedAt }),
    });
    serverUpdatedAt = res.updatedAt;
    uploaded = upTo;
    sync.markSynced(sent);
    setSnap({ syncError: null, status: 'signed-in' });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && retries > 0) {
      // Another device (or Claude) saved first: merge its copy, then save the combined result.
      const body = e.body as { data: State; updatedAt: string };
      sync.applyRemote(body.data);
      serverUpdatedAt = body.updatedAt;
      return push(retries - 1);
    }
    if (e instanceof ApiError && e.status === 401) return signedOut();
    setSnap({ syncError: 'Changes will upload when you’re back online.', status: snap.user ? 'offline' : snap.status });
  }
}

function schedulePush() {
  changes++;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void inOrder(() => push()), 1500);
}

/** Uploads anything unsaved, then downloads the server copy if it's newer than ours. */
export function syncState(serverAt?: number): Promise<void> {
  return inOrder(async () => {
    const id = snap.user?.id;
    if (!id) return;
    if (changes !== uploaded) {
      clearTimeout(pushTimer);
      await push();
    }
    if (snap.user?.id !== id) return;
    if (serverAt !== undefined && serverUpdatedAt && serverAt <= new Date(serverUpdatedAt).getTime()) return;
    try {
      const remote = await api<{ data: State | null; updatedAt: string | null }>('/api/state');
      if (snap.user?.id !== id) return;
      if (remote.data && remote.updatedAt !== serverUpdatedAt) {
        sync.applyRemote(remote.data);
        serverUpdatedAt = remote.updatedAt;
      }
      if (changes === uploaded) setSnap({ status: 'signed-in', syncError: null });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) signedOut();
      else setSnap({ status: 'offline' });
    }
  });
}

/**
 * Opens an account on this device. One this device already holds opens at once and syncs after.
 * Otherwise the app waits for the account's data: opening without it would look like a new
 * account, and finishing setup again would replace the saved plan.
 */
async function signedIn(user: AccountUser) {
  const here = getState().accountId === user.id;
  setSnap(here ? { user, status: 'signed-in' } : { user });
  stopListening?.();
  stopListening = onLocalChange(schedulePush);
  await inOrder(async () => {
    let remote: { data: State | null; updatedAt: string | null };
    try {
      remote = await api<{ data: State | null; updatedAt: string | null }>('/api/state');
    } catch {
      if (!here) {
        signedOut();
        throw new ApiError(0, { message: 'Your data didn’t load. Check your connection and log in again.' });
      }
      changes++;
      return setSnap({ status: 'offline' });
    }
    serverUpdatedAt = remote.updatedAt;
    sync.attach(user.id, remote.data);
    setSnap({ status: 'signed-in' });
    await push();
  });
}

/** The server no longer accepts this session (e.g. signed out elsewhere). */
export function sessionEnded() {
  signedOut();
}

function signedOut() {
  clearTimeout(pushTimer);
  stopListening?.();
  stopListening = null;
  serverUpdatedAt = null;
  changes = uploaded = 0;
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
    const { user, google, googleHealth } = await api<{ user: AccountUser; google: boolean; googleHealth: boolean }>('/api/auth/me');
    setSnap({ google, googleHealth });
    await signedIn(user);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      setSnap({ google: e.body.google === true, googleHealth: e.body.googleHealth === true });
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

/** Signs out, once everything is uploaded: this device's copy is wiped, so nothing may be only here. */
export async function logOut() {
  clearTimeout(pushTimer);
  if (changes !== uploaded) await inOrder(() => push());
  if (snap.user && changes !== uploaded) throw new Error('Not signed out: your latest changes haven’t uploaded yet. Check your connection and try again.');
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch {
    throw new Error('Not signed out: Pulse can’t be reached. Check your connection and try again.');
  }
  sync.detach();
  writeSaved('pulse-setup', ''); // unfinished setup answers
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
