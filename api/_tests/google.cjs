/* global module */
// Google sign-in and Google Health, with Google's servers replaced by a fake fetch.
// Response shapes follow https://developers.google.com/health/reference/rest/v4.
const SCOPE = 'https://www.googleapis.com/auth/googlehealth.';
const ALL_SCOPES = ['activity_and_fitness', 'health_metrics_and_measurements', 'sleep'].map((s) => `${SCOPE}${s}.readonly`).join(' ');
const SECRET_TEXT = 'raw google error text';

const date = (day) => ({ year: 2026, month: 12, day });
const rollup = (day, value) => ({ civilStartTime: { date: date(day), time: {} }, civilEndTime: { date: date(day + 1), time: {} }, ...value });
const night = (day, minutesAsleep, extra = {}) => ({
  sleep: {
    interval: { startTime: `2026-12-${day - 1}T18:00:00Z`, endTime: `2026-12-${day}T01:30:00Z`, startUtcOffset: '19800s', endUtcOffset: '19800s' },
    ...(minutesAsleep && { summary: { minutesAsleep: String(minutesAsleep) } }),
    ...extra,
  },
});

module.exports = async function googleTests({ ok, req, cookieOf, run, auth, google }) {
  // ---- Fake Google ----
  const g = {};
  const reset = () => Object.assign(g, { calls: [], token: {}, tokenStatus: 200, identity: null, user: {}, data: {}, fail: {} });
  reset();
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const failure = (status, reason) => reply({ error: { code: status, message: SECRET_TEXT, details: [{ reason }] } }, status);
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.map((x) => (x instanceof Error ? `${x.stack} ${JSON.stringify(x)}` : String(x))).join(' '));
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body ? JSON.parse(init.body) : null;
    g.calls.push({ url, body });
    if (url.href === 'https://oauth2.googleapis.com/token') {
      if (g.tokenStatus !== 200) return reply({ error_description: SECRET_TEXT, ...g.token }, g.tokenStatus);
      return reply({ access_token: 'at', expires_in: 3599, scope: ALL_SCOPES, ...(body.grant_type === 'authorization_code' && { refresh_token: 'rt' }), ...g.token });
    }
    if (url.href === 'https://oauth2.googleapis.com/revoke') return reply({});
    if (url.hostname === 'openidconnect.googleapis.com') return reply(g.user);
    if (url.hostname !== 'health.googleapis.com') throw new Error(`unexpected request to ${url.href}`);
    if (url.pathname === '/v4/users/me/identity') return g.identity ?? reply({ name: 'users/me/identity', healthUserId: '1' });
    const [, type, method] = url.pathname.match(/^\/v4\/users\/me\/dataTypes\/([a-z-]+)\/dataPoints(?::(\w+))?$/) ?? [];
    if (g.fail[type]) return failure(...g.fail[type]);
    const points = g.data[type] ?? [];
    return reply(method === 'dailyRollUp' ? { rollupDataPoints: points } : { dataPoints: points });
  };

  const signup = async (email) => cookieOf(await auth.POST(req('/api/auth/signup', 'POST', { email, password: 'test-pass-1', name: 'T' })));
  const me = async (cookie) => (await auth.GET(req('/api/auth/me', 'GET', null, cookie))).json();
  /** Starts a Google flow; returns where it went and the state and cookie to come back with. */
  const begin = async (action, session = {}) => {
    const r = await google.GET(req(`/api/google/${action}`, 'GET', null, session));
    const url = new URL(r.headers.get('location'));
    return { url, state: url.searchParams.get('state'), stateCookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  const finish = async ({ state, stateCookie }, session, query = 'code=c') => {
    const cookie = [stateCookie, session?.cookie].filter(Boolean).join('; ');
    const r = await google.GET(req(`/api/google/callback?state=${encodeURIComponent(state)}&${query}`, 'GET', null, { cookie }));
    const to = new URL(r.headers.get('location'));
    return { path: to.pathname, get: (k) => to.searchParams.get(k), cookies: r.headers.getSetCookie() };
  };
  const days = async (session, from = '2026-12-27', to = '2026-12-28') => {
    const r = await google.GET(req(`/api/google/days?from=${from}&to=${to}`, 'GET', null, session));
    const text = await r.text();
    const body = JSON.parse(text);
    return { status: r.status, text, body, day: Object.fromEntries((body.days ?? []).map((d) => [d.date.slice(-2), d])) };
  };
  const tokenCalls = () => g.calls.filter((c) => c.url.pathname === '/token').length;

  try {
    // ---- Switches ----
    const c = await signup('c@example.com');
    const d = await signup('d@example.com');
    let flags = await me(c);
    ok('no keys: neither Google feature', flags.google === false && flags.googleHealth === false);
    ok('no keys: callback refused', (await google.GET(req('/api/google/callback?state=login.x.connect&code=c'))).headers.get('location').includes('reason=setup'));
    process.env.GOOGLE_CLIENT_ID = 'test-client';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    flags = await me(c);
    ok('keys turn on Google Health only', flags.google === false && flags.googleHealth === true);
    ok('sign-in disabled by default', (await begin('login')).url.searchParams.get('error') === 'setup');

    process.env.GOOGLE_LOGIN_ENABLED = 'true';
    ok('sign-in flag', (await me({})).google === true);
    const early = await begin('login');
    delete process.env.GOOGLE_LOGIN_ENABLED;
    let r = await finish(early);
    ok('sign-in disabled at the callback too', r.path === '/welcome' && r.get('error') === 'setup' && tokenCalls() === 0);
    process.env.GOOGLE_LOGIN_ENABLED = 'true';

    // ---- Sign-in ----
    g.user = { sub: 'g-1', email: 'C@example.com', email_verified: true, name: 'Someone' };
    r = await finish(await begin('login'));
    ok('existing email refused', r.path === '/welcome' && r.get('error') === 'exists' && !r.cookies.some((x) => x.startsWith('pulse_session=')));
    ok('existing account not linked', (await run`SELECT google_sub FROM users WHERE email = 'c@example.com'`)[0].google_sub === null);
    g.user = { sub: 'g-2', email: 'new@example.com', email_verified: true, name: 'New' };
    r = await finish(await begin('login'));
    ok('new Google account', r.path === '/' && r.cookies.some((x) => x.startsWith('pulse_session=')));
    r = await finish(await begin('login'));
    ok('same Google account signs in again', r.path === '/' && (await run`SELECT id FROM users WHERE google_sub = 'g-2'`).length === 1);
    delete process.env.GOOGLE_LOGIN_ENABLED;

    // ---- Connecting Google Health ----
    const start = await begin('start', c);
    const asked = start.url.searchParams.get('scope').split(' ');
    ok('asks for three read-only scopes', start.url.host === 'accounts.google.com' && asked.join(' ') === ALL_SCOPES && start.url.searchParams.get('access_type') === 'offline');
    ok('signed-out start goes to welcome', (await begin('start')).url.pathname === '/welcome');
    reset();
    ok('state bound to user', (await finish(start, d)).get('reason') === 'state');
    ok('signed-out callback refused', (await finish(start)).get('reason') === 'signed-out');
    ok('foreign state refused', (await finish({ ...start, state: (await begin('start', c)).state }, c)).get('reason') === 'state');
    ok('forged state cookie refused', (await finish({ ...start, stateCookie: `gh_state=${start.state}` }, c)).get('reason') === 'state');
    ok('no code exchanged for those', tokenCalls() === 0 && !(await me(d)).user.hasGoogleHealth);
    ok('cancelled', (await finish(start, c, 'error=access_denied')).get('reason') === 'denied');
    g.token = { scope: '' };
    ok('nothing granted refused', (await finish(start, c)).get('reason') === 'no-scopes');
    g.token = {};
    g.identity = failure(400, 'ACCOUNT_NOT_LINKED');
    ok('no Google Health profile', (await finish(start, c)).get('reason') === 'not-linked');
    g.identity = failure(500, 'X');
    r = await finish(start, c);
    ok('Google error stays private', r.get('reason') === 'server' && !(await me(c)).user.hasGoogleHealth && !logs.join().includes(SECRET_TEXT));
    g.identity = null;
    g.token = { scope: `${SCOPE}activity_and_fitness.readonly ${SCOPE}health_metrics_and_measurements.readonly` };
    r = await finish(start, c);
    let { user } = await me(c);
    ok('partly granted still connects', r.path === '/connect' && r.get('google') === 'connected' && user.hasGoogleHealth && user.googleHealthMissing.join() === 'sleep');
    ok('refresh token stored encrypted', !(await run`SELECT google_health_token FROM users WHERE email = 'c@example.com'`)[0].google_health_token.includes('rt'));

    // ---- Reading days ----
    g.data = { steps: [rollup(28, { steps: { countSum: '4000' } })], sleep: [night(28, 400)] };
    let x = await days(c);
    ok('withheld data is not requested', !g.calls.some((k) => k.url.pathname.includes('/sleep/')) && x.day['28'].steps === 4000 && x.day['28'].sleepMin === null);
    g.token = {};
    g.data = {
      steps: [rollup(28, { steps: { countSum: '8123' } }), rollup(27, { steps: { countSum: '0' } })],
      'active-energy-burned': [rollup(28, { activeEnergyBurned: { kcalSum: 412.4 } })],
      'total-calories': [rollup(28, { totalCalories: { kcalSum: 2100.2 } })],
      weight: [rollup(20, { weight: { weightGramsAvg: 80250 } }), rollup(21, {})],
      'daily-resting-heart-rate': [{ dailyRestingHeartRate: { date: date(28), beatsPerMinute: '55' } }],
      'daily-heart-rate-variability': [{ dailyHeartRateVariability: { date: date(28), averageHeartRateVariabilityMilliseconds: 48.6 } }],
      sleep: [night(28, 407, { metadata: { mainSleep: true } }), night(28, 450), night(28, 60, { metadata: { nap: true } })],
    };
    g.calls = [];
    x = await days(c);
    ok('granting more later is noticed', (await me(c)).user.googleHealthMissing.length === 0);
    ok('a full day', JSON.stringify(x.day['28']) === JSON.stringify({ date: '2026-12-28', steps: 8123, activeKcal: 412, restingKcal: 1688, sleepMin: 407, hrv: 49, restingHr: 55 }));
    ok('main sleep only', x.day['28'].sleepMin === 407);
    ok('true zero kept, missing is null', x.day['27'].steps === 0 && x.day['27'].activeKcal === null && x.day['27'].hrv === null);
    ok('weigh-ins', JSON.stringify(x.body.weights) === '[{"date":"2026-12-20","kg":80.3}]');
    const sent = Object.fromEntries(g.calls.filter((k) => k.url.pathname.includes('/dataTypes/')).map((k) => [k.url.pathname.split('/')[5], k]));
    ok('page sizes', sent['total-calories'].body.pageSize === 14 && sent.steps.body.pageSize === 90 && sent.sleep.url.searchParams.get('pageSize') === '25');
    ok('snake case filters', sent['daily-resting-heart-rate'].url.searchParams.get('filter') === 'daily_resting_heart_rate.date >= "2026-12-27" AND daily_resting_heart_rate.date < "2026-12-29"');
    ok('sleep is reconciled across all sources', sent.sleep.url.pathname.endsWith('/dataPoints:reconcile') && !JSON.stringify(g.calls.map((k) => [k.url.search, k.body])).includes('dataSourceFamily'));

    // Samsung Health through Health Connect: no active energy, resting heart rate or HRV, and thin sleep records.
    const hc = { dataSource: { platform: 'HEALTH_CONNECT', application: { packageName: 'com.sec.android.app.shealth' } } };
    g.data = {
      steps: [rollup(28, { steps: { countSum: '6500' } }), rollup(27, {})],
      'active-energy-burned': [rollup(28, {})],
      'total-calories': [rollup(28, { totalCalories: { kcalSum: 1900 } })],
      sleep: [
        { ...hc, ...night(28, 0) },
        { ...hc, ...night(28, 0, { summary: { minutesAsleep: '0', stagesSummary: [{ type: 'LIGHT', minutes: '200' }, { type: 'DEEP', minutes: '80' }, { type: 'AWAKE', minutes: '30' }] } }) },
      ],
    };
    x = await days(c);
    ok('Samsung-style data', x.status === 200 && x.day['28'].steps === 6500 && x.body.failed.length === 0);
    ok('missing metrics are never zero', ['activeKcal', 'restingKcal', 'hrv', 'restingHr'].every((k) => x.day['28'][k] === null) && x.day['27'].steps === null);
    ok('duplicate sleep counted once', x.day['28'].sleepMin === 450);
    g.data.sleep = [g.data.sleep[1]];
    ok('sleep from its stages', (await days(c)).day['28'].sleepMin === 280);

    // ---- Failures ----
    g.fail = { steps: [503, 'X'] };
    x = await days(c);
    ok('one failure is named, the rest kept', x.status === 200 && x.body.failed.join() === 'steps' && x.day['28'].steps === null && x.day['28'].sleepMin === 280);
    g.fail = Object.fromEntries([...Object.keys(sent)].map((k) => [k, [503, 'X']]));
    x = await days(c);
    ok('total failure is an error, not empty days', x.status === 502 && !x.text.includes(SECRET_TEXT));
    g.fail = { steps: [400, 'ACCOUNT_NOT_LINKED'] };
    ok('unlinked later', (await days(c)).status === 409);
    g.fail = {};
    g.tokenStatus = 401;
    g.token = { error: 'invalid_client' };
    ok('our own setup error keeps the connection', (await days(c)).status === 502 && (await me(c)).user.hasGoogleHealth);
    g.tokenStatus = 400;
    g.token = { error: 'invalid_grant' };
    x = await days(c);
    ok('revoked token asks to reconnect', x.status === 401 && x.body.error === 'reauth' && !x.text.includes(SECRET_TEXT));
    ok('revoked token forgotten', !(await me(c)).user.hasGoogleHealth);
    ok('Google error text never logged', !logs.join().includes(SECRET_TEXT));
    ok('signed-out days refused', (await days({})).body.error === 'signed-out');

    reset();
    await finish(await begin('start', c), c);
    r = await google.POST(req('/api/google/disconnect', 'POST', {}, c));
    ({ user } = await r.json());
    ok('disconnect revokes and forgets', !user.hasGoogleHealth && g.calls.some((k) => k.url.pathname === '/revoke' && k.body.token === 'rt'));
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_LOGIN_ENABLED']) delete process.env[k];
  }
};
