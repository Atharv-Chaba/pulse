// /api/google/:action
//   GET  login       Sign in with Google (account login)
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
  healthGet,
  HealthApiError,
  json,
  LOGIN_SCOPES,
  readCookie,
  ReauthRequired,
  redirectUri,
  SCOPES,
  seal,
  STATE_COOKIE,
  unseal,
} from '../_lib/google';
import { addDays, DAY_RE, NotLinked, readGoogleDays } from '../_lib/googleDays';

const action = (req: Request) => new URL(req.url).pathname.split('/').pop() ?? '';

function redirect(req: Request, path: string, cookies: string[] = []) {
  const headers = new Headers({ Location: new URL(path, req.url).toString() });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

function configured() {
  try {
    env('GOOGLE_CLIENT_ID');
    env('GOOGLE_CLIENT_SECRET');
    env('GH_COOKIE_SECRET');
    return true;
  } catch {
    return false;
  }
}

/** Screens Google Health sign-in may return to. */
const RETURN_TO = new Set(['connect', 'onboarding']);

function startOAuth(req: Request, purpose: 'login' | 'health') {
  const ret = new URL(req.url).searchParams.get('return') ?? '';
  const back = RETURN_TO.has(ret) ? ret : 'connect';
  const state = `${purpose}.${crypto.randomUUID()}.${back}`;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'),
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: (purpose === 'login' ? LOGIN_SCOPES : SCOPES).join(' '),
    state,
    ...(purpose === 'health' ? { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' } : { prompt: 'select_account' }),
  }).toString();
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Set-Cookie': cookie(STATE_COOKIE, state, 600) } });
}

async function callback(req: Request) {
  const url = new URL(req.url);
  const state = url.searchParams.get('state') ?? '';
  const [purpose, , ret] = state.split('.');
  const back = RETURN_TO.has(ret) ? ret : 'connect';
  const done = [clearCookie(STATE_COOKIE)];
  const fail = (reason: string) =>
    redirect(req, purpose === 'login' ? `/welcome?error=${reason}` : `/${back}?google=error&reason=${reason}`, done);

  if (url.searchParams.get('error')) return fail('denied');
  const code = url.searchParams.get('code');
  if (!code || !state || state !== readCookie(req, STATE_COOKIE)) return fail('state');

  try {
    const tokens = await exchangeCode(req, code);

    if (purpose === 'login') {
      const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }).then((r) => r.json() as Promise<{ sub?: string; email?: string; email_verified?: boolean; name?: string }>);
      if (!info.sub) return fail('server');
      const email = info.email_verified && info.email ? info.email.toLowerCase() : null;
      // Same person: match by Google id, else link to an existing email account.
      let rows = await sql`SELECT * FROM users WHERE google_sub = ${info.sub}`;
      if (!rows.length && email) {
        rows = await sql`UPDATE users SET google_sub = ${info.sub} WHERE email = ${email} RETURNING *`;
      }
      if (!rows.length) {
        rows = await sql`INSERT INTO users (id, email, name, google_sub) VALUES (${newUserId()}, ${email}, ${info.name ?? ''}, ${info.sub}) RETURNING *`;
      }
      done.push(sessionCookie(String(rows[0].id)));
      return redirect(req, '/', done);
    }

    // purpose === 'health': attach Google Health to the signed-in account.
    const userId = sessionUserId(req);
    if (!userId) return fail('signed-out');
    if (!tokens.refresh_token) return fail('no-refresh');
    try {
      await healthGet(tokens.access_token, 'users/me/identity');
    } catch (e) {
      if (e instanceof HealthApiError && e.body.includes('ACCOUNT_NOT_LINKED')) return fail('not-linked');
      throw e;
    }
    await sql`UPDATE users SET google_health_token = ${await seal(tokens.refresh_token)} WHERE id = ${userId}`;
    return redirect(req, `/${back}?google=connected`, done);
  } catch (e) {
    console.error('google callback', e);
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
    try {
      const token = await accessTokenFor(user.google_health_token as string | null);
      return json(await readGoogleDays(token, from, to));
    } catch (e) {
      if (e instanceof ReauthRequired) return json({ error: 'reauth', message: e.message }, { status: 401 });
      if (e instanceof NotLinked) return json({ error: 'not-linked' }, { status: 409 });
      console.error('google days', e);
      return json({ error: 'server', message: (e as Error).message }, { status: 500 });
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
    const rows = await sql`UPDATE users SET google_health_token = NULL WHERE id = ${user.id} RETURNING *`;
    return json({ user: publicUser(rows[0]) });
  });
}

export async function GET(req: Request) {
  const a = action(req);
  if ((a === 'login' || a === 'start') && !configured()) {
    return redirect(req, a === 'login' ? '/welcome?error=setup' : '/connect?google=error&reason=setup');
  }
  if (a === 'login') return startOAuth(req, 'login');
  if (a === 'start') return sessionUserId(req) ? startOAuth(req, 'health') : redirect(req, '/welcome');
  if (a === 'callback') return callback(req);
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
    console.error(e);
    return json({ error: 'server' }, { status: 500 });
  }
}
