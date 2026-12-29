// Shared helpers for Google sign-in and the Google Health API (Fitbit, Pixel Watch, and
// Samsung Health data that reached Google Health through Health Connect).
// A user's Google Health refresh token is stored AES-GCM-encrypted on their account row.
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GH_COOKIE_SECRET, and GOOGLE_LOGIN_ENABLED for sign-in.

export const HEALTH_API = 'https://health.googleapis.com/v4';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const SCOPE = 'https://www.googleapis.com/auth/googlehealth.';

/** What Pulse asks to read. People can untick any of these on Google's screen. */
export const HEALTH_SCOPES = {
  activity: `${SCOPE}activity_and_fitness.readonly`,
  measurements: `${SCOPE}health_metrics_and_measurements.readonly`,
  sleep: `${SCOPE}sleep.readonly`,
};
export type ScopeGroup = keyof typeof HEALTH_SCOPES;
export const SCOPE_GROUPS = Object.keys(HEALTH_SCOPES) as ScopeGroup[];

/** The groups left out of a token response's `scope`. Google always sends it; without one, assume nothing is missing. */
export function missingScopes(scope: string | undefined): ScopeGroup[] {
  if (scope === undefined) return [];
  const granted = new Set(scope.split(' '));
  return SCOPE_GROUPS.filter((g) => !granted.has(HEALTH_SCOPES[g]));
}

/** Basic identity scopes for "Sign in with Google". */
export const LOGIN_SCOPES = ['openid', 'email', 'profile'];

export const STATE_COOKIE = 'gh_state';

export function env(name: 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'GH_COOKIE_SECRET') {
  const v = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    GH_COOKIE_SECRET: process.env.GH_COOKIE_SECRET,
  }[name];
  if (!v) throw new Error(`Missing ${name} on the server`);
  return v;
}

/** Whether this deployment has Google keys, so Google Health can be connected. */
export function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GH_COOKIE_SECRET);
}

/** Signing in with Google is separate from Google Health and off unless switched on. */
export function googleLoginEnabled() {
  return googleConfigured() && process.env.GOOGLE_LOGIN_ENABLED === 'true';
}

export function redirectUri(req: Request) {
  return `${new URL(req.url).origin}/api/google/callback`;
}

// ---- Cookies --------------------------------------------------------------------

export function readCookie(req: Request, name: string) {
  const raw = req.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function cookie(name: string, value: string, maxAgeSec: number) {
  return `${name}=${encodeURIComponent(value)}; Path=/api/google; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export const clearCookie = (name: string) => cookie(name, '', 0);

// ---- Encryption (AES-GCM, key derived from GH_COOKIE_SECRET) --------------------------

const b64 = (buf: ArrayBuffer | Uint8Array) => Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64url');
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));

async function key() {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env('GH_COOKIE_SECRET')));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(plain));
  return `${b64(iv)}.${b64(data)}`;
}

export async function unseal(sealed: string): Promise<string | null> {
  try {
    const [iv, data] = sealed.split('.');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(), unb64(data));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

// ---- OAuth tokens ----------------------------------------------------------------

export class ReauthRequired extends Error {
  /** `revoked`: Google said the stored token will never work again. */
  constructor(
    message: string,
    public revoked = false
  ) {
    super(message);
  }
}

export async function exchangeCode(req: Request, code: string) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET'),
      redirect_uri: redirectUri(req),
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed (${res.status})`);
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}

/** Fresh access token from a sealed refresh token (stored on the user's account row). */
export async function accessTokenFor(sealedRefreshToken: string | null | undefined) {
  const refresh = sealedRefreshToken ? await unseal(sealedRefreshToken) : null;
  if (!refresh) throw new ReauthRequired('Not connected');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET'),
      refresh_token: refresh,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    // invalid_grant: revoked, or expired (refresh tokens last 7 days while the Google app is in Testing).
    // Anything else, such as a wrong client secret, is ours to fix and reconnecting wouldn't help.
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    if (error === 'invalid_grant') throw new ReauthRequired('Google access expired', true);
    throw new Error(`Token refresh failed (${res.status})`);
  }
  const { access_token, scope } = (await res.json()) as { access_token: string; scope?: string };
  return { token: access_token, missing: missingScopes(scope) };
}

// ---- Health API calls -------------------------------------------------------------

export async function healthGet<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${HEALTH_API}/${path}${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new HealthApiError(res.status, await res.text());
  return res.json() as Promise<T>;
}

export async function healthPost<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${HEALTH_API}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new HealthApiError(res.status, await res.text());
  return res.json() as Promise<T>;
}

/** Keeps only the status and the one reason Pulse acts on: Google's error text stays out of logs and responses. */
export class HealthApiError extends Error {
  name = 'HealthApiError';
  code: string;
  notLinked: boolean;
  constructor(
    public status: number,
    body: string
  ) {
    super(`Google Health API ${status}`);
    this.code = String(status);
    this.notLinked = body.includes('ACCOUNT_NOT_LINKED');
  }
}

export function json(data: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(init.headers ?? {}) },
  });
}
