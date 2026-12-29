// /api/state: the signed-in user's app data (profile, plan, logs) as one JSON document.
//   GET → { data, updatedAt }   (data is null for a new account)
//   PUT { data, baseUpdatedAt } → { updatedAt }, or 409 { data, updatedAt } when another
//       device saved since baseUpdatedAt; the client merges and retries.
import { readJson, withUser } from './_lib/auth';
import { DatabaseNotConfigured, sql } from './_lib/db';
import { json } from './_lib/google';

const MAX_BYTES = 2_000_000;

async function run(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DatabaseNotConfigured) return json({ error: 'setup' }, { status: 503 });
    console.error('state', e);
    return json({ error: 'server' }, { status: 500 });
  }
}

export function GET(req: Request) {
  return run(() =>
    withUser(req, async (user) => {
      const rows = await sql`SELECT data, updated_at FROM user_state WHERE user_id = ${user.id}`;
      if (!rows.length) return json({ data: null, updatedAt: null });
      return json({ data: rows[0].data, updatedAt: new Date(rows[0].updated_at as string).toISOString() });
    })
  );
}

export function PUT(req: Request) {
  return run(() =>
    withUser(req, async (user) => {
      const body = await readJson<{ data: unknown; baseUpdatedAt: string | null }>(req);
      if (!body.data || typeof body.data !== 'object') return json({ error: 'bad-data' }, { status: 400 });
      const text = JSON.stringify(body.data);
      if (text.length > MAX_BYTES) return json({ error: 'too-large' }, { status: 413 });

      // Compared and saved in one statement, so an entry Claude adds meanwhile is never overwritten.
      // Clients hold milliseconds, so updated_at always moves on by at least one.
      const at = body.baseUpdatedAt ? new Date(body.baseUpdatedAt).getTime() : 0;
      const base = new Date(Number.isFinite(at) ? at : 0).toISOString();
      const rows = await sql`
        INSERT INTO user_state (user_id, data, updated_at) VALUES (${user.id}, ${text}::jsonb, date_trunc('milliseconds', now()))
        ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data,
          updated_at = GREATEST(EXCLUDED.updated_at, date_trunc('milliseconds', user_state.updated_at) + interval '1 millisecond')
        WHERE date_trunc('milliseconds', user_state.updated_at) <= ${base}::timestamptz
        RETURNING updated_at`;
      if (!rows.length) {
        const current = await sql`SELECT data, updated_at FROM user_state WHERE user_id = ${user.id}`;
        return json({ error: 'conflict', data: current[0].data, updatedAt: new Date(current[0].updated_at as string).toISOString() }, { status: 409 });
      }
      return json({ updatedAt: new Date(rows[0].updated_at as string).toISOString() });
    })
  );
}
