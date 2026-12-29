// Postgres access for the API routes. Production uses Neon (DATABASE_URL, added by
// Vercel's Neon integration); tests inject an in-memory PGlite through setQuery().
import { neon } from '@neondatabase/serverless';

export type Row = Record<string, unknown>;
export type Query = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Row[]>;

let query: Query | null = null;
let schemaReady: Promise<void> | null = null;

export class DatabaseNotConfigured extends Error {}

export function setQuery(q: Query | null) {
  query = q;
  schemaReady = null;
}

function db(): Query {
  if (!query) {
    const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
    if (!url) throw new DatabaseNotConfigured('DATABASE_URL is not set');
    const run = neon(url);
    query = (strings, ...values) => run(strings, ...values) as Promise<Row[]>;
  }
  return query;
}

/** Tagged-template query; values are always sent as parameters, never interpolated. */
export async function sql(strings: TemplateStringsArray, ...values: unknown[]) {
  await ensureSchema();
  return db()(strings, ...values);
}

/** Creates the tables on first use, so a new database needs no manual setup. */
function ensureSchema() {
  schemaReady ??= (async () => {
    const q = db();
    await q`CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY,
      email text UNIQUE,
      name text NOT NULL DEFAULT '',
      password_hash text,
      google_sub text UNIQUE,
      google_health_token text,
      google_health_missing text,
      ingest_token_hash text UNIQUE,
      last_ingest_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )`;
    await q`CREATE TABLE IF NOT EXISTS user_state (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
    await q`CREATE TABLE IF NOT EXISTS health_days (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date text NOT NULL,
      source text NOT NULL,
      steps integer NOT NULL DEFAULT 0,
      active_kcal integer NOT NULL DEFAULT 0,
      resting_kcal integer NOT NULL DEFAULT 0,
      sleep_min integer NOT NULL DEFAULT 0,
      hrv integer NOT NULL DEFAULT 0,
      resting_hr integer NOT NULL DEFAULT 0,
      weight_kg real,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, date)
    )`;
    // Claude connector. One block = one round trip; the lock keeps parallel cold starts apart.
    // Codes and tokens are stored as sha256 hashes. An image is erased once its meal is saved.
    await q`DO $$ BEGIN
      PERFORM pg_advisory_xact_lock(7285731);
      -- Added after launch; checked first because ALTER TABLE locks the table even when it changes nothing.
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'google_health_missing') THEN
        ALTER TABLE users ADD COLUMN google_health_missing text;
      END IF;
      CREATE TABLE IF NOT EXISTS claude_settings (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT true,
        write_enabled boolean NOT NULL DEFAULT true,
        edit_enabled boolean NOT NULL DEFAULT false,
        chat_url text,
        tz text
      );
      -- Off for connections approved before Claude could edit: they were told it couldn't.
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'claude_settings' AND column_name = 'edit_enabled') THEN
        ALTER TABLE claude_settings ADD COLUMN edit_enabled boolean NOT NULL DEFAULT false;
      END IF;
      CREATE TABLE IF NOT EXISTS claude_photos (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date text NOT NULL,
        time text NOT NULL,
        slot text NOT NULL,
        note text NOT NULL DEFAULT '',
        image text,
        status text NOT NULL DEFAULT 'waiting',
        meal_id text,
        created_at timestamptz NOT NULL DEFAULT now(),
        done_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS claude_photos_user ON claude_photos (user_id, status, created_at);
      CREATE TABLE IF NOT EXISTS claude_log_calls (
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key text NOT NULL,
        result text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, key)
      );
      CREATE TABLE IF NOT EXISTS oauth_grants (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        client_hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        revoked_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS oauth_grants_user ON oauth_grants (user_id);
      CREATE TABLE IF NOT EXISTS oauth_codes (
        code_hash text PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        client_hash text NOT NULL,
        redirect_uri text NOT NULL,
        challenge text NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        grant_id uuid
      );
      CREATE TABLE IF NOT EXISTS oauth_tokens (
        token_hash text PRIMARY KEY,
        grant_id uuid NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind text NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS oauth_tokens_grant ON oauth_tokens (grant_id);
      CREATE INDEX IF NOT EXISTS oauth_tokens_expiry ON oauth_tokens (expires_at);
      CREATE TABLE IF NOT EXISTS mcp_audit (
        id bigserial PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tool text NOT NULL,
        ok boolean NOT NULL,
        duration_ms integer NOT NULL DEFAULT 0,
        error_code text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS mcp_audit_user ON mcp_audit (user_id, created_at);
    END $$`;
  })().catch((e) => {
    schemaReady = null;
    throw e;
  });
  return schemaReady;
}
