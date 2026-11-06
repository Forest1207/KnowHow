import {createServer} from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {readFile, realpath, stat} from 'node:fs/promises';
import {resolve, join, sep, extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openLocalStorage} from './storage.mjs';
import {publicFetch} from './network.mjs';
import {createLiteratureBridge} from './literature.mjs';
import {externalURL} from './window-security.mjs';
import {installPdfCompatibility} from './pdf-compat.mjs';

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png'};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; frame-src https:; worker-src 'self'";
const tokenMatches = (received, expected) => typeof received === 'string' && Buffer.byteLength(received) === Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(received), Buffer.from(expected));
let active = false;
export async function startLocalServer({dataDir, buildDir, encryptionKey = '', python, serviceDir, fetchImpl = publicFetch, openExternal, keyStorage, browser} = {}) {
  if (active) throw Error('Only one local workspace may run in this process');
  active = true;
  let storage, literature, fulltext, server, previousFetch, environment;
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
    globalThis.fetch.validateDestination = base => {
      if (typeof fetchImpl.validateDestination !== 'function') throw Object.assign(new TypeError('Secure destination validation unavailable'), {status: 503});
      return fetchImpl.validateDestination(base);
    };
    installPdfCompatibility();
    const {handle} = await import(pathToFileURL(join(buildDir, 'api.mjs')).href + '?instance=' + randomBytes(8).toString('hex'));
    const {createFulltextService} = await import(pathToFileURL(join(buildDir, 'fulltext.mjs')).href);
    fulltext = await createFulltextService({storage, fetchImpl});
    const ui = await realpath(join(buildDir, 'ui'));
    const resetIds = async () => new Set((await storage.DB.prepare('SELECT id FROM desktop_provider_key_resets WHERE owner=?').bind('local-device').all()).results.map(row => row.id));
    const keyState = () => keyStorage?.getState?.()?.status || (environment.PKM_PROVIDER_ENCRYPTION_KEY ? 'available' : 'unavailable');
    let origin = '';
    server = createServer(async (incoming, outgoing) => {
      const requestAbort = new AbortController();
      outgoing.once('close', () => { if (!outgoing.writableFinished) requestAbort.abort(); });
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
        if (url.pathname === '/api/desktop/status' && incoming.method === 'GET') return finish(Response.json({mode: 'local', storage: 'sqlite', cloudSync: false, arbitraryCodeExecution: false, literatureAgent: {enabled: Boolean(literature?.enabled)}, persistentConversations: true, secureKeyStorage: Boolean(environment.PKM_PROVIDER_ENCRYPTION_KEY), keyStorageStatus: keyState(), providersNeedingKeys: (await resetIds()).size, offline: ['library', 'notes', 'attachments'], modelTraffic: 'configured_https_provider'}));
        if (url.pathname === '/api/desktop/browser') {
          if (!browser || !browser.snapshot()) return finish(Response.json({error: '应用内浏览器不可用'}, {status: 503}));
          if (incoming.method === 'GET') return finish(Response.json(browser.snapshot()));
          if (incoming.method !== 'POST' || body.length > 8192) return finish(new Response(null, {status: 400}));
          let input; try { input = JSON.parse(body.toString('utf8')); } catch {}
          try { return finish(Response.json(await browser.command(input))); }
          catch { return finish(Response.json({error: '浏览器操作失败，请检查地址或重试'}, {status: 400})); }
        }
        if (url.pathname === '/api/desktop/key-recovery') {
          if (incoming.method !== 'POST' || body.length > 1024) return finish(new Response(null, {status: 400}));
          let input; try { input = JSON.parse(body.toString('utf8')); } catch {}
          if (input?.confirmed !== true || typeof keyStorage?.recover !== 'function') return finish(Response.json({recovered: false, reason: 'unavailable'}, {status: 400}));
          const recovered = await keyStorage.recover({prepare: () => storage.prepareKeyRecovery()});
          if (recovered.recovered && /^[a-f0-9]{64}$/.test(recovered.key || '')) environment.PKM_PROVIDER_ENCRYPTION_KEY = recovered.key;
          return finish(Response.json({recovered: recovered.recovered === true, reason: ['cancelled', 'unavailable', 'failed'].includes(recovered.reason) ? recovered.reason : undefined, providersNeedingKeys: (await resetIds()).size}));
        }
        if (url.pathname === '/api/desktop/open-external') {
          if (incoming.method !== 'POST') return finish(new Response(null, {status: 405}));
          if (body.length > 8192) return finish(new Response(null, {status: 400}));
          let target; try { target = externalURL(JSON.parse(body.toString('utf8'))?.url); } catch {}
          if (!target) return finish(Response.json({opened: false, reason: 'invalid_url'}, {status: 400}));
          if (typeof openExternal !== 'function') return finish(Response.json({opened: false, reason: 'unavailable'}, {status: 503}));
          try {
            const result = await openExternal(target);
            return finish(Response.json({opened: result?.opened === true, reason: ['opened', 'cancelled', 'busy', 'failed'].includes(result?.reason) ? result.reason : 'failed'}));
          } catch { return finish(Response.json({opened: false, reason: 'failed'}, {status: 502})); }
        }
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
        if (['/api/identifiers/attach', '/api/desktop/fulltext/cancel'].includes(url.pathname)) {
          const response = await fulltext.handle(new Request(url, {method: incoming.method, headers, body, signal: requestAbort.signal}));
          if (response) return finish(response);
        }
        if (url.pathname.startsWith('/api/')) {
          const reset = await resetIds();
          let input; if (body) { try { input = JSON.parse(body.toString('utf8')); } catch {} }
          if (url.pathname === '/api/providers' && incoming.method === 'POST' && reset.has(input?.id) && !(typeof input.apiKey === 'string' && input.apiKey.length >= 8)) return finish(Response.json({error: '此服务的旧密钥已保留备份，请重新填写 API Key 后保存'}, {status: 409}));
          if (incoming.method === 'POST' && ['/api/ai', '/api/ai/prepare', '/api/providers/test', '/api/providers/diagnose', '/api/research/chat', '/api/research/ai-plan'].includes(url.pathname)) {
            const active = input?.expectedProviderId || input?.id || (await storage.DB.prepare('SELECT id FROM ai_providers WHERE owner=? AND active=1').bind('local-device').first())?.id;
            if (keyState() === 'recovery_required' || reset.has(active)) return finish(Response.json({error: '本地资料仍可读取。请先恢复密钥存储，并在 AI 服务设置中重新填写此服务的 API Key', code: 'provider_key_recovery_required'}, {status: 409}));
          }
          // The local-only auth module cannot accept platform/user headers.
          const response = await handle(new Request(url, {method: incoming.method, headers, body}));
          if (url.pathname === '/api/providers' && response.ok) {
            if (incoming.method === 'POST' && input?.id && typeof input.apiKey === 'string' && input.apiKey.length >= 8) { await storage.DB.prepare('DELETE FROM desktop_provider_key_resets WHERE id=? AND owner=?').bind(input.id, 'local-device').run(); reset.delete(input.id); }
            const result = await response.json();
            if (Array.isArray(result.providers)) result.providers = result.providers.map(provider => reset.has(provider.id) || keyState() === 'recovery_required' ? {...provider, hasKey: false, keyRecoveryRequired: true} : provider);
            return finish(Response.json(result));
          }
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
      await fulltext?.close(); await literature?.close(); storage.close();
      globalThis.fetch = previousFetch; delete globalThis.__knowhowDesktopEnvironment; active = false;
    }};
  } catch (error) {
    server?.close(); await fulltext?.close(); await literature?.close(); storage?.close();
    if (previousFetch) globalThis.fetch = previousFetch;
    delete globalThis.__knowhowDesktopEnvironment; active = false; throw error;
  }
}
