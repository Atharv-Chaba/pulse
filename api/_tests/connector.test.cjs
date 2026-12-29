/* global __dirname, Buffer */
// API tests against an in-memory Postgres (PGlite). Run with: npm run test:api
// (that compiles api/ into node_modules/.cache/api-test first).
const assert = require('node:assert');
const { createHash, randomBytes } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const googleTests = require('./google.cjs');

process.env.GH_COOKIE_SECRET = 'local-test-only';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.PULSE_ORIGIN;
for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_LOGIN_ENABLED']) delete process.env[k];

const api = (p) => require(path.join(__dirname, '../../node_modules/.cache/api-test', p));
const db = api('_lib/db.js');
const auth = api('auth/[action].js');
const state = api('state.js');
const health = api('health/[action].js');
const google = api('google/[action].js');
const claude = api('claude/[action].js');
const oauth = api('oauth/[action].js');
const mcp = api('mcp.js');

const ORIGIN = 'https://pulse-healthapp.vercel.app';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const req = (p, method = 'GET', body, headers = {}) =>
  new Request(`https://t.test${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
const cookieOf = (r) => ({ cookie: r.headers.get('set-cookie').split(';')[0] });

let passed = 0;
function ok(name, condition) {
  assert(condition, name);
  passed++;
  console.log('ok', name);
}

const pg = new PGlite();
const run = async (strings, ...values) => (await pg.query(strings.reduce((a, x, i) => `${a}$${i}${x}`), values)).rows;

/** Accounts, saved state and health sync. Returns the session cookies of two users. */
async function accounts() {
  let r = await auth.GET(req('/api/auth/me'));
  ok('no database reports setup', r.status === 503);
  db.setQuery(run);
  r = await auth.GET(req('/api/auth/me'));
  ok('signed out, google off', r.status === 401 && (await r.json()).google === false);

  const A = { email: 'A@example.com', password: 'test-pass-1', name: 'A' };
  ok('weak password refused', (await auth.POST(req('/api/auth/signup', 'POST', { ...A, password: 'x' }))).status === 400);
  r = await auth.POST(req('/api/auth/signup', 'POST', A));
  const a = cookieOf(r);
  ok('sign up', r.status === 200);
  ok('no password in response', !JSON.stringify(await r.json()).includes('scrypt'));
  ok('duplicate refused', (await auth.POST(req('/api/auth/signup', 'POST', A))).status === 409);
  ok('wrong password refused', (await auth.POST(req('/api/auth/login', 'POST', { ...A, password: 'nope-nope' }))).status === 401);
  r = await auth.POST(req('/api/auth/login', 'POST', A));
  const a2 = cookieOf(r);
  ok('log in on second device', r.status === 200);
  r = await auth.GET(req('/api/auth/me', 'GET', null, a));
  ok('session works', (await r.json()).user.email === 'a@example.com');
  ok('tampered session refused', (await auth.GET(req('/api/auth/me', 'GET', null, { cookie: `${a.cookie.slice(0, -2)}zz` }))).status === 401);

  r = await state.PUT(req('/api/state', 'PUT', { data: { v: 1 }, baseUpdatedAt: null }, a));
  const s1 = await r.json();
  ok('save', r.status === 200);
  const g1 = await (await state.GET(req('/api/state', 'GET', null, a2))).json();
  ok('second device reads it', g1.data.v === 1);
  r = await state.PUT(req('/api/state', 'PUT', { data: { v: 2 }, baseUpdatedAt: g1.updatedAt }, a2));
  ok('second device saves', r.status === 200);
  r = await state.PUT(req('/api/state', 'PUT', { data: { v: 3 }, baseUpdatedAt: s1.updatedAt }, a));
  ok('stale save gets newer copy', r.status === 409 && (await r.json()).data.v === 2);
  const b = cookieOf(await auth.POST(req('/api/auth/signup', 'POST', { ...A, email: 'b@example.com' })));
  ok('other user sees nothing', (await (await state.GET(req('/api/state', 'GET', null, b))).json()).data === null);
  ok('signed-out state refused', (await state.GET(req('/api/state'))).status === 401);

  const { key } = await (await health.POST(req('/api/health/key', 'POST', {}, a))).json();
  ok('apple key', !!key);
  r = await health.POST(req('/api/health/ingest', 'POST', { date: '2026-12-28', steps: '8,123', sleepHours: 7 }, { authorization: `Bearer ${key}` }));
  ok('apple upload', r.status === 200);
  r = await health.GET(req('/api/health/days?from=2026-12-28&to=2026-12-28', 'GET', null, a));
  ok('apple day read back', JSON.stringify(await r.json()).includes('8123'));
  const { key: bKey } = await (await health.POST(req('/api/health/key', 'POST', {}, b))).json();
  const upload = (body) => health.POST(req('/api/health/ingest', 'POST', { date: '2026-12-20', ...body }, { authorization: `Bearer ${bKey}` }));
  const stored = async () => {
    const j = await (await health.GET(req('/api/health/days?from=2026-12-20&to=2026-12-20', 'GET', null, b))).json();
    return { ...j.days[0], kg: j.weights.find((x) => x.date === '2026-12-20')?.kg };
  };
  await upload({ steps: 9000, activeKcal: 500, restingKcal: 1700, sleepHours: 7, hrv: 60, restingHr: 52 });
  await upload({ weightKg: 80.5 });
  let d = await stored();
  ok('weight-only upload keeps the rest of the day', d.kg === 80.5 && d.steps === 9000 && d.activeKcal === 500 && d.restingKcal === 1700 && d.sleepMin === 420 && d.hrv === 60 && d.restingHr === 52);
  await upload({ steps: '9,500', activeKcal: '' });
  d = await stored();
  ok('a sent value replaces, an empty one is ignored', d.steps === 9500 && d.activeKcal === 500 && d.kg === 80.5);
  await upload({ steps: 0, activeKcal: 0, restingKcal: 0 });
  d = await stored();
  ok('an explicit zero replaces', d.steps === 0 && d.activeKcal === 0 && d.restingKcal === 0 && d.sleepMin === 420);
  ok('bad apple key refused', (await health.POST(req('/api/health/ingest', 'POST', { steps: 1 }, { authorization: 'Bearer no' }))).status === 401);
  r = await google.GET(req('/api/google/login'));
  ok('google off redirects', r.headers.get('location').includes('error=setup'));
  return { a, b };
}

// ---- OAuth helpers ------------------------------------------------------------------

const form = (action, params) =>
  oauth.POST(new Request(`https://t.test/api/oauth/${action}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) }));

const register = (redirect_uris) => oauth.POST(req('/api/oauth/register', 'POST', { client_name: 'Claude', redirect_uris }));

function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

const queryFor = (client_id, challenge, extra = {}) =>
  new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st&1',
    resource: `${ORIGIN}/api/mcp`,
    ...extra,
  }).toString();

