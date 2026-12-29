// Accounts and sessions. Sessions are a signed, httpOnly cookie holding the user id and
// an expiry; passwords are hashed with scrypt. Secret: GH_COOKIE_SECRET (shared app secret).
import { createHash, createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { sql } from './db';
import { env, json, readCookie, type ScopeGroup } from './google';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = 'pulse_session';
const SESSION_DAYS = 180;

export type User = {
  id: string;
  email: string | null;
  name: string;
  hasGoogleHealth: boolean;
  /** Kinds of Google Health data the person chose not to share. */
  googleHealthMissing: ScopeGroup[];
  hasAppleIngest: boolean;
  lastIngestAt: string | null;
};

function sessionKey() {
  return createHash('sha256').update(`${env('GH_COOKIE_SECRET')}:session`).digest();
}

function sign(payload: string) {
  return createHmac('sha256', sessionKey()).update(payload).digest('base64url');
}

export function sessionCookie(userId: string) {
  const exp = Date.now() + SESSION_DAYS * 86400_000;
  const payload = `${userId}.${exp}`;
  const value = `${payload}.${sign(payload)}`;
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

export const clearSessionCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

/** User id from a valid, unexpired session cookie, else null. */
export function sessionUserId(req: Request): string | null {
  const raw = readCookie(req, SESSION_COOKIE);
  if (!raw) return null;
  const [id, exp, sig] = raw.split('.');
  if (!id || !exp || !sig) return null;
  const expected = Buffer.from(sign(`${id}.${exp}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(exp) < Date.now()) return null;
  return id;
}

export function publicUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: (row.email as string | null) ?? null,
    name: String(row.name ?? ''),
    hasGoogleHealth: !!row.google_health_token,
    googleHealthMissing: row.google_health_token && row.google_health_missing ? (String(row.google_health_missing).split(',') as ScopeGroup[]) : [],
    hasAppleIngest: !!row.ingest_token_hash,
    lastIngestAt: row.last_ingest_at ? new Date(row.last_ingest_at as string).toISOString() : null,
  };
}

export async function currentUser(req: Request) {
  const id = sessionUserId(req);
  if (!id) return null;
  const rows = await sql`SELECT * FROM users WHERE id = ${id}`;
  return rows[0] ?? null;
}

/** Runs the handler with the signed-in user's row, or returns 401. */
export async function withUser(req: Request, handler: (user: Record<string, unknown>) => Promise<Response>) {
  const user = await currentUser(req);
  if (!user) return json({ error: 'signed-out' }, { status: 401 });
  return handler(user);
}

// ---- Passwords ----------------------------------------------------------------------

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined) {
  if (!stored?.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(expected, actual);
}

export const newUserId = () => randomUUID();

export function normalizeEmail(email: unknown) {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function readJson<T>(req: Request): Promise<Partial<T>> {
  try {
    return (await req.json()) as Partial<T>;
  } catch {
    return {};
  }
}
