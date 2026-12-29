// OAuth 2.1 for the Claude connector: public clients, PKCE S256, rotating refresh tokens.
// Registration is stateless (a client_id is a signed blob) and only Claude's own callback
// addresses are allowed. Codes and tokens are stored as sha256 hashes.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import { hashToken } from './auth';
import { sql } from './db';
import { env } from './google';

const REDIRECT_URIS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const DEFAULT_ORIGIN = 'https://pulse-healthapp.vercel.app';
const ACCESS_SECONDS = 3600;

/** The app's own origin, from config only: the Host header is never trusted. */
export function origin() {
  const raw = process.env.PULSE_ORIGIN;
  if (!raw) return DEFAULT_ORIGIN;
  const url = new URL(raw);
  const production = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) && !production;
  if (url.protocol !== 'https:' && !local) throw new Error('PULSE_ORIGIN must be https');
  return url.origin;
}

export const resourceUrl = () => `${origin()}/api/mcp`;

export class OAuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

// ---- Clients ------------------------------------------------------------------------

type Client = { name: string; redirects: string[] };

function signClient(payload: string) {
  const key = createHash('sha256').update(`${env('GH_COOKIE_SECRET')}:oauth-client`).digest();
  return createHmac('sha256', key).update(payload).digest('base64url');
}

