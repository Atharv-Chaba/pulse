// Reads and atomic writes of a user's app data for the Claude connector.
// Shapes mirror src/store/types.ts.
import { createHash } from 'node:crypto';

import { sql } from './db';
import { addDays, DAY_RE } from './googleDays';

export type MealSlot = 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner';
export type FoodItem = { name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number };
export type Meal = { id: string; date: string; time: string; slot: MealSlot; title: string; items: FoodItem[]; source: string };
export type Workout = {
  id: string;
  date: string;
  name: string;
  startedAt?: number;
  finishedAt?: number;
  exercises: { name: string; unit?: 'reps' | 'sec' | 'min'; sets: { kg: number; reps: number; done: boolean }[] }[];
  source?: 'plan' | 'log';
  by?: 'claude';
};
export type Health = { date: string; steps: number; activeKcal: number; restingKcal: number; sleepMin: number; hrv: number; restingHr: number };
export type AppState = {
  goals: Record<string, number> | null;
  profile: Record<string, unknown> | null;
  program: { name: string; focus: string; exercises: Record<string, unknown>[] }[] | null;
  meals: Meal[];
  workouts: Workout[];
  waterMl: Record<string, number>;
  weights: { date: string; kg: number }[];
  health: Record<string, Health>;
};

export const SLOTS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;
export const isSlot = (v: unknown): v is MealSlot => SLOTS.includes(v as MealSlot);
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
/** A real calendar date: 2026-02-30 is refused. */
export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// ---- Time zones -----------------------------------------------------------------------

export function validTz(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function localNow(tz: string, at = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Epoch ms of a wall-clock time in a zone (checked twice, for days when the offset changes). */
export function zonedMs(date: string, time: string, tz: string) {
  const want = Date.parse(`${date}T${time}:00Z`);
  let at = want;
  for (let i = 0; i < 2; i++) {
    const l = localNow(tz, at);
    at += want - Date.parse(`${l.date}T${l.time}:00Z`);
  }
  return at;
}

// ---- Reading --------------------------------------------------------------------------

const list = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]).filter((x) => x && typeof x === 'object') : []);
const record = <T>(v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>) : {});

/** The user's data without the sample history the app ships with. */
export async function loadState(userId: string): Promise<AppState> {
  const [rows, uploads] = await Promise.all([
    sql`SELECT data FROM user_state WHERE user_id = ${userId}`,
    sql`SELECT * FROM health_days WHERE user_id = ${userId} ORDER BY date DESC LIMIT 400`,
  ]);
  const d = record<unknown>(rows[0]?.data);
  const removed = new Set(Array.isArray(d.removed) ? d.removed : []);

  const health = Object.fromEntries(Object.entries(record<Health & { source: string }>(d.health)).filter(([, h]) => h && h.source !== 'sample'));
  const weights = new Map(list<{ date: string; kg: number }>(d.weights).map((w) => [w.date, w.kg]));
  // Apple Health uploads the app hasn't pulled in yet.
  for (const r of uploads) {
    const date = String(r.date);
    if (!health[date] || health[date].source === 'applehealth') {
      health[date] = {
        date,
        steps: Number(r.steps),
        activeKcal: Number(r.active_kcal),
        restingKcal: Number(r.resting_kcal),
        sleepMin: Number(r.sleep_min),
        hrv: Number(r.hrv),
        restingHr: Number(r.resting_hr),
        source: 'applehealth',
      };
    }
    if (r.weight_kg && !weights.has(date)) weights.set(date, Math.round(Number(r.weight_kg) * 10) / 10);
  }
  return {
    goals: d.goals ? record<number>(d.goals) : null,
    profile: d.profile ? record<unknown>(d.profile) : null,
    program: Array.isArray(d.program) ? d.program : null,
    meals: list<Meal>(d.meals).filter((m) => !removed.has(m.id)),
    workouts: list<Workout>(d.workouts).filter((w) => !removed.has(w.id) && !String(w.id).startsWith('seed-')),
    waterMl: record<number>(d.waterMl),
    weights: [...weights].map(([date, kg]) => ({ date, kg })).sort((a, b) => a.date.localeCompare(b.date)),
    health,
  };
}

export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400_000;
export { addDays };

// ---- Writing --------------------------------------------------------------------------
// Every write is one statement: the upsert locks the user's row and edits its latest copy, so
// parallel calls and app saves can't lose each other's entries.

export type LogWrite =
  | { field: 'meals'; entry: Meal }
  | { field: 'workouts'; entry: Workout }
  | { field: 'waterMl'; date: string; ml: number }
  | { field: 'weights'; entry: { date: string; kg: number } };

/** Room left under the app's own 2 MB save limit. */
const MAX_STATE = 1_900_000;

export async function stateFull(userId: string) {
  const rows = await sql`SELECT octet_length(data::text) > ${MAX_STATE}::int AS full FROM user_state WHERE user_id = ${userId}`;
  return rows[0]?.full === true;
}

/**
 * Applies one log entry unless the same call already ran within two minutes.
 * Returns the first call's result text in that case.
 */
