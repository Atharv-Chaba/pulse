// /api/google/:action
//   GET  login       Sign in with Google (account login; off unless GOOGLE_LOGIN_ENABLED)
//   GET  start       Connect Google Health for the signed-in user
//   GET  callback    OAuth return for both of the above
//   GET  days        ?from&to daily totals from Google Health (signed in)
//   POST disconnect  Revoke and forget Google Health access
// One function for all of these keeps the deployment under Vercel's function limit.
import { newUserId, publicUser, sessionCookie, sessionUserId, withUser } from '../_lib/auth';
import { DatabaseNotConfigured, sql } from '../_lib/db';
import {
  accessTokenFor,
  clearCookie,
  cookie,
  env,
  exchangeCode,
  googleConfigured,
  googleLoginEnabled,
  HEALTH_SCOPES,
  healthGet,
  HealthApiError,
  json,
  LOGIN_SCOPES,
  missingScopes,
  readCookie,
  ReauthRequired,
  redirectUri,
  SCOPE_GROUPS,
  seal,
  STATE_COOKIE,
  unseal,
} from '../_lib/google';
import { addDays, DAY_RE, NotLinked, readGoogleDays } from '../_lib/googleDays';
import { logError } from '../_lib/http';

const action = (req: Request) => new URL(req.url).pathname.split('/').pop() ?? '';

function redirect(req: Request, path: string, cookies: string[] = []) {
  const headers = new Headers({ Location: new URL(path, req.url).toString() });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

/** Screens Google Health sign-in may return to. */
const RETURN_TO = new Set(['connect', 'onboarding']);

/** What the browser that starts a sign-in keeps, encrypted, until Google sends it back. */
type Pending = { state: string; userId: string | null };

async function startOAuth(req: Request, purpose: 'login' | 'health', userId: string | null) {
  const ret = new URL(req.url).searchParams.get('return') ?? '';
  const back = RETURN_TO.has(ret) ? ret : 'connect';
  const state = `${purpose}.${crypto.randomUUID()}.${back}`;
  const pending: Pending = { state, userId };
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'),
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: (purpose === 'login' ? LOGIN_SCOPES : Object.values(HEALTH_SCOPES)).join(' '),
    state,
    ...(purpose === 'health' ? { access_type: 'offline', prompt: 'consent' } : { prompt: 'select_account' }),
  }).toString();
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Set-Cookie': cookie(STATE_COOKIE, await seal(JSON.stringify(pending)), 600) } });
}

async function readPending(req: Request): Promise<Pending | null> {
  const raw = await unseal(readCookie(req, STATE_COOKIE) ?? '');
  return raw ? (JSON.parse(raw) as Pending) : null;
}

/** The account for a Google identity, or null when its email already belongs to another Pulse account. */
async function googleAccount(info: { sub: string; email?: string; email_verified?: boolean; name?: string }) {
  const known = await sql`SELECT * FROM users WHERE google_sub = ${info.sub}`;
  if (known.length) return known[0];
  // Never link by email: Pulse doesn't verify addresses, so the existing account may be someone else's.
  const email = info.email_verified && info.email ? info.email.toLowerCase() : null;
  const name = (info.name ?? '').trim().slice(0, 60);
  const created = await sql`INSERT INTO users (id, email, name, google_sub) VALUES (${newUserId()}, ${email}, ${name}, ${info.sub})
    ON CONFLICT DO NOTHING RETURNING *`;
  if (created.length) return created[0];
  // Two sign-ins at once: the other one created it.
  return (await sql`SELECT * FROM users WHERE google_sub = ${info.sub}`)[0] ?? null;
}

