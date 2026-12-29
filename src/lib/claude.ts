// The Claude connector, app side: photos waiting for Claude, connector settings, and handing
// a prompt over to claude.ai. The user's own Claude plan does the work; Pulse never calls it.
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform, Share } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { getState, isDemo, useStore } from '@/store';
import type { MealSlot } from '@/store/types';
import { AccountUser, api, ApiError, bootAccount, getAccount, sessionEnded, syncState, useAccount } from './account';

export type WaitingPhoto = { id: string; date: string; time: string; slot: MealSlot; note: string; createdAt: number };
export type ClaudeStatus = {
  mcpUrl: string;
  connected: boolean;
  enabled: boolean;
  writeEnabled: boolean;
  /** May change and delete entries, not only add them. */
  editEnabled: boolean;
  chatUrl: string | null;
  /** Oldest first. */
  waiting: WaitingPhoto[];
  /** Newest first. */
  activity: { tool: string; ok: boolean; at: number }[];
  stateUpdatedAt: number;
};

export const PHOTO_PROMPT = 'Process my new Pulse photos';
const CLAUDE_URL = 'https://claude.ai/new';
export const MAX_NOTE = 300;
const MAX_PHOTO_BYTES = 110_000;
const POLL_MS = 15_000;

export const imageUrl = (id: string) => `/api/claude/image?id=${encodeURIComponent(id)}`;

// ---- Store ------------------------------------------------------------------------------

type Snapshot = { status: ClaudeStatus | null; failed: boolean };
const EMPTY: Snapshot = { status: null, failed: false };
let snap = EMPTY;
/** Bumped by every change made here, so a slower refresh can't undo it. */
let version = 0;
const listeners = new Set<() => void>();
function setSnap(patch: Partial<Snapshot>) {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
}

export function useClaude() {
  const { status, failed } = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snap,
    () => snap
  );
  return {
    status,
    failed,
    waiting: status?.waiting ?? NONE,
    /** Claude is connected and allowed to read Pulse. */
    ready: !!status?.connected && status.enabled,
  };
}
const NONE: WaitingPhoto[] = [];

/** The connector needs a real account; the demo never contacts the server. */
const accountUser = (): AccountUser | null => (isDemo(getState()) ? null : getAccount().user);

// ---- API --------------------------------------------------------------------------------

let refreshing: Promise<void> | null = null;

/** Fetches the connector status, and the user's data first if Claude changed it. */
export function refreshClaude(): Promise<void> {
  refreshing ??= load().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function load(): Promise<void> {
  const id = accountUser()?.id;
  if (!id) return;
  const started = version;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
    const status = await api<ClaudeStatus>(`/api/claude/status?tz=${encodeURIComponent(tz)}`);
    await syncState(status.stateUpdatedAt);
    if (version !== started) return load(); // something changed here meanwhile
    setSnap({ status, failed: false });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return sessionEnded();
    setSnap({ failed: true });
    await syncState();
  }
}

/** Runs a change that returns the new status. */
async function change(path: string, init: RequestInit) {
  version++;
  const status = await api<ClaudeStatus>(path, init);
  version++;
  setSnap({ status, failed: false });
}

export const saveSettings = (patch: { enabled?: boolean; writeEnabled?: boolean; editEnabled?: boolean; chatUrl?: string | null }) =>
  change('/api/claude/settings', { method: 'PUT', body: JSON.stringify(patch) });

export const disconnectClaude = () => change('/api/claude/disconnect', { method: 'POST' });

function setWaiting(update: (waiting: WaitingPhoto[]) => WaitingPhoto[]) {
  version++;
  if (snap.status) setSnap({ status: { ...snap.status, waiting: update(snap.status.waiting) } });
}

export async function savePhoto(photo: { image: string; date: string; time: string; slot: MealSlot; note: string }) {
  const { photo: saved } = await api<{ photo: WaitingPhoto }>('/api/claude/photo', { method: 'POST', body: JSON.stringify(photo) });
  setWaiting((w) => [...w.filter((x) => x.id !== saved.id), saved]);
  if (!snap.status) void refreshClaude();
}

