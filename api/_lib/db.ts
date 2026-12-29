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
  })().catch((e) => {
    schemaReady = null;
    throw e;
  });
  return schemaReady;
}