async function callback(req: Request) {
  const url = new URL(req.url);
  const state = url.searchParams.get('state') ?? '';
  const [purpose, , ret] = state.split('.');
  const back = RETURN_TO.has(ret) ? ret : 'connect';
  const done = [clearCookie(STATE_COOKIE)];
  const fail = (reason: string) =>
    redirect(req, purpose === 'login' ? `/welcome?error=${reason}` : `/${back}?google=error&reason=${reason}`, done);

  const pending = await readPending(req);
  if (!state || state !== pending?.state) return fail('state');
  if (purpose === 'login' && !googleLoginEnabled()) return fail('setup');
  // Google Health goes to the account that asked for it, not whoever is signed in by now.
  const userId = sessionUserId(req);
  if (purpose === 'health' && !userId) return fail('signed-out');
  if (purpose === 'health' && userId !== pending.userId) return fail('state');
  if (url.searchParams.get('error')) return fail('denied');
  const code = url.searchParams.get('code');
  if (!code) return fail('state');

  try {
    const tokens = await exchangeCode(req, code);

    if (purpose === 'login') {
      const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }).then((r) => r.json() as Promise<{ sub?: string; email?: string; email_verified?: boolean; name?: string }>);
      if (!info.sub) return fail('server');
      const user = await googleAccount({ ...info, sub: info.sub });
      if (!user) return fail('exists');
      done.push(sessionCookie(String(user.id)));
      return redirect(req, '/', done);
    }

    // purpose === 'health': attach Google Health to the signed-in account.
    const missing = missingScopes(tokens.scope);
    if (missing.length === SCOPE_GROUPS.length) return fail('no-scopes');
    if (!tokens.refresh_token) return fail('no-refresh');
    try {
      await healthGet(tokens.access_token, 'users/me/identity');
    } catch (e) {
      if (e instanceof HealthApiError && e.notLinked) return fail('not-linked');
      throw e;
    }
    const saved = await sql`UPDATE users SET google_health_token = ${await seal(tokens.refresh_token)}, google_health_missing = ${missing.join(',')}
      WHERE id = ${userId} RETURNING id`;
    if (!saved.length) return fail('signed-out');
    return redirect(req, `/${back}?google=connected`, done);
  } catch (e) {
    logError('google callback', e);
    return fail(e instanceof DatabaseNotConfigured ? 'setup' : 'server');
  }
}

async function days(req: Request) {
  const url = new URL(req.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) return json({ error: 'bad-range' }, { status: 400 });
  if (addDays(from, 14) < addDays(to, 1)) return json({ error: 'range-too-long', max: 14 }, { status: 400 });

  return withUser(req, async (user) => {
    const sealed = user.google_health_token as string | null;
    try {
      const { token, missing } = await accessTokenFor(sealed);
      if (missing.length === SCOPE_GROUPS.length) throw new ReauthRequired('No Google Health permissions left');
      // Permissions can also be changed later, in the person's Google Account.
      if (missing.join(',') !== (user.google_health_missing ?? '')) {
        await sql`UPDATE users SET google_health_missing = ${missing.join(',')} WHERE id = ${user.id}`;
      }
      return json(await readGoogleDays(token, from, to, missing));
    } catch (e) {
      if (e instanceof ReauthRequired) {
        // Forget a dead token, unless a reconnect has already replaced it.
        if (e.revoked) await sql`UPDATE users SET google_health_token = NULL, google_health_missing = NULL WHERE id = ${user.id} AND google_health_token = ${sealed}`;
        return json({ error: 'reauth' }, { status: 401 });
      }
      if (e instanceof NotLinked) return json({ error: 'not-linked' }, { status: 409 });
      logError('google days', e);
      return json({ error: 'google', message: 'Google Health didn’t respond. Pulse will try again.' }, { status: 502 });
    }
  });
}

async function disconnect(req: Request) {
  return withUser(req, async (user) => {
    const refresh = user.google_health_token ? await unseal(String(user.google_health_token)) : null;
    if (refresh) {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refresh }),
      }).catch(() => {});
    }
    const rows = await sql`UPDATE users SET google_health_token = NULL, google_health_missing = NULL WHERE id = ${user.id} RETURNING *`;
    return json({ user: publicUser(rows[0]) });
  });
}

export async function GET(req: Request) {
  const a = action(req);
  if (a === 'login') return googleLoginEnabled() ? startOAuth(req, 'login', null) : redirect(req, '/welcome?error=setup');
  if (a === 'start') {
    if (!googleConfigured()) return redirect(req, '/connect?google=error&reason=setup');
    const userId = sessionUserId(req);
    return userId ? startOAuth(req, 'health', userId) : redirect(req, '/welcome');
  }
  if (a === 'callback') return googleConfigured() ? callback(req) : redirect(req, '/connect?google=error&reason=setup');
  if (a === 'days') return safe(() => days(req));
  return json({ error: 'not-found' }, { status: 404 });
}

export async function POST(req: Request) {
  if (action(req) === 'disconnect') return safe(() => disconnect(req));
  return json({ error: 'not-found' }, { status: 404 });
}

async function safe(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DatabaseNotConfigured) return json({ error: 'setup', message: 'Database not configured' }, { status: 503 });
    logError('google', e);
    return json({ error: 'server' }, { status: 500 });
  }
}
