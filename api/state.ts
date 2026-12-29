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

      const current = await sql`SELECT data, updated_at FROM user_state WHERE user_id = ${user.id}`;
      if (current.length) {
        const serverAt = new Date(current[0].updated_at as string).getTime();
        const base = body.baseUpdatedAt ? new Date(body.baseUpdatedAt).getTime() : 0;
        if (serverAt > base) {
          return json({ error: 'conflict', data: current[0].data, updatedAt: new Date(serverAt).toISOString() }, { status: 409 });
        }
      }
      const rows = await sql`
        INSERT INTO user_state (user_id, data, updated_at) VALUES (${user.id}, ${text}::jsonb, now())
        ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
        RETURNING updated_at`;
      return json({ updatedAt: new Date(rows[0].updated_at as string).toISOString() });
    })
  );
}