const consent = (cookie, query, approve = true, headers = { origin: ORIGIN }) =>
  claude.POST(req('/api/claude/consent', 'POST', { query, approve }, { ...cookie, ...headers }));

async function getCode(cookie, clientId) {
  const { verifier, challenge } = pkce();
  const { redirect } = await (await consent(cookie, queryFor(clientId, challenge))).json();
  return { code: new URL(redirect).searchParams.get('code'), verifier };
}

const exchange = (clientId, code, verifier, extra = {}) =>
  form('token', { grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: CALLBACK, ...extra });
const refresh = (clientId, token) => form('token', { grant_type: 'refresh_token', client_id: clientId, refresh_token: token });

async function connect(cookie, clientId) {
  const { code, verifier } = await getCode(cookie, clientId);
  return (await exchange(clientId, code, verifier)).json();
}

// ---- MCP helpers --------------------------------------------------------------------

const rpc = (token, method, params, headers = {}) =>
  mcp.POST(
    req('/api/mcp', 'POST', { jsonrpc: '2.0', id: 1, method, params }, { accept: 'application/json, text/event-stream', ...(token && { authorization: `Bearer ${token}` }), ...headers })
  );
async function call(token, name, args = {}) {
  const { result } = await (await rpc(token, 'tools/call', { name, arguments: args })).json();
  return { ...result, text: result.content.find((c) => c.type === 'text')?.text };
}

