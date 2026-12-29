// /api/oauth/:action (sign-in for the Claude connector; see _lib/oauth.ts)
//   GET  authorization-server, protected-resource   metadata, also at /.well-known/oauth-…
//   GET  authorize   checks the request, then shows the app's consent screen
//   POST register    dynamic client registration (JSON)
//   POST token       code exchange and refresh (form-encoded)
//   POST revoke      ends the grant behind a token (form-encoded)
import { json } from '../_lib/google';
import { isType, readObject, readText, run } from '../_lib/http';
import { checkAuthorize, OAuthError, origin, registerClient, resourceUrl, revoke, token } from '../_lib/oauth';

const MAX_BODY = 16_384;

/** Rewritten requests can arrive with their original /.well-known path. */
function action(req: Request) {
  const path = new URL(req.url).pathname;
  if (path.startsWith('/.well-known/oauth-protected-resource')) return 'protected-resource';
  if (path.startsWith('/.well-known/oauth-authorization-server')) return 'authorization-server';
  return path.split('/').pop() ?? '';
}

const metadata = (data: unknown) => json(data, { headers: { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' } });

function authorize(req: Request) {
  const { search } = new URL(req.url);
  const check = checkAuthorize(search.slice(1));
  if (check.kind === 'bad') {
    return new Response('This sign-in link is not valid. Start again from Claude.', {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const to = check.kind === 'redirect' ? check.url : `${origin()}/oauth/consent${search}`;
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

export function GET(req: Request) {
  return run('oauth', async () => {
    switch (action(req)) {
      case 'authorization-server':
        return metadata({
          issuer: origin(),
          authorization_endpoint: `${origin()}/api/oauth/authorize`,
          token_endpoint: `${origin()}/api/oauth/token`,
          registration_endpoint: `${origin()}/api/oauth/register`,
          revocation_endpoint: `${origin()}/api/oauth/revoke`,
          response_types_supported: ['code'],
          response_modes_supported: ['query'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none'],
          revocation_endpoint_auth_methods_supported: ['none'],
          authorization_response_iss_parameter_supported: true,
        });
      case 'protected-resource':
        return metadata({
          resource: resourceUrl(),
          authorization_servers: [origin()],
          bearer_methods_supported: ['header'],
          resource_name: 'Pulse',
        });
      case 'authorize':
        return authorize(req);
      default:
        return json({ error: 'not-found' }, { status: 404 });
    }
  });
}

async function form(req: Request) {
  if (!isType(req, 'application/x-www-form-urlencoded')) throw new OAuthError('invalid_request', 'Send form-encoded parameters');
  return new URLSearchParams(await readText(req, MAX_BODY));
}

export function POST(req: Request) {
  return run('oauth', async () => {
    try {
      switch (action(req)) {
        case 'register': {
          const body = isType(req, 'application/json') ? await readObject(req, MAX_BODY) : null;
          if (!body) throw new OAuthError('invalid_client_metadata', 'Send client metadata as JSON');
          return json(registerClient(body), { status: 201 });
        }
        case 'token':
          return json(await token(await form(req)), { headers: { Pragma: 'no-cache' } });
        case 'revoke':
          await revoke(await form(req));
          return json({});
        default:
          return json({ error: 'not-found' }, { status: 404 });
      }
    } catch (e) {
      if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, { status: e.status });
      throw e;
    }
  });
}
