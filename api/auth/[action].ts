// /api/auth/:action
//   POST signup  {email, password, name}
//   POST login   {email, password}
//   POST logout
//   GET  me      the signed-in user, or 401; either way, whether Google sign-in (google) and
//                Google Health (googleHealth) are available
import {
  clearSessionCookie,
  currentUser,
  hashPassword,
  newUserId,
  normalizeEmail,
  publicUser,
  readJson,
  sessionCookie,
  verifyPassword,
} from '../_lib/auth';
import { DatabaseNotConfigured, sql } from '../_lib/db';
import { googleConfigured, googleLoginEnabled, json } from '../_lib/google';

const action = (req: Request) => new URL(req.url).pathname.split('/').pop() ?? '';

async function signup(req: Request) {
  const body = await readJson<{ email: string; password: string; name: string }>(req);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
  if (!email) return json({ error: 'bad-email', message: 'Enter a valid email address.' }, { status: 400 });
  if (password.length < 8) return json({ error: 'weak-password', message: 'Use at least 8 characters.' }, { status: 400 });

  const existing = await sql`SELECT id FROM users WHERE email = ${email}`;
  if (existing.length) return json({ error: 'exists', message: 'An account with this email already exists. Log in instead.' }, { status: 409 });
  const rows = await sql`INSERT INTO users (id, email, name, password_hash) VALUES (${newUserId()}, ${email}, ${name}, ${await hashPassword(password)}) RETURNING *`;
  return json({ user: publicUser(rows[0]) }, { headers: { 'Set-Cookie': sessionCookie(String(rows[0].id)) } });
}

async function login(req: Request) {
  const body = await readJson<{ email: string; password: string }>(req);
  const email = normalizeEmail(body.email);
  const rows = email ? await sql`SELECT * FROM users WHERE email = ${email}` : [];
  const ok = rows[0] && (await verifyPassword(String(body.password ?? ''), rows[0].password_hash as string | null));
  if (!ok) {
    const googleOnly = googleLoginEnabled() && rows[0] && !rows[0].password_hash && rows[0].google_sub;
    return json(
      { error: 'bad-login', message: googleOnly ? 'This account uses Google sign-in. Tap “Continue with Google”.' : 'Email or password is incorrect.' },
      { status: 401 }
    );
  }
  return json({ user: publicUser(rows[0]) }, { headers: { 'Set-Cookie': sessionCookie(String(rows[0].id)) } });
}

async function me(req: Request) {
  // Touch the database first, so a deployment without one reports "setup" (the app then
  // keeps working on-device) instead of sending everyone to a sign-up that can't succeed.
  await sql`SELECT 1`;
  const user = await currentUser(req);
  const offers = { google: googleLoginEnabled(), googleHealth: googleConfigured() };
  if (!user) return json({ error: 'signed-out', ...offers }, { status: 401 });
  return json({ user: publicUser(user), ...offers });
}

async function run(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DatabaseNotConfigured) return json({ error: 'setup', message: 'The Pulse database isn’t set up yet.' }, { status: 503 });
    console.error('auth', e);
    return json({ error: 'server', message: 'Something went wrong. Try again.' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  if (action(req) === 'me') return run(() => me(req));
  return json({ error: 'not-found' }, { status: 404 });
}

export async function POST(req: Request) {
  const a = action(req);
  if (a === 'signup') return run(() => signup(req));
  if (a === 'login') return run(() => login(req));
  if (a === 'logout') return json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie } });
  return json({ error: 'not-found' }, { status: 404 });
}