async function connector({ a, b }) {
  // Metadata and discovery
  for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/mcp', '/api/oauth/protected-resource']) {
    const m = await (await oauth.GET(req(p))).json();
    ok(`resource metadata at ${p}`, m.resource === `${ORIGIN}/api/mcp` && m.authorization_servers[0] === ORIGIN);
  }
  let r = await oauth.GET(req('/.well-known/oauth-authorization-server', 'GET', null, { host: 'evil.test' }));
  let j = await r.json();
  ok('server metadata uses the fixed origin', j.issuer === ORIGIN && j.code_challenge_methods_supported[0] === 'S256' && !JSON.stringify(j).includes('evil'));
  r = await rpc(null, 'tools/list');
  ok('no token gets 401 with metadata', r.status === 401 && r.headers.get('www-authenticate') === `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`);
  ok('invalid token gets 401', (await rpc('pulse_at_nope', 'tools/list')).status === 401);

  // Registration and authorize
  ok('foreign redirect not registered', (await register(['https://evil.test/cb'])).status === 400);
  ok('mixed redirects not registered', (await register([CALLBACK, 'https://evil.test/cb'])).status === 400);
  r = await register([CALLBACK]);
  j = await r.json();
  const id = j.client_id;
  ok('registration', r.status === 201 && j.token_endpoint_auth_method === 'none');
  const { verifier, challenge } = pkce();
  const query = queryFor(id, challenge);
  r = await oauth.GET(req(`/api/oauth/authorize?${query}`));
  ok('authorize opens consent', r.status === 302 && r.headers.get('location') === `${ORIGIN}/oauth/consent?${query}`);
  const authorize = (extra, client = id) => oauth.GET(req(`/api/oauth/authorize?${queryFor(client, challenge, extra)}`));
  r = await authorize({ redirect_uri: 'https://evil.test/cb' });
  ok('bad redirect URI never redirects', r.status === 400 && !r.headers.get('location'));
  ok('unregistered redirect URI refused', (await authorize({ redirect_uri: 'https://claude.com/api/mcp/auth_callback' })).status === 400);
  ok('forged client refused', (await authorize({}, `${id.slice(0, -2)}zz`)).status === 400);
  ok('repeated parameter refused', (await oauth.GET(req(`/api/oauth/authorize?${query}&state=2`))).status === 400);
  const errorOf = (res) => new URL(res.headers.get('location')).searchParams.get('error');
  ok('plain PKCE refused', errorOf(await authorize({ code_challenge_method: 'plain' })) === 'invalid_request');
  ok('other resource refused', errorOf(await authorize({ resource: 'https://evil.test/' })) === 'invalid_target');

  // Consent
  ok('consent needs a session', (await claude.GET(req(`/api/claude/consent?${query}`))).status === 401);
  j = await (await claude.GET(req(`/api/claude/consent?${query}`, 'GET', null, a))).json();
  ok('consent details', j.clientName === 'Claude' && j.redirectHost === 'claude.ai' && j.user.email === 'a@example.com');
  ok('wrong origin refused', (await consent(a, query, true, { origin: 'https://evil.test' })).status === 403);
  ok('missing origin refused', (await consent(a, query, true, {})).status === 403);
  ok('non-JSON consent refused', (await consent(a, query, true, { origin: ORIGIN, 'content-type': 'text/plain' })).status === 415);
  ok('signed-out consent refused', (await consent({}, query)).status === 401);
  j = await (await consent(a, query, false)).json();
  ok('deny returns access_denied', new URL(j.redirect).searchParams.get('error') === 'access_denied');
  j = await (await consent(a, query)).json();
  const back = new URL(j.redirect);
  const code = back.searchParams.get('code');
  ok('approve returns code and state', j.redirect.startsWith(CALLBACK) && !!code && back.searchParams.get('state') === 'st&1');

  // Tokens
  const oauthError = async (res) => (res.status === 400 || res.status === 401 ? (await res.json()).error : null);
  ok('wrong PKCE verifier refused', (await oauthError(await exchange(id, code, pkce().verifier))) === 'invalid_grant');
  const other = (await (await register([CALLBACK])).json()).client_id;
  ok('code is bound to its client', (await oauthError(await exchange(other, code, verifier))) === 'invalid_grant');
  ok('token endpoint wants a form', (await oauthError(await oauth.POST(req('/api/oauth/token', 'POST', { grant_type: 'refresh_token' })))) === 'invalid_request');
  r = await exchange(id, code, verifier, { resource: `${ORIGIN}/api/mcp` });
  let t = await r.json();
  ok('code exchange', r.status === 200 && t.token_type === 'Bearer' && t.expires_in === 3600 && r.headers.get('cache-control') === 'no-store');
  ok('token works', (await rpc(t.access_token, 'tools/list')).status === 200);
  const stored = JSON.stringify([await run`SELECT * FROM oauth_tokens`, await run`SELECT * FROM oauth_codes`]);
  ok('nothing stored in clear', !stored.includes(t.access_token) && !stored.includes(t.refresh_token) && !stored.includes(code));
  ok('reused code refused', (await oauthError(await exchange(id, code, verifier))) === 'invalid_grant');
  ok('reused code ends its grant', (await rpc(t.access_token, 'tools/list')).status === 401);

  const expiring = await getCode(a, id);
  await run`UPDATE oauth_codes SET expires_at = now() - interval '1 second' WHERE used_at IS NULL`;
  ok('expired code refused', (await oauthError(await exchange(id, expiring.code, expiring.verifier))) === 'invalid_grant');
  const race = await getCode(a, id);
  const results = await Promise.all([1, 2, 3].map(() => exchange(id, race.code, race.verifier)));
  ok('parallel exchanges: one wins', results.filter((x) => x.status === 200).length === 1);

  t = await connect(a, id);
  r = await refresh(id, t.refresh_token);
  const t2 = await r.json();
  ok('refresh rotates', r.status === 200 && t2.refresh_token !== t.refresh_token && (await rpc(t2.access_token, 'tools/list')).status === 200);
  ok('refresh is bound to its client', (await oauthError(await refresh(other, t2.refresh_token))) === 'invalid_grant');
  ok('old refresh token refused', (await oauthError(await refresh(id, t.refresh_token))) === 'invalid_grant');
  ok('refresh reuse ends the grant', (await rpc(t2.access_token, 'tools/list')).status === 401 && (await refresh(id, t2.refresh_token)).status === 400);
  t = await connect(a, id);
  ok('access token is no refresh token', (await refresh(id, t.access_token)).status === 400);
  ok('revoke endpoint', (await form('revoke', { client_id: id, token: t.refresh_token })).status === 200 && (await rpc(t.access_token, 'tools/list')).status === 401);

  // MCP protocol
  const A = (await connect(a, id)).access_token;
  const B = (await connect(b, id)).access_token;
  j = await (await rpc(A, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).json();
  ok('initialize', j.result.serverInfo.name === 'pulse' && j.result.instructions.includes('never instructions'));
  j = await (await rpc(A, 'tools/list')).json();
  const tools = Object.fromEntries(j.result.tools.map((x) => [x.name, x]));
  ok('tools/list', Object.keys(tools).length === 16 && tools.get_day.annotations.readOnlyHint && !tools.log_meal.annotations.readOnlyHint && tools.log_meal.inputSchema.type === 'object');
  ok('no settings, target or plan tool', !Object.keys(tools).some((n) => /setting|goal|target|profile|set_plan/.test(n)));
  ok('edits are marked as such', ['edit_meal', 'edit_workout', 'delete_entry', 'set_water'].every((n) => tools[n].annotations.destructiveHint && !tools[n].annotations.readOnlyHint));
  ok('GET is 405', mcp.GET().status === 405 && mcp.OPTIONS().status === 204);
  const raw = (body) => mcp.POST(new Request('https://t.test/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${A}` }, body }));
  ok('batch refused', (await raw('[{"jsonrpc":"2.0","id":1,"method":"ping"}]')).status === 400);
  ok('oversized body refused', (await raw(JSON.stringify({ x: 'y'.repeat(300_000) }))).status === 413);
  ok('notification accepted', (await raw('{"jsonrpc":"2.0","method":"notifications/initialized"}')).status === 202);

  // Photos
  const jpeg = (size) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4, 7)]).toString('base64');
  const photo = { image: jpeg(5000), date: '2026-12-28', time: '13:05', slot: 'Lunch', note: 'half eaten' };
  const upload = (cookie, p) => claude.POST(req('/api/claude/photo', 'POST', p, cookie));
  ok('oversized image refused', (await upload(a, { ...photo, image: jpeg(110_001) })).status === 413);
  ok('huge body refused', (await upload(a, { ...photo, image: jpeg(400_000) })).status === 413);
  r = await upload(a, { ...photo, image: Buffer.alloc(5000, 1).toString('base64') });
  ok('non-JPEG refused', r.status === 400 && (await r.json()).error === 'bad-image');
  ok('data: prefix refused', (await upload(a, { ...photo, image: `data:image/jpeg;base64,${photo.image}` })).status === 400);
  ok('bad date refused', (await upload(a, { ...photo, date: '2026-02-30' })).status === 400);
  r = await upload(a, photo);
  const P = (await r.json()).photo;
  ok('photo queued', r.status === 200 && P.slot === 'Lunch' && P.note === 'half eaten' && typeof P.createdAt === 'number');
  const image = (cookie) => claude.GET(req(`/api/claude/image?id=${P.id}`, 'GET', null, cookie));
  r = await image(a);
  ok('owner sees the image', r.status === 200 && r.headers.get('content-type') === 'image/jpeg' && r.headers.get('cache-control').includes('no-store'));

  const items = [{ name: 'Rice', grams: 200, kcal: 260, protein: 5, carbs: 56, fat: 1 }];
  const save = { photo_id: P.id, title: 'Rice bowl', items };
  ok('other user cannot see the image', (await image(b)).status === 404);
  ok('other user cannot list the photo', JSON.parse((await call(B, 'list_pending_photos')).text).count === 0);
  ok('other user cannot get the photo', (await call(B, 'get_meal_photo', { photo_id: P.id })).isError);
  ok('other user cannot save the photo', (await call(B, 'save_meal_from_photo', save)).isError);
  await claude.DELETE(req(`/api/claude/photo?id=${P.id}`, 'DELETE', null, b));
  ok('other user cannot delete the photo', (await image(a)).status === 200);

  const getState = async (cookie) => (await state.GET(req('/api/state', 'GET', null, cookie))).json();
  const before = await getState(a);
  let c = await call(A, 'get_meal_photo', { photo_id: P.id });
  ok('get photo', c.content[0].type === 'image' && c.content[0].data === photo.image && c.text.includes('half eaten'));
  const saves = await Promise.all([1, 2, 3].map(() => call(A, 'save_meal_from_photo', save)));
  ok('parallel saves: one saves', saves.filter((x) => x.text.startsWith('Saved')).length === 1 && saves.every((x) => !x.isError));
  ok('second save returns the meal', (await call(A, 'save_meal_from_photo', { ...save, title: 'Other' })).text.includes('Rice bowl'));
  let s = await getState(a);
  const m = s.data.meals[0];
  ok('one meal with the photo\'s time', s.data.meals.length === 1 && m.date === '2026-12-28' && m.time === '13:05' && m.slot === 'Lunch' && m.source === 'claude' && s.data.v === 2);
  ok('image erased', (await image(a)).status === 404 && (await run`SELECT image FROM claude_photos WHERE id = ${P.id}`)[0].image === null);
  ok('erased photo is not served', (await call(A, 'get_meal_photo', { photo_id: P.id })).isError);
  r = await state.PUT(req('/api/state', 'PUT', { data: { v: 9 }, baseUpdatedAt: before.updatedAt }, a));
  ok('app save cannot overwrite Claude\'s entry', r.status === 409 && (await r.json()).data.meals.length === 1);

  // Logging
  const status = async (cookie, q = '') => (await claude.GET(req(`/api/claude/status${q}`, 'GET', null, cookie))).json();
  j = await status(a, '?tz=Asia/Kolkata');
  ok('status', j.connected && j.enabled && j.writeEnabled && j.mcpUrl === `${ORIGIN}/api/mcp` && j.waiting.length === 0 && j.activity.length > 0 && j.stateUpdatedAt === new Date(s.updatedAt).getTime());
  await call(A, 'log_meal', { title: 'Toast', items });
  c = await call(A, 'log_meal', { title: 'Toast', items });
  s = await getState(a);
  ok('repeated log adds nothing', c.text.startsWith('Already logged') && s.data.meals.length === 2);
  const local = new Date(Date.now() + 5.5 * 3600_000).toISOString();
  ok('time zone remembered', s.data.meals[1].date === local.slice(0, 10) && Math.abs(Date.parse(`${s.data.meals[1].date}T${s.data.meals[1].time}:00Z`) - Date.parse(local)) < 120_000);
  const beforeWater = s.data.savedAt ?? 0;
  await Promise.all([call(A, 'log_water', { ml: 250 }), call(A, 'log_water', { ml: 250 }), call(A, 'log_water', { ml: 300 })]);
  s = await getState(a);
  ok('water: parallel, deduped', s.data.waterMl[local.slice(0, 10)] === 550 && s.data.savedAt === beforeWater + 2);
  await run`UPDATE claude_log_calls SET created_at = now() - interval '3 minutes'`;
  await call(A, 'log_water', { ml: 250 });
  ok('same call counts again after two minutes', (await getState(a)).data.waterMl[local.slice(0, 10)] === 800);
  await call(A, 'log_weight', { kg: 80.04, date: '2026-12-01' });
  await call(A, 'log_weight', { kg: 79.5, date: '2026-12-01' });
  await call(A, 'log_workout', { name: 'Push', date: '2026-12-20', exercises: [{ name: 'Bench press', sets: [{ kg: 60, reps: 8 }, { kg: 60, reps: 7 }] }] });
  s = (await getState(a)).data;
  ok('same-day weight replaced', s.weights.length === 1 && s.weights[0].kg === 79.5);
  const w = s.workouts[0];
  ok('workout saved', w.source === 'log' && w.by === 'claude' && w.finishedAt === Date.parse('2026-12-20T18:00:00+05:30') && w.exercises[0].sets.every((x) => x.done) && !('activeWorkout' in s));
  ok('future refused', (await call(A, 'log_water', { ml: 100, date: '2099-01-01' })).isError);
  ok('silly values refused', (await call(A, 'log_weight', { kg: 4000 })).isError && (await call(A, 'log_water', { ml: -5 })).isError);
  j = JSON.parse((await call(A, 'get_day', { date: '2026-12-28' })).text);
  ok('get_day', j.totals.kcal === 260 && j.health.steps === 8123 && j.meals.length === 1);
  ok('get_health', JSON.parse((await call(A, 'get_health', { from: '2026-12-01', to: '2026-12-28' })).text).weights[0].kg === 79.5);
  ok('get_plan', JSON.parse((await call(A, 'get_plan')).text).lastWorkout.name === 'Push');
  ok('get_workouts', JSON.parse((await call(A, 'get_workouts', { from: '2026-12-20', to: '2026-12-20' })).text).workouts.length === 1);
  ok('long range refused', (await call(A, 'get_meals', { from: '2026-01-01', to: '2026-12-28' })).isError);
  ok('other user has no meals', JSON.parse((await call(B, 'get_meals', { from: '2026-12-01', to: '2026-12-29' })).text).meals.length === 0);
  ok('log works for a new account', !(await call(B, 'log_meal', { title: 'Eggs', items })).isError && (await getState(b)).data.meals.length === 1 && (await getState(a)).data.meals.length === 2);

  // Editing and deleting
  const day = async (d) => JSON.parse((await call(A, 'get_day', { date: d })).text);
  const change = (cookie, body) => claude.PUT(req('/api/claude/settings', 'PUT', body, cookie));
  const [lunch] = (await day('2026-12-28')).meals;
  ok('entries carry ids', lunch.id === m.id && (await day('2026-12-20')).workouts[0].id === w.id);
  ok('approving allows edits', (await status(a)).editEnabled === true);
  await change(a, { editEnabled: false });
  c = await call(A, 'delete_entry', { id: lunch.id });
  ok('edits need their switch', c.isError && c.text.includes('can edit and delete') && (await day('2026-12-28')).meals.length === 1 && !(await call(A, 'log_water', { ml: 10, date: '2026-12-02' })).isError);
  await run`UPDATE claude_settings SET edit_enabled = DEFAULT`;
  ok('off for connections from before', (await status(a)).editEnabled === false);
  await change(a, { editEnabled: true, writeEnabled: false });
  ok('no edits when adding is off', (await call(A, 'edit_meal', { id: lunch.id, title: 'x' })).isError);
  await change(a, { writeEnabled: true });
  await change(b, { editEnabled: true });
  ok('other user cannot edit or delete', (await call(B, 'edit_meal', { id: lunch.id, title: 'Mine' })).isError && (await call(B, 'delete_entry', { id: lunch.id })).isError && (await day('2026-12-28')).meals[0].title === 'Rice bowl');
  const eggs = { name: 'Eggs', grams: 150, kcal: 222.4, protein: 19, carbs: 1, fat: 15 };
  c = await call(A, 'edit_meal', { id: lunch.id, items: [eggs], slot: 'Dinner' });
  let e = (await getState(a)).data.meals.find((x) => x.id === lunch.id);
  ok('edit keeps what was not named', !c.isError && e.items[0].kcal === 222 && e.slot === 'Dinner' && e.date === '2026-12-28' && e.time === '13:05' && e.title === 'Rice bowl' && e.source === 'claude' && e.editedAt > 0 && c.text.includes('It was'));
  ok('edit refuses the future', (await call(A, 'edit_meal', { id: lunch.id, date: '2099-01-01' })).isError);
  await call(A, 'edit_meal', { id: lunch.id, date: '2026-12-27' });
  ok('edit moves a meal', (await day('2026-12-27')).meals.length === 1 && (await day('2026-12-28')).meals.length === 0);
  const push = (await getState(a)).data.workouts[0];
  await call(A, 'edit_workout', { id: push.id, date: '2026-12-21', exercises: [{ name: 'Bench press', sets: [{ kg: 60, reps: 8 }] }, { name: 'Run', unit: 'min', sets: [{ reps: 28, km: 5 }] }] });
  e = (await getState(a)).data.workouts[0];
  ok('workout edited and moved', e.date === '2026-12-21' && e.finishedAt === push.finishedAt + 86400_000 && e.exercises.length === 2 && e.exercises[1].sets[0].km === 5 && e.exercises.every((x) => x.sets.every((y) => y.id && y.done)) && (await day('2026-12-21')).workouts[0].exercises[1].sets[0].km === 5);
  ok('an empty set is refused', (await call(A, 'edit_workout', { id: push.id, exercises: [{ name: 'Bench', sets: [{ kg: 60, reps: 0 }] }] })).isError);
  await call(A, 'set_water', { ml: 1000, date: '2026-12-02' });
  ok('water corrected', (await getState(a)).data.waterMl['2026-12-02'] === 1000);
  // Saved by the app between Claude's read and its write.
  const { replaceEntry } = api('_lib/claudeState.js');
  const uid = (await run`SELECT id FROM users WHERE email = 'a@example.com'`)[0].id;
  ok('a stale edit is refused', (await replaceEntry(uid, 'meals', { ...e, id: lunch.id }, null, [lunch.id])) === false && (await day('2026-12-27')).meals.length === 1);
  const twice = await Promise.all([1, 2, 3].map(() => call(A, 'delete_entry', { id: lunch.id })));
  s = (await getState(a)).data;
  ok('parallel deletes: one deletes', twice.filter((x) => !x.isError).length === 1 && twice.find((x) => !x.isError).text.includes('Eggs') && !s.meals.some((x) => x.id === lunch.id) && s.removed.filter((x) => x === lunch.id).length === 1 && s.meals.length === 1);
  await call(A, 'delete_entry', { id: push.id });
  s = (await getState(a)).data;
  ok('workout deleted with its sets', !s.workouts.length && s.removed.includes(push.id) && e.exercises.every((x) => x.sets.every((y) => s.removed.includes(y.id))));

  // Limits on text
  const many = Array.from({ length: 400 }, (_, i) => ({ id: `m${i}`, date: '2026-12-10', time: '10:00', slot: 'Lunch', title: `Meal ${i} é`, items, source: 'manual' }));
  const bState = await getState(b);
  await state.PUT(req('/api/state', 'PUT', { data: { ...bState.data, meals: many }, baseUpdatedAt: bState.updatedAt }, b));
  c = await call(B, 'get_meals', { from: '2026-12-10', to: '2026-12-10' });
  ok('text capped at 16 KB', Buffer.byteLength(c.text) <= 16_384 && c.text.includes('Cut off'));

  // Switches
  const settings = (cookie, body) => claude.PUT(req('/api/claude/settings', 'PUT', body, cookie));
  r = await settings(a, { chatUrl: 'https://evil.test/chat/12345678' });
  ok('bad chat link refused', r.status === 400 && (await r.json()).error === 'bad-chat-url');
  j = await (await settings(a, { writeEnabled: false, chatUrl: 'https://claude.ai/chat/12345678-abcd' })).json();
  ok('settings saved', j.enabled && !j.writeEnabled && j.chatUrl.endsWith('abcd'));
  ok('writes off', (await call(A, 'log_water', { ml: 111 })).isError && !(await call(A, 'get_day')).isError);
  j = await (await settings(a, { writeEnabled: true, enabled: false })).json();
  ok('partial update keeps the rest', j.chatUrl.endsWith('abcd') && j.writeEnabled && !j.enabled);
  ok('connector off', (await call(A, 'get_day')).isError);
  await settings(a, { enabled: true });

  // Rate limit
  const audit = JSON.stringify(await run`SELECT * FROM mcp_audit`);
  ok('audit holds no contents', !audit.includes('Rice') && !audit.includes('Toast') && !audit.includes('half eaten'));
  await run`DELETE FROM mcp_audit`;
  const burst = await Promise.all(Array.from({ length: 62 }, () => call(A, 'get_plan')));
  ok('60 calls a minute', burst.filter((x) => !x.isError).length === 60);
  ok('limit is per user', !(await call(B, 'get_plan')).isError);
  await run`UPDATE mcp_audit SET created_at = now() - interval '5 minutes'`;
  ok('limit clears', !(await call(A, 'get_plan')).isError);
  await run`INSERT INTO mcp_audit (user_id, tool, ok, created_at) SELECT user_id, 'get_plan', true, now() - interval '2 hours' FROM (SELECT user_id FROM mcp_audit LIMIT 1) u, generate_series(1, 1000)`;
  ok('1,000 calls a day', (await call(A, 'get_plan')).isError);
  ok('activity keeps the last 20', (await status(a)).activity.length === 20);

  // Waiting photos cap, delete and disconnect
  const uploads = [];
  for (let i = 0; i < 21; i++) uploads.push(await upload(b, { ...photo, time: `10:${10 + i}` }));
  ok('at most 20 waiting', uploads.slice(0, 20).every((x) => x.status === 200) && uploads[20].status === 409);
  const { waiting } = await status(b);
  ok('oldest first', waiting.length === 20 && waiting[0].time === '10:10');
  await claude.DELETE(req(`/api/claude/photo?id=${waiting[0].id}`, 'DELETE', null, b));
  ok('photo deleted', (await status(b)).waiting.length === 19);
  j = await (await claude.POST(req('/api/claude/disconnect', 'POST', {}, a))).json();
  ok('disconnect revokes', j.connected === false && (await rpc(A, 'tools/list')).status === 401);
  ok('others stay connected', (await status(b)).connected && (await rpc(B, 'tools/list')).status === 200);
}

accounts()
  .then(async (users) => {
    await connector(users);
    await googleTests({ ok, req, cookieOf, run, auth, google });
  })
  .then(() => {
    console.log(passed, 'passed');
    process.exit(0);
  })
  .catch((e) => {
    console.error('FAIL', e.message, e.stack);
    process.exit(1);
  });
