// /api/health/:action (Apple Health via an iPhone Shortcut)
//   POST   key     create or replace the user's personal sync key; returns it once
//   DELETE key     turn Apple Health sync off
//   POST   ingest  called by the Shortcut: Authorization: Bearer <key>, body = one day or {days:[…]}
//   GET    days    ?from&to stored days for the signed-in user (+ weigh-ins)
import { randomBytes } from 'node:crypto';

import { hashToken, publicUser, readJson, withUser } from '../_lib/auth';
import { DatabaseNotConfigured, sql } from '../_lib/db';
import { json } from '../_lib/google';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const action = (req: Request) => new URL(req.url).pathname.split('/').pop() ?? '';

/** Shortcuts sends numbers as numbers or strings (sometimes with commas); accept both. */
function num(v: unknown, max: number) {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

type DayIn = Record<string, unknown>;

const whole = (n: number | null) => (n === null ? null : Math.round(n));

/** One uploaded day. Null means the field wasn't sent, so what's stored stays. */
function parseDay(d: DayIn, fallbackDate: string) {
  const date = typeof d.date === 'string' && DAY_RE.test(d.date.trim()) ? d.date.trim() : fallbackDate;
  const sleepMin = num(d.sleepMin, 1440) ?? (num(d.sleepHours, 24) !== null ? num(d.sleepHours, 24)! * 60 : null);
  return {
    date,
    steps: whole(num(d.steps, 200000)),
    activeKcal: whole(num(d.activeKcal, 20000)),
    restingKcal: whole(num(d.restingKcal, 10000)),
    sleepMin: whole(sleepMin),
    hrv: whole(num(d.hrv, 500)),
    restingHr: whole(num(d.restingHr, 250)),
    weightKg: num(d.weightKg, 500) || null,
  };
}

async function ingest(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  const key = auth.replace(/^Bearer\s+/i, '').trim();
  if (!key) return json({ error: 'missing-key' }, { status: 401 });
  const users = await sql`SELECT id FROM users WHERE ingest_token_hash = ${hashToken(key)}`;
  if (!users.length) return json({ error: 'bad-key', message: 'Sync key not recognised. Copy a new one from Pulse.' }, { status: 401 });
  const userId = users[0].id;

  const body = await readJson<{ days: DayIn[] } & DayIn>(req);
  const list: DayIn[] = Array.isArray(body.days) ? body.days.slice(0, 31) : [body as DayIn];
  const today = new Date().toISOString().slice(0, 10);
  const saved: string[] = [];
  for (const raw of list) {
    const d = parseDay(raw, today);
    // Steps and calories can truly be 0. Sleep, HRV and heart rate can't: there it means no reading.
    await sql`
      INSERT INTO health_days (user_id, date, source, steps, active_kcal, resting_kcal, sleep_min, hrv, resting_hr, weight_kg, updated_at)
      VALUES (${userId}, ${d.date}, 'applehealth', ${d.steps ?? 0}, ${d.activeKcal ?? 0}, ${d.restingKcal ?? 0}, ${d.sleepMin ?? 0}, ${d.hrv ?? 0}, ${d.restingHr ?? 0}, ${d.weightKg}, now())
      ON CONFLICT (user_id, date) DO UPDATE SET
        source = 'applehealth',
        steps = COALESCE(${d.steps}::int, health_days.steps),
        active_kcal = COALESCE(${d.activeKcal}::int, health_days.active_kcal),
        resting_kcal = COALESCE(${d.restingKcal}::int, health_days.resting_kcal),
        sleep_min = CASE WHEN EXCLUDED.sleep_min > 0 THEN EXCLUDED.sleep_min ELSE health_days.sleep_min END,
        hrv = CASE WHEN EXCLUDED.hrv > 0 THEN EXCLUDED.hrv ELSE health_days.hrv END,
        resting_hr = CASE WHEN EXCLUDED.resting_hr > 0 THEN EXCLUDED.resting_hr ELSE health_days.resting_hr END,
        weight_kg = COALESCE(EXCLUDED.weight_kg, health_days.weight_kg),
        updated_at = now()`;
    saved.push(d.date);
  }
  await sql`UPDATE users SET last_ingest_at = now() WHERE id = ${userId}`;
  return json({ ok: true, saved });
}

async function days(req: Request) {
  const url = new URL(req.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) return json({ error: 'bad-range' }, { status: 400 });
  return withUser(req, async (user) => {
    const rows = await sql`SELECT * FROM health_days WHERE user_id = ${user.id} AND date >= ${from} AND date <= ${to} ORDER BY date`;
    const weightRows = await sql`SELECT date, weight_kg FROM health_days WHERE user_id = ${user.id} AND weight_kg IS NOT NULL ORDER BY date DESC LIMIT 365`;
    return json({
      days: rows.map((r) => ({
        date: r.date,
        steps: r.steps,
        activeKcal: r.active_kcal,
        restingKcal: r.resting_kcal,
        sleepMin: r.sleep_min,
        hrv: r.hrv,
        restingHr: r.resting_hr,
      })),
      weights: weightRows.map((r) => ({ date: r.date, kg: Math.round(Number(r.weight_kg) * 10) / 10 })),
      lastIngestAt: user.last_ingest_at ? new Date(user.last_ingest_at as string).toISOString() : null,
    });
  });
}

async function createKey(req: Request) {
  return withUser(req, async (user) => {
    const key = randomBytes(24).toString('base64url');
    const rows = await sql`UPDATE users SET ingest_token_hash = ${hashToken(key)} WHERE id = ${user.id} RETURNING *`;
    return json({ key, user: publicUser(rows[0]) });
  });
}

async function deleteKey(req: Request) {
  return withUser(req, async (user) => {
    const rows = await sql`UPDATE users SET ingest_token_hash = NULL WHERE id = ${user.id} RETURNING *`;
    return json({ user: publicUser(rows[0]) });
  });
}

async function run(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DatabaseNotConfigured) return json({ error: 'setup' }, { status: 503 });
    console.error('health', e);
    return json({ error: 'server' }, { status: 500 });
  }
}

export function GET(req: Request) {
  if (action(req) === 'days') return run(() => days(req));
  return json({ error: 'not-found' }, { status: 404 });
}

export function POST(req: Request) {
  const a = action(req);
  if (a === 'ingest') return run(() => ingest(req));
  if (a === 'key') return run(() => createKey(req));
  return json({ error: 'not-found' }, { status: 404 });
}

export function DELETE(req: Request) {
  if (action(req) === 'key') return run(() => deleteKey(req));
  return json({ error: 'not-found' }, { status: 404 });
}