export async function writeLog(userId: string, call: string, w: LogWrite, result: string): Promise<{ repeated: boolean; result: string }> {
  const key = createHash('sha256').update(call).digest('hex');
  const date = w.field === 'waterMl' ? w.date : '';
  const ml = w.field === 'waterMl' ? w.ml : 0;
  const entry = JSON.stringify(w.field === 'waterMl' ? {} : w.entry);
  // Settings-like values bump savedAt by one so other devices take them; logs merge by id.
  const bump = w.field === 'waterMl' || w.field === 'weights' ? 1 : 0;
  const first = JSON.stringify({ savedAt: bump, [w.field]: w.field === 'waterMl' ? { [date]: ml } : [w.entry] });
  const rows = await sql`
    WITH claim AS (
      INSERT INTO claude_log_calls AS c (user_id, key, result) VALUES (${userId}, ${key}, ${result})
      ON CONFLICT (user_id, key) DO UPDATE SET result = EXCLUDED.result, created_at = now()
        WHERE c.created_at < now() - interval '2 minutes'
      RETURNING user_id
    ), saved AS (
      INSERT INTO user_state AS s (user_id, data, updated_at)
      SELECT user_id, ${first}::jsonb, date_trunc('milliseconds', now()) FROM claim
      ON CONFLICT (user_id) DO UPDATE SET
        data = s.data
          || jsonb_build_object(${w.field}::text, CASE ${w.field}::text
            WHEN 'waterMl' THEN
              CASE WHEN jsonb_typeof(s.data->'waterMl') = 'object' THEN s.data->'waterMl' ELSE '{}'::jsonb END
              || jsonb_build_object(${date}::text, COALESCE((s.data->'waterMl'->>${date}::text)::numeric, 0) + ${ml}::int)
            WHEN 'weights' THEN (
              SELECT jsonb_agg(x ORDER BY x->>'date') FROM (
                SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.data->'weights') = 'array' THEN s.data->'weights' ELSE '[]'::jsonb END) x
                  WHERE x->>'date' IS DISTINCT FROM ${entry}::jsonb->>'date'
                UNION ALL SELECT ${entry}::jsonb
              ) w)
            ELSE CASE WHEN jsonb_typeof(s.data->${w.field}::text) = 'array' THEN s.data->${w.field}::text ELSE '[]'::jsonb END
              || jsonb_build_array(${entry}::jsonb)
            END)
          || jsonb_build_object('savedAt', COALESCE((s.data->>'savedAt')::numeric, 0) + ${bump}::int),
        updated_at = GREATEST(EXCLUDED.updated_at, date_trunc('milliseconds', s.updated_at) + interval '1 millisecond')
      RETURNING user_id
    )
    SELECT (SELECT count(*) FROM claim)::int AS claimed, (SELECT count(*) FROM saved)::int AS saved`;
  if (Number(rows[0].claimed)) return { repeated: false, result };
  const prior = await sql`SELECT result FROM claude_log_calls WHERE user_id = ${userId} AND key = ${key}`;
  return { repeated: true, result: String(prior[0]?.result ?? result) };
}

export type PhotoSave = { status: 'saved' | 'existing'; meal: Meal } | { status: 'removed' } | { status: 'missing' };

/** Saves a photo's meal, marks the photo done and erases its image, once per photo. */
export async function savePhotoMeal(userId: string, photoId: string, m: { id: string; title: string; items: FoodItem[] }): Promise<PhotoSave> {
  const entry = JSON.stringify({ ...m, source: 'claude' });
  const rows = await sql`
    WITH p AS (
      UPDATE claude_photos SET status = 'done', image = NULL, note = '', meal_id = ${m.id}, done_at = now()
      WHERE id = ${photoId} AND user_id = ${userId} AND status = 'waiting'
      RETURNING user_id, ${entry}::jsonb || jsonb_build_object('date', date, 'time', time, 'slot', slot) AS meal
    ), saved AS (
      INSERT INTO user_state AS s (user_id, data, updated_at)
      SELECT user_id, jsonb_build_object('savedAt', 0, 'meals', jsonb_build_array(meal)), date_trunc('milliseconds', now()) FROM p
      ON CONFLICT (user_id) DO UPDATE SET
        data = s.data || jsonb_build_object('meals',
          CASE WHEN jsonb_typeof(s.data->'meals') = 'array' THEN s.data->'meals' ELSE '[]'::jsonb END || (EXCLUDED.data->'meals')),
        updated_at = GREATEST(EXCLUDED.updated_at, date_trunc('milliseconds', s.updated_at) + interval '1 millisecond')
      RETURNING user_id
    )
    SELECT p.meal FROM p, saved`;
  if (rows.length) return { status: 'saved', meal: rows[0].meal as Meal };

  const done = await sql`SELECT meal_id FROM claude_photos WHERE id = ${photoId} AND user_id = ${userId} AND status = 'done'`;
  if (!done.length) return { status: 'missing' };
  const meal = (await loadState(userId)).meals.find((x) => x.id === done[0].meal_id);
  return meal ? { status: 'existing', meal } : { status: 'removed' };
}