export function registerClient(body: Record<string, unknown>) {
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || !uris.every((u) => REDIRECT_URIS.includes(u))) {
    throw new OAuthError('invalid_redirect_uri', 'Only Claude can connect to Pulse');
  }
  const redirects = [...new Set(uris as string[])];
  const raw = typeof body.client_name === 'string' ? body.client_name : '';
  const name = raw.replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 40) || 'Claude';
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ name, redirects, issuedAt, nonce: randomBytes(9).toString('base64url') })).toString('base64url');
  return {
    client_id: `${payload}.${signClient(payload)}`,
    client_id_issued_at: issuedAt,
    client_name: name,
    redirect_uris: redirects,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

function readClient(id: string | null): Client | null {
  if (!id || id.length > 2000) return null;
  const [payload, sig, extra] = id.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(signClient(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const c = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Client;
  return { name: c.name, redirects: c.redirects };
}

function requireClient(params: URLSearchParams) {
  const id = params.get('client_id');
  if (!id || !readClient(id)) throw new OAuthError('invalid_client', 'Unknown client', 401);
  return hashToken(id);
}

/** A repeated parameter is ambiguous, so it is refused (RFC 6749 section 3.1). */
function hasRepeats(params: URLSearchParams) {
  const keys = [...params.keys()];
  return new Set(keys).size !== keys.length;
}

const resourceOk = (params: URLSearchParams) => {
  const r = params.get('resource');
  return r === null || r.replace(/\/$/, '') === resourceUrl();
};

// ---- Authorize and consent ------------------------------------------------------------

export type AuthorizeRequest = { clientName: string; clientHash: string; redirectUri: string; challenge: string; state: string | null };

/** `bad`: never redirect. `redirect`: the address is Claude's, so the error goes back there. */
export type AuthorizeCheck = { kind: 'ok'; request: AuthorizeRequest } | { kind: 'redirect'; url: string } | { kind: 'bad' };

function backTo(redirectUri: string, state: string | null, params: Record<string, string>) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (state !== null) url.searchParams.set('state', state);
  url.searchParams.set('iss', origin());
  return url.toString();
}

export function checkAuthorize(query: string): AuthorizeCheck {
  if (query.length > 8000) return { kind: 'bad' };
  const p = new URLSearchParams(query);
  const id = p.get('client_id');
  const client = readClient(id);
  const redirectUri = p.get('redirect_uri');
  if (!id || !client || !redirectUri || hasRepeats(p)) return { kind: 'bad' };
  if (!client.redirects.includes(redirectUri) || !REDIRECT_URIS.includes(redirectUri)) return { kind: 'bad' };

  const state = p.get('state');
  const fail = (error: string): AuthorizeCheck => ({ kind: 'redirect', url: backTo(redirectUri, state, { error }) });
  if (p.get('response_type') !== 'code') return fail('unsupported_response_type');
  const challenge = p.get('code_challenge') ?? '';
  if (p.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return fail('invalid_request');
  if (!resourceOk(p)) return fail('invalid_target');
  return { kind: 'ok', request: { clientName: client.name, clientHash: hashToken(id), redirectUri, challenge, state } };
}

export const denied = (r: AuthorizeRequest) => backTo(r.redirectUri, r.state, { error: 'access_denied' });

/** Stores a 5-minute single-use code for this user and returns where to send them. */
export async function approve(userId: unknown, r: AuthorizeRequest) {
  const code = randomBytes(32).toString('base64url');
  // The approval screen says it can edit and delete, so approving turns that on.
  await sql`WITH s AS (INSERT INTO claude_settings (user_id, edit_enabled) VALUES (${userId}, true)
      ON CONFLICT (user_id) DO UPDATE SET edit_enabled = true)
    INSERT INTO oauth_codes (code_hash, user_id, client_hash, redirect_uri, challenge, expires_at)
    VALUES (${hashToken(code)}, ${userId}, ${r.clientHash}, ${r.redirectUri}, ${r.challenge}, now() + interval '5 minutes')`;
  return backTo(r.redirectUri, r.state, { code });
}

// ---- Tokens ---------------------------------------------------------------------------

const newTokens = () => ({ access: `pulse_at_${randomBytes(32).toString('base64url')}`, refresh: `pulse_rt_${randomBytes(32).toString('base64url')}` });

const tokenResponse = (t: ReturnType<typeof newTokens>) => ({
  access_token: t.access,
  token_type: 'Bearer',
  expires_in: ACCESS_SECONDS,
  refresh_token: t.refresh,
});

async function exchangeCode(p: URLSearchParams, clientHash: string) {
  const code = p.get('code');
  const redirectUri = p.get('redirect_uri');
  const verifier = p.get('code_verifier') ?? '';
  if (!code || !redirectUri || !verifier) throw new OAuthError('invalid_request', 'Missing code, redirect_uri or code_verifier');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const valid = /^[A-Za-z0-9._~-]{43,128}$/.test(verifier);
  const t = newTokens();
  const codeHash = hashToken(code);
  // Using the code, creating the grant and storing its tokens is one atomic statement.
  const rows = valid
    ? await sql`
      WITH c AS (
        UPDATE oauth_codes SET used_at = now(), grant_id = ${randomUUID()}::uuid
        WHERE code_hash = ${codeHash} AND used_at IS NULL AND expires_at > now()
          AND client_hash = ${clientHash} AND redirect_uri = ${redirectUri} AND challenge = ${challenge}
        RETURNING user_id, grant_id
      ), g AS (
        INSERT INTO oauth_grants (id, user_id, client_hash) SELECT grant_id, user_id, ${clientHash} FROM c
      ), a AS (
        INSERT INTO oauth_tokens (token_hash, grant_id, user_id, kind, expires_at)
        SELECT ${hashToken(t.access)}, grant_id, user_id, 'access', now() + interval '1 hour' FROM c
      ), r AS (
        INSERT INTO oauth_tokens (token_hash, grant_id, user_id, kind, expires_at)
        SELECT ${hashToken(t.refresh)}, grant_id, user_id, 'refresh', now() + interval '60 days' FROM c
      )
      SELECT user_id FROM c`
    : [];
  if (!rows.length) {
    // A code presented twice may have been stolen: end the grant it created.
    await sql`UPDATE oauth_grants SET revoked_at = now() WHERE revoked_at IS NULL
      AND id IN (SELECT grant_id FROM oauth_codes WHERE code_hash = ${codeHash} AND used_at IS NOT NULL)`;
    throw new OAuthError('invalid_grant', 'The code is invalid, expired or already used');
  }
  return tokenResponse(t);
}

async function refresh(p: URLSearchParams, clientHash: string) {
  const old = p.get('refresh_token');
  if (!old) throw new OAuthError('invalid_request', 'Missing refresh_token');
  const t = newTokens();
  const oldHash = hashToken(old);
  const rows = await sql`
    WITH o AS (
      UPDATE oauth_tokens t SET used_at = now() FROM oauth_grants g
      WHERE t.token_hash = ${oldHash} AND t.kind = 'refresh' AND t.used_at IS NULL AND t.expires_at > now()
        AND g.id = t.grant_id AND g.revoked_at IS NULL AND g.client_hash = ${clientHash}
      RETURNING t.grant_id, t.user_id
    ), a AS (
      INSERT INTO oauth_tokens (token_hash, grant_id, user_id, kind, expires_at)
      SELECT ${hashToken(t.access)}, grant_id, user_id, 'access', now() + interval '1 hour' FROM o
    ), r AS (
      INSERT INTO oauth_tokens (token_hash, grant_id, user_id, kind, expires_at)
      SELECT ${hashToken(t.refresh)}, grant_id, user_id, 'refresh', now() + interval '60 days' FROM o
    )
    SELECT user_id FROM o`;
  if (!rows.length) {
    // An already rotated token coming back means a copy leaked: end the whole grant.
    await sql`UPDATE oauth_grants SET revoked_at = now() WHERE revoked_at IS NULL
      AND id IN (SELECT grant_id FROM oauth_tokens WHERE token_hash = ${oldHash} AND kind = 'refresh' AND used_at IS NOT NULL)`;
    throw new OAuthError('invalid_grant', 'The refresh token is invalid, expired or already used');
  }
  return tokenResponse(t);
}

/** Runs with token requests (about hourly per connected user), so nothing needs a schedule. */
async function cleanup() {
  await sql`
    WITH c AS (DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day'),
      t AS (DELETE FROM oauth_tokens WHERE expires_at < now()),
      a AS (DELETE FROM mcp_audit WHERE created_at < now() - interval '30 days'),
      l AS (DELETE FROM claude_log_calls WHERE created_at < now() - interval '1 day'),
      p AS (DELETE FROM claude_photos WHERE status = 'done' AND done_at < now() - interval '30 days')
    DELETE FROM oauth_grants WHERE revoked_at < now() - interval '30 days' OR created_at < now() - interval '60 days'
      AND NOT EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = oauth_grants.id AND t.expires_at > now())`;
}

export async function token(p: URLSearchParams) {
  if (hasRepeats(p)) throw new OAuthError('invalid_request', 'Repeated parameter');
  const type = p.get('grant_type');
  if (!type) throw new OAuthError('invalid_request', 'Missing grant_type');
  if (type !== 'authorization_code' && type !== 'refresh_token') throw new OAuthError('unsupported_grant_type', 'Unsupported grant_type');
  const clientHash = requireClient(p);
  if (!resourceOk(p)) throw new OAuthError('invalid_target', 'Unknown resource');
  const res = type === 'authorization_code' ? await exchangeCode(p, clientHash) : await refresh(p, clientHash);
  await cleanup().catch(() => console.error('oauth cleanup failed'));
  return res;
}

/** RFC 7009: either token ends the grant; an unknown token is not an error. */
export async function revoke(p: URLSearchParams) {
  const clientHash = requireClient(p);
  const t = p.get('token');
  if (!t || hasRepeats(p)) throw new OAuthError('invalid_request', 'Missing token');
  await sql`UPDATE oauth_grants SET revoked_at = now() WHERE revoked_at IS NULL AND client_hash = ${clientHash}
    AND id IN (SELECT grant_id FROM oauth_tokens WHERE token_hash = ${hashToken(t)})`;
}

export async function revokeAll(userId: unknown) {
  await sql`WITH c AS (DELETE FROM oauth_codes WHERE user_id = ${userId})
    UPDATE oauth_grants SET revoked_at = now() WHERE user_id = ${userId} AND revoked_at IS NULL`;
}

/** The user behind a live access token, with their connector settings. */
export async function bearerUser(req: Request) {
  const t = /^Bearer\s+([A-Za-z0-9_-]{1,200})$/i.exec((req.headers.get('authorization') ?? '').trim())?.[1];
  if (!t) return null;
  const rows = await sql`
    SELECT t.user_id, COALESCE(s.enabled, true) AS enabled, COALESCE(s.write_enabled, true) AS write_enabled, COALESCE(s.edit_enabled, false) AS edit_enabled, s.tz
    FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id LEFT JOIN claude_settings s ON s.user_id = t.user_id
    WHERE t.token_hash = ${hashToken(t)} AND t.kind = 'access' AND t.expires_at > now() AND g.revoked_at IS NULL`;
  if (!rows.length) return null;
  const r = rows[0];
  return { userId: String(r.user_id), enabled: r.enabled === true, writeEnabled: r.write_enabled === true, editEnabled: r.edit_enabled === true, tz: (r.tz as string | null) ?? null };
}