export async function removePhoto(id: string) {
  await api(`/api/claude/photo?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  setWaiting((w) => w.filter((x) => x.id !== id));
}

const MESSAGES: Record<string, string> = {
  'too-many-waiting': '20 photos are already waiting. Ask Claude to process them, or remove some in Fuel.',
  'too-large': 'This photo is too detailed to send. Crop it or take a new one.',
  'bad-image': 'This photo couldn’t be read. Try another one.',
  'signed-out': 'Your session ended. Sign in again, then save the photo.',
  'bad-chat-url': 'Paste a link to a Claude chat or project, like https://claude.ai/chat/…',
  setup: 'Pulse’s server isn’t fully set up yet.',
};

/** Plain words for a failed call. */
export function claudeError(e: unknown) {
  if (e instanceof ApiError) return MESSAGES[String(e.body.error)] ?? 'Pulse couldn’t do that just now. Try again.';
  if (e instanceof TypeError) return 'You’re offline. Nothing was sent; try again when you’re connected.';
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}

// ---- Staying up to date -----------------------------------------------------------------

/** Refreshes on launch and whenever the app comes back into view; polls while photos wait. */
export function useClaudeSync() {
  const { status, user } = useAccount();
  const demo = useStore(isDemo);
  const userId = demo ? null : (user?.id ?? null);
  const waiting = useClaude().waiting.length > 0;

  useEffect(() => {
    version++;
    setSnap(EMPTY);
    if (userId) void refreshClaude();
  }, [userId]);

  useEffect(() => {
    // Launched offline: the account was never checked, so do that first.
    const wake = () => {
      if (userId) void refreshClaude();
      else if (status === 'offline' && !demo) void bootAccount();
    };
    const sub = AppState.addEventListener('change', (s) => s === 'active' && wake());
    if (Platform.OS !== 'web') return () => sub.remove();
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    return () => {
      sub.remove();
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [userId, status, demo]);

  useEffect(() => {
    if (!userId || !waiting) return;
    const timer = setInterval(() => AppState.currentState === 'active' && void refreshClaude(), POLL_MS);
    return () => clearInterval(timer);
  }, [userId, waiting]);
}

// ---- Handing over to Claude -------------------------------------------------------------

/** Copies inside the tap itself, which Safari requires. */
function copyNow(text: string) {
  const el = document.createElement('textarea');
  el.value = text;
  el.readOnly = true;
  el.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
  document.body.appendChild(el);
  el.select();
  el.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    // Not supported: the async clipboard is tried next.
  }
  el.remove();
  return ok;
}

export async function copyText(text: string): Promise<boolean> {
  if (Platform.OS !== 'web') {
    await Share.share({ message: text });
    return true;
  }
  if (copyNow(text)) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies a prompt and opens Claude (the saved chat, if any). Returns what to do next. */
export async function copyAndOpenClaude(text: string): Promise<string> {
  const url = snap.status?.chatUrl ?? CLAUDE_URL;
  if (Platform.OS !== 'web') {
    await copyText(text);
    await WebBrowser.openBrowserAsync(url);
    return `Send this in Claude: “${text}”`;
  }
  const copied = copyNow(text);
  // Open before any await, or the browser treats it as a pop-up and blocks it.
  const tab = window.open(url, '_blank');
  if (tab) tab.opener = null;
  const done = copied || (await copyText(text));
  if (!done) return `Couldn’t copy. Type this in Claude: “${text}”`;
  return tab ? 'Copied. Paste it into Claude.' : 'Copied. Open claude.ai and paste it.';
}

// ---- Preparing a photo ------------------------------------------------------------------

const base64Bytes = (b64: string) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/** Long edge in px and JPEG quality, tried in order until the photo fits. */
const SIZES: [number, number][] = [[1024, 0.6], [800, 0.5], [640, 0.5], [512, 0.45], [384, 0.4]];

/** A small JPEG (base64, no prefix). Redrawing it on web also drops location and camera data. */
export async function preparePhoto(asset: { uri: string; base64?: string | null }): Promise<string> {
  if (Platform.OS !== 'web') {
    if (!asset.base64) throw new Error(MESSAGES['bad-image']);
    if (base64Bytes(asset.base64) > MAX_PHOTO_BYTES) throw new Error(MESSAGES['too-large']);
    return asset.base64;
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('This photo’s format can’t be opened here. Try a JPEG or PNG.'));
    el.src = asset.uri;
  });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx || !img.naturalWidth) throw new Error(MESSAGES['bad-image']);
  for (const [edge, quality] of SIZES) {
    const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    ctx.fillStyle = '#fff'; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const b64 = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
    if (b64 && base64Bytes(b64) <= MAX_PHOTO_BYTES) return b64;
  }
  throw new Error(MESSAGES['too-large']);
}
