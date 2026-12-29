// Request reading and error handling shared by the connector's routes.
import { DatabaseNotConfigured } from './db';
import { json } from './google';

export class TooLarge extends Error {}

/** Body text, giving up as soon as it passes the limit. */
export async function readText(req: Request, maxBytes: number) {
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) throw new TooLarge();
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new TooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** A JSON object, or null for anything else. */
export async function readObject(req: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
  const text = await readText(req, maxBytes);
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export const isType = (req: Request, type: string) => (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() === type;

/** Logs only the kind of error: database messages can quote people's data. */
export function logError(where: string, e: unknown) {
  const err = e as { name?: string; code?: string };
  console.error(where, err?.name ?? 'error', err?.code ?? '');
}

export async function run(where: string, fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TooLarge) return json({ error: 'too-large' }, { status: 413 });
    if (e instanceof DatabaseNotConfigured) return json({ error: 'setup' }, { status: 503 });
    logError(where, e);
    return json({ error: 'server' }, { status: 500 });
  }
}
