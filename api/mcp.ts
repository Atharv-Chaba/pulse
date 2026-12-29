// /api/mcp: Pulse's remote MCP server for Claude (Streamable HTTP, stateless, JSON responses).
// The user's own Claude calls it with a token from /api/oauth; tools are in _lib/claudeTools.ts.
/* eslint-disable import/no-unresolved -- the resolver can't read this package's exports map */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
/* eslint-enable import/no-unresolved */

import { Caller, callTool, DESCRIPTORS, INSTRUCTIONS } from './_lib/claudeTools';
import { json } from './_lib/google';
import { logError, readText, run, TooLarge } from './_lib/http';
import { bearerUser, origin } from './_lib/oauth';

const MAX_BODY = 256 * 1024;

const rpcError = (status: number, code: number, message: string, headers: Record<string, string> = {}) =>
  json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers });

function unauthorized(req: Request) {
  const invalid = req.headers.has('authorization') ? ', error="invalid_token"' : '';
  return rpcError(401, -32001, 'Sign in to Pulse to continue', {
    'WWW-Authenticate': `Bearer resource_metadata="${origin()}/.well-known/oauth-protected-resource"${invalid}`,
  });
}

function buildServer(caller: Caller) {
  const server = new Server({ name: 'pulse', title: 'Pulse', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: DESCRIPTORS }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => callTool(params.name, params.arguments, caller, (e) => logError('mcp', e)));
  return server;
}

export function POST(req: Request) {
  return run('mcp', async () => {
    const caller = await bearerUser(req);
    if (!caller) return unauthorized(req);

    let body: unknown;
    try {
      body = JSON.parse(await readText(req, MAX_BODY));
    } catch (e) {
      if (e instanceof TooLarge) return rpcError(413, -32600, 'Request too large');
      return rpcError(400, -32700, 'Parse error');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return rpcError(400, -32600, 'Send one JSON-RPC message; batches are not supported');

    const server = buildServer(caller);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      // The body is already read, so the transport gets the headers and the parsed message.
      const res = await transport.handleRequest(new Request(req.url, { method: 'POST', headers: req.headers }), { parsedBody: body });
      const out = new Response(await res.text().then((t) => t || null), { status: res.status, headers: res.headers });
      out.headers.set('Cache-Control', 'no-store');
      return out;
    } finally {
      await server.close();
    }
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } });
}

const notAllowed = () => rpcError(405, -32000, 'Method not allowed', { Allow: 'POST, OPTIONS' });
export { notAllowed as DELETE, notAllowed as GET, notAllowed as HEAD, notAllowed as PATCH, notAllowed as PUT };
