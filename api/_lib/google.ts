// Shared helpers for Google sign-in and the Google Health API (Fitbit / Pixel Watch data).
// A user's Google Health refresh token is stored AES-GCM-encrypted on their account row.
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GH_COOKIE_SECRET.

export const HEALTH_API = 'https://health.googleapis.com/v4';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const SCOPES = [
  'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
  'https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly',
  'https://www.googleapis.com/auth/googlehealth.sleep.readonly',
  'https://www.googleapis.com/auth/googlehealth.profile.readonly',
];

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

/** Whether this deployment has Google keys; the app hides its Google buttons without them. */
export function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GH_COOKIE_SECRET);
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

export class ReauthRequired extends Error {}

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
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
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
  // invalid_grant: revoked, or expired (refresh tokens last 7 days while the Google app is in Testing).
  if (res.status === 400 || res.status === 401) throw new ReauthRequired('Google sign-in expired');
  if (!res.ok) throw new Error(`Token refresh failed (${res.status})`);
  return ((await res.json()) as { access_token: string }).access_token;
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

export class HealthApiError extends Error {
  constructor(
    public status: number,
    public body: string
  ) {
    super(`Google Health API ${status}`);
  }
}

export function json(data: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(init.headers ?? {}) },
  });
}
