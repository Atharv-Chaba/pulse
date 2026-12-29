// /api/claude/:action (the app's side of the Claude connector; cookie session)
//   GET    status      connection, settings, waiting photos and recent activity; ?tz= is remembered
//   PUT    settings    {enabled?, writeEnabled?, editEnabled?, chatUrl?}
//   POST   photo       {image, date, time, slot, note?} queues a meal photo for Claude
//   DELETE photo       ?id= drops a waiting photo
//   GET    image       ?id= the photo itself, until its meal is saved
//   POST   disconnect  ends every connection
//   GET    consent     ?<authorize query> who is asking, for the consent screen
//   POST   consent     {query, approve} the user's answer; returns where to go next
import { randomUUID } from 'node:crypto';

import { withUser } from '../_lib/auth';
import { isDate, isSlot, isTime, validTz } from '../_lib/claudeState';
import { Row, sql } from '../_lib/db';
import { addDays } from '../_lib/googleDays';
import { json } from '../_lib/google';
import { isType, readObject, run } from '../_lib/http';
import { approve, checkAuthorize, denied, origin, resourceUrl, revokeAll } from '../_lib/oauth';

const MAX_IMAGE = 110_000;
const MAX_WAITING = 20;
const CHAT_URL = /^https:\/\/claude\.ai\/(chat|project)\/([A-Za-z0-9-]{8,64})\/?(?:[?#].*)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const action = (req: Request) => new URL(req.url).pathname.split('/').pop() ?? '';
const bad = (error: string, status = 400) => json({ error }, { status });
const ms = (v: unknown) => new Date(v as string).getTime();

function photoId(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  return UUID.test(id) ? id : null;
}

const waitingPhoto = (r: Row) => ({ id: r.id, date: r.date, time: r.time, slot: r.slot, note: r.note, createdAt: ms(r.created_at) });

async function status(userId: unknown) {
  const [settings, waiting, activity] = await Promise.all([
    sql`SELECT s.enabled, s.write_enabled, s.edit_enabled, s.chat_url, st.updated_at,
        EXISTS (SELECT 1 FROM oauth_grants g JOIN oauth_tokens t ON t.grant_id = g.id
          WHERE g.user_id = u.id AND g.revoked_at IS NULL AND t.used_at IS NULL AND t.expires_at > now()) AS connected
      FROM users u LEFT JOIN claude_settings s ON s.user_id = u.id LEFT JOIN user_state st ON st.user_id = u.id
      WHERE u.id = ${userId}`,
    sql`SELECT id, date, time, slot, note, created_at FROM claude_photos
      WHERE user_id = ${userId} AND status = 'waiting' ORDER BY created_at, date, time, id`,
    sql`SELECT tool, ok, created_at FROM mcp_audit
      WHERE user_id = ${userId} AND error_code IS DISTINCT FROM 'pending' ORDER BY created_at DESC, id DESC LIMIT 20`,
  ]);
  const s = settings[0];
  return json({
    mcpUrl: resourceUrl(),
    connected: s.connected === true,
    enabled: s.enabled !== false,
    writeEnabled: s.write_enabled !== false,
    editEnabled: s.edit_enabled === true,
    chatUrl: s.chat_url ?? null,
    waiting: waiting.map(waitingPhoto),
    activity: activity.map((a) => ({ tool: a.tool, ok: a.ok, at: ms(a.created_at) })),
    stateUpdatedAt: s.updated_at ? ms(s.updated_at) : 0,
  });
}

async function saveSettings(req: Request, userId: unknown) {
  const b = await readObject(req, 4096);
  const flag = (v: unknown) => v === undefined || typeof v === 'boolean';
  if (!b || !flag(b.enabled) || !flag(b.writeEnabled) || !flag(b.editEnabled)) return bad('bad-settings');
  const setUrl = b.chatUrl !== undefined;
  if (setUrl && b.chatUrl !== null && !(typeof b.chatUrl === 'string' && b.chatUrl.length <= 500 && CHAT_URL.test(b.chatUrl))) return bad('bad-chat-url');
  const enabled = b.enabled ?? null;
  const write = b.writeEnabled ?? null;
  const edit = b.editEnabled ?? null;
  const url = b.chatUrl ?? null;
  await sql`
    INSERT INTO claude_settings (user_id, enabled, write_enabled, edit_enabled, chat_url)
    VALUES (${userId}, COALESCE(${enabled}::boolean, true), COALESCE(${write}::boolean, true), COALESCE(${edit}::boolean, false), ${url}::text)
    ON CONFLICT (user_id) DO UPDATE SET
      enabled = COALESCE(${enabled}::boolean, claude_settings.enabled),
      write_enabled = COALESCE(${write}::boolean, claude_settings.write_enabled),
      edit_enabled = COALESCE(${edit}::boolean, claude_settings.edit_enabled),
      chat_url = CASE WHEN ${setUrl}::boolean THEN EXCLUDED.chat_url ELSE claude_settings.chat_url END`;
  return status(userId);
}

async function addPhoto(req: Request, userId: unknown) {
  const b = await readObject(req, 200_000);
  if (!b || typeof b.image !== 'string') return bad('bad-image');
  if (b.image.length > Math.ceil(MAX_IMAGE / 3) * 4) return bad('too-large', 413);
  const bytes = Buffer.from(b.image, 'base64');
  if (bytes.length > MAX_IMAGE) return bad('too-large', 413);
  const jpeg = bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!jpeg || bytes.toString('base64') !== b.image) return bad('bad-image');
  const note = b.note ?? '';
  // The phone's date can be a day ahead of UTC.
  const latest = addDays(new Date().toISOString().slice(0, 10), 1);
  if (!isDate(b.date) || b.date > latest || !isTime(b.time) || !isSlot(b.slot)) return bad('bad-photo');
  if (typeof note !== 'string' || note.length > 300) return bad('bad-photo');
  const rows = await sql`
    INSERT INTO claude_photos (id, user_id, date, time, slot, note, image)
    SELECT ${randomUUID()}::uuid, ${userId}::uuid, ${b.date}::text, ${b.time}::text, ${b.slot}::text, ${note.replace(/\p{Cc}+/gu, ' ').trim()}::text, ${b.image}::text
    WHERE (SELECT count(*) FROM claude_photos WHERE user_id = ${userId} AND status = 'waiting') < ${MAX_WAITING}::int
    RETURNING id, date, time, slot, note, created_at`;
  return rows.length ? json({ photo: waitingPhoto(rows[0]) }) : bad('too-many-waiting', 409);
}

async function image(req: Request, userId: unknown) {
  const id = photoId(req);
  const rows = id ? await sql`SELECT image FROM claude_photos WHERE id = ${id} AND user_id = ${userId} AND image IS NOT NULL` : [];
  if (!rows.length) return bad('not-found', 404);
  return new Response(Buffer.from(rows[0].image as string, 'base64'), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

async function answerConsent(req: Request, userId: unknown) {
  const b = await readObject(req, 16_384);
  if (!b || typeof b.query !== 'string' || typeof b.approve !== 'boolean') return bad('bad-request');
  const check = checkAuthorize(b.query.replace(/^\?/, ''));
  if (check.kind !== 'ok') return bad('bad-request');
  return json({ redirect: b.approve ? await approve(userId, check.request) : denied(check.request) });
}

export function GET(req: Request) {
  return run('claude', () =>
    withUser(req, async (user) => {
      const url = new URL(req.url);
      switch (action(req)) {
        case 'status': {
          const tz = url.searchParams.get('tz');
          if (validTz(tz)) {
            await sql`INSERT INTO claude_settings (user_id, tz) VALUES (${user.id}, ${tz})
              ON CONFLICT (user_id) DO UPDATE SET tz = EXCLUDED.tz WHERE claude_settings.tz IS DISTINCT FROM EXCLUDED.tz`;
          }
          return status(user.id);
        }
        case 'image':
          return image(req, user.id);
        case 'consent': {
          const check = checkAuthorize(url.search.slice(1));
          if (check.kind !== 'ok') return bad('bad-request');
          const { clientName, redirectUri } = check.request;
          return json({ clientName, redirectHost: new URL(redirectUri).host, user: { name: user.name, email: user.email } });
        }
        default:
          return bad('not-found', 404);
      }
    })
  );
}

export function POST(req: Request) {
  return run('claude', async () => {
    const a = action(req);
    if (a === 'consent') {
      if (req.headers.get('origin') !== origin()) return bad('bad-origin', 403);
      if (!isType(req, 'application/json')) return bad('bad-request', 415);
    }
    return withUser(req, async (user) => {
      if (a === 'photo') return addPhoto(req, user.id);
      if (a === 'consent') return answerConsent(req, user.id);
      if (a === 'disconnect') {
        await revokeAll(user.id);
        return status(user.id);
      }
      return bad('not-found', 404);
    });
  });
}

export function PUT(req: Request) {
  return run('claude', () => withUser(req, async (user) => (action(req) === 'settings' ? saveSettings(req, user.id) : bad('not-found', 404))));
}

export function DELETE(req: Request) {
  return run('claude', () =>
    withUser(req, async (user) => {
      if (action(req) !== 'photo') return bad('not-found', 404);
      const id = photoId(req);
      if (id) await sql`DELETE FROM claude_photos WHERE id = ${id} AND user_id = ${user.id} AND status = 'waiting'`;
      return json({ ok: true });
    })
  );
}
