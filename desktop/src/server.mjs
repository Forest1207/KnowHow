import {createServer} from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {readFile, realpath, stat} from 'node:fs/promises';
import {resolve, join, sep, extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openLocalStorage} from './storage.mjs';
import {publicFetch} from './network.mjs';
import {createLiteratureBridge} from './literature.mjs';

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png'};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; frame-src https:; worker-src 'self'";
const tokenMatches = (received, expected) => typeof received === 'string' && received.length === expected.length && timingSafeEqual(Buffer.from(received), Buffer.from(expected));
let active = false;
export async function startLocalServer({dataDir, buildDir, encryptionKey = '', python, serviceDir, fetchImpl = publicFetch} = {}) {
  if (active) throw Error('Only one local workspace may run in this process');
  active = true;
  let storage, literature, server, previousFetch, environment;
  const secret = randomBytes(32).toString('hex');
  try {
    storage = openLocalStorage(resolve(dataDir), join(buildDir, 'migrations'));
    literature = python && serviceDir ? await createLiteratureBridge({python, serviceDir, publicFetch: fetchImpl}) : null;
    environment = {DB: storage.DB, BUCKET: storage.BUCKET, PKM_PROVIDER_ENCRYPTION_KEY: encryptionKey,
      ...(literature?.enabled ? {LITERATURE_AGENT_URL: 'https://knowhow-literature.internal', LITERATURE_AGENT_TOKEN: randomBytes(32).toString('hex')} : {})};
    globalThis.__knowhowDesktopEnvironment = environment;
    previousFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin === 'https://knowhow-literature.internal' && literature?.enabled) return literature.fetch(input, init);
      return fetchImpl(input, init);
    };
    const {handle} = await import(pathToFileURL(join(buildDir, 'api.mjs')).href + '?instance=' + randomBytes(8).toString('hex'));
    const ui = await realpath(join(buildDir, 'ui'));
    let origin = '';
    server = createServer(async (incoming, outgoing) => {
      try {
        // Host validation blocks DNS rebinding. Every route, including assets,
        // also requires a launch capability injected only by the desktop shell.
        if (incoming.headers.host !== origin.slice(7) || !tokenMatches(incoming.headers['x-knowhow-desktop'], secret)) return finish(Response.json({error: 'unauthorized'}, {status: 401}));
        if (incoming.headers.origin && incoming.headers.origin !== origin || incoming.headers['sec-fetch-site'] === 'cross-site') return finish(Response.json({error: 'cross_origin'}, {status: 403}));
        if (!['GET', 'HEAD', 'POST', 'PUT', 'DELETE'].includes(incoming.method)) return finish(new Response(null, {status: 405}));
        const url = new URL(incoming.url, origin);
        if (url.origin !== origin) return finish(new Response(null, {status: 400}));
        const headers = new Headers();
        for (const [key, value] of Object.entries(incoming.headers)) if (value !== undefined && !['x-knowhow-desktop', 'authorization', 'cookie'].includes(key) && !key.startsWith('oai-') && !key.startsWith('x-forwarded-')) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        let body;
        if (!['GET', 'HEAD'].includes(incoming.method)) {
          if (headers.get('origin') !== origin) return finish(Response.json({error: 'origin_required'}, {status: 403}));
          const max = 21 * 1024 * 1024;
          if (Number(headers.get('content-length')) > max) return finish(new Response(null, {status: 413}));
          const chunks = []; let size = 0;
          for await (const chunk of incoming) { size += chunk.length; if (size > max) return finish(new Response(null, {status: 413})); chunks.push(chunk); }
          body = Buffer.concat(chunks);
        }
        if (url.pathname === '/api/desktop/status' && incoming.method === 'GET') return finish(Response.json({mode: 'local', storage: 'sqlite', cloudSync: false, arbitraryCodeExecution: false, literatureAgent: {enabled: Boolean(literature?.enabled)}, persistentConversations: true, secureKeyStorage: Boolean(encryptionKey), offline: ['library', 'notes', 'attachments'], modelTraffic: 'configured_https_provider'}));
        if (url.pathname === '/api/desktop/preferences') {
          if (incoming.method === 'GET') {
            const rows = await storage.DB.prepare('SELECT key,value FROM desktop_preferences').all();
            return finish(Response.json({values: Object.fromEntries(rows.results.map(row => [row.key, row.value]))}));
          }
          if (incoming.method !== 'PUT' || body.length > 16384) return finish(new Response(null, {status: 400}));
          let value; try { value = JSON.parse(body.toString('utf8')); } catch { return finish(new Response(null, {status: 400})); }
          if (!['zhiyu-chat-appearance-v1', 'zhiyu-reading-v1:local-device', 'zhiyu-bulletin-auto-v1:local-device', 'knowhow-research-conversation-v1:local-device'].includes(value?.key) || !(value.value === null || typeof value.value === 'string' && value.value.length < 12000)) return finish(new Response(null, {status: 400}));
          if (value.value === null) await storage.DB.prepare('DELETE FROM desktop_preferences WHERE key=?').bind(value.key).run();
          else await storage.DB.prepare('INSERT INTO desktop_preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(value.key, value.value).run();
          return finish(Response.json({saved: true}));
        }
        if (url.pathname.startsWith('/api/')) {
          // The local-only auth module cannot accept platform/user headers.
          const response = await handle(new Request(url, {method: incoming.method, headers, body}));
          return finish(response);
        }
        if (!['GET', 'HEAD'].includes(incoming.method)) return finish(new Response(null, {status: 405}));
        let path;
        try { path = decodeURIComponent(url.pathname); } catch { return finish(new Response(null, {status: 400})); }
        if (path === '/' || path === '/home') path = '/index.html';
        if (path.includes('\\') || path.includes('\0') || path.split('/').some(part => part.startsWith('.'))) return finish(new Response(null, {status: 404}));
        const file = await realpath(join(ui, path));
        if (!file.startsWith(ui + sep) || !(await stat(file)).isFile()) return finish(new Response(null, {status: 404}));
        return finish(new Response(await readFile(file), {headers: {'Content-Type': MIME[extname(file)] || 'application/octet-stream'}}));
      } catch { finish(Response.json({error: 'local_request_failed'}, {status: 500})); }
      async function finish(response) {
        if (outgoing.destroyed || outgoing.headersSent) return;
        outgoing.statusCode = response.status;
        for (const [key, value] of response.headers) if (!['set-cookie', 'access-control-allow-origin', 'content-length'].includes(key)) outgoing.setHeader(key, value);
        outgoing.setHeader('Cache-Control', 'no-store'); outgoing.setHeader('X-Content-Type-Options', 'nosniff'); outgoing.setHeader('Referrer-Policy', 'no-referrer'); outgoing.setHeader('Content-Security-Policy', CSP);
        if (incoming.method === 'HEAD') return outgoing.end();
        try { outgoing.end(Buffer.from(await response.arrayBuffer())); } catch { outgoing.destroy(); }
      }
    });
    server.requestTimeout = 30000; server.headersTimeout = 10000; server.maxHeadersCount = 80;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    origin = 'http://127.0.0.1:' + server.address().port;
    let closed = false;
    return {origin, token: secret, async close() {
      if (closed) return; closed = true;
      server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
      await literature?.close(); storage.close();
      globalThis.fetch = previousFetch; delete globalThis.__knowhowDesktopEnvironment; active = false;
    }};
  } catch (error) {
    server?.close(); await literature?.close(); storage?.close();
    if (previousFetch) globalThis.fetch = previousFetch;
    delete globalThis.__knowhowDesktopEnvironment; active = false; throw error;
  }
}
