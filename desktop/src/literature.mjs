/** Local literature engine. All network I/O stays in the hardened Node fetch layer. */
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const ORIGIN = 'https://knowhow-literature.internal';
const LIMIT = 16 * 1024 * 1024;
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// External Python cannot read Electron's virtual ASAR filesystem.
export function unpackedScriptPath(path) {
  return path.replace(/([\\/])app\.asar(?=[\\/])/g, '$1app.asar.unpacked');
}

export async function createLiteratureBridge({ python, serviceDir, publicFetch }) {
  if (!python || typeof publicFetch !== 'function') return { enabled: false, close() {}, fetch: async () => json({ error: 'local_engine_unavailable' }, 503) };
  // Deliberately do not inherit credentials, proxy variables, PYTHONPATH or Python startup hooks.
  const env = Object.fromEntries(['PATH', 'SYSTEMROOT', 'WINDIR', 'HOME', 'TMPDIR', 'TEMP'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  Object.assign(env, { PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', LITELLM_LOCAL_MODEL_COST_MAP: 'True', LITAGENT_EMBEDDING: 'sparse' });
  const child = spawn(python, ['-I', unpackedScriptPath(fileURLToPath(new URL('../python/bridge.py', import.meta.url))), serviceDir], { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const pending = new Map(), credentials = new Map(), active = new Set();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let alive = true, buffer = '', readyResolve;
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, c] of credentials) {
      if (now - c.createdAt > 300000) { c.key = ''; c.base = ''; }
      if (now - (c.finishedAt || c.createdAt + 300000) > 600000) credentials.delete(key);
    }
  }, 30000);
  cleanup.unref();
  const ready = new Promise(resolve => { readyResolve = resolve; });
  const fail = () => { clearInterval(cleanup); alive = false; readyResolve(false); credentials.clear(); for (const c of active) c.abort(); for (const p of pending.values()) p.resolve({ status: 503, body: { error: 'local_engine_unavailable' } }); pending.clear(); };
  child.on('error', fail); child.on('exit', fail); child.stdin.on('error', fail);
  function write(message) {
    const line = JSON.stringify(message) + '\n';
    if (!alive || Buffer.byteLength(line) > LIMIT || child.stdin.writableLength > LIMIT * 2) throw new Error('bridge_unavailable');
    child.stdin.write(line);
  }
  async function outbound(m) {
    const controller = new AbortController(); controller.job = m.job; active.add(controller);
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      let url = new URL(m.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error();
      const headers = { accept: m.headers?.accept || 'application/json', 'user-agent': 'KnowHow-desktop-literature/1.0' };
      if (m.headers?.['content-type']) headers['content-type'] = m.headers['content-type'];
      if (url.hostname === 'model.knowhow.invalid') {
        const c = credentials.get(m.job);
        if (!c?.key || !c.base || url.origin !== 'https://model.knowhow.invalid' || !['/chat/completions', '/embeddings'].includes(url.pathname) || url.search || m.method !== 'POST') throw new Error();
        url = new URL(c.base + url.pathname);
        headers.authorization = 'Bearer ' + c.key;
      } else if (m.method !== 'GET' && m.method !== 'HEAD') throw new Error();
      const body = m.body ? Buffer.from(m.body, 'base64') : undefined;
      if (body?.length > 2 * 1024 * 1024) throw new Error();
      const response = await publicFetch(url.href, { method: m.method, headers, body, redirect: 'error', signal: controller.signal });
      if (response.status >= 300 && response.status < 400) throw new Error();
      // Error bodies may echo authorization or upstream secrets. Never pass them through.
      const responseHeaders = { 'content-type': response.headers.get('content-type') || 'application/octet-stream' };
      const retryAfter = response.headers.get('retry-after');
      if (retryAfter && retryAfter.length < 128) responseHeaders['retry-after'] = retryAfter;
      if (!response.ok) { await response.body?.cancel(); write({ type: 'http_result', id: m.id, status: response.status, headers: responseHeaders, body: Buffer.from(JSON.stringify({error:{message:'upstream_request_failed',type:'upstream_error',code:'http_' + response.status}})).toString('base64') }); return; }
      const chunks = []; let size = 0;
      for await (const chunk of response.body ?? []) { size += chunk.length; if (size > 10 * 1024 * 1024) { controller.abort(); throw new Error(); } chunks.push(Buffer.from(chunk)); }
      write({ type: 'http_result', id: m.id, status: response.status, headers: responseHeaders, body: Buffer.concat(chunks).toString('base64') });
    } catch { try { write({ type: 'http_result', id: m.id, error: 'outbound_request_failed' }); } catch {} }
    finally { clearTimeout(timer); active.delete(controller); }
  }
  child.stdout.on('data', chunk => {
    try { buffer += decoder.decode(chunk, { stream: true }); }
    catch { child.kill(); fail(); return; }
    if (Buffer.byteLength(buffer) > LIMIT) { child.kill(); fail(); return; }
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
      try {
        const m = JSON.parse(line);
        if (m.type === 'ready') readyResolve(true);
        else if (m.type === 'http') { if (active.size >= 64) throw new Error(); void outbound(m); }
        else if (m.type === 'result') {
          if (!Number.isInteger(m.status) || m.status < 200 || m.status > 599 || !m.body || typeof m.body !== 'object') throw new Error();
          if (pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); }
        } else throw new Error();
      } catch { child.kill(); fail(); return; }
    }
  });
  const startupTimer = setTimeout(() => { child.kill(); fail(); }, 60000);
  const enabled = await ready; clearTimeout(startupTimer);
  async function fetchBridge(input, init = {}) {
    if (!alive || !enabled) return json({ error: 'local_engine_unavailable' }, 503);
    try {
      const request = new Request(input, init), url = new URL(request.url);
      request.signal.throwIfAborted();
      if (url.origin !== ORIGIN || url.search || url.hash) return json({ error: 'invalid_request' }, 400);
      const match = /^\/v1\/jobs\/([a-f0-9]{64})$/i.exec(url.pathname);
      let key = match?.[1].toLowerCase(), payload;
      if (url.pathname === '/v1/jobs' && request.method === 'POST') {
        key = request.headers.get('x-knowhow-job-key')?.toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(key || '')) return json({ error: 'invalid_job_key' }, 400);
        const chunks = []; let size = 0;
        for await (const chunk of request.body ?? []) { size += chunk.length; if (size > 2 * 1024 * 1024) return json({ error: 'request_too_large' }, 413); chunks.push(Buffer.from(chunk)); }
        const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
        payload = JSON.parse(text);
        const base = new URL(payload.llm.base_url);
        if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || typeof payload.llm.api_key !== 'string' || !payload.llm.api_key || payload.llm.api_key.length > 2000) throw new Error();
        const digest = createHash('sha256').update(text).digest('hex');
        for (const [k, c] of credentials) if (c.finishedAt && Date.now() - c.finishedAt > 600000) credentials.delete(k);
        const previous = credentials.get(key);
        if (previous && previous.digest !== digest) return json({ error: 'job_payload_conflict' }, 409);
        if (!previous && credentials.size >= 64) return json({ error: 'job_capacity_reached' }, 503);
        credentials.set(key, { base: base.href.replace(/\/$/, ''), key: payload.llm.api_key, digest, deepseek: base.hostname === 'api.deepseek.com', createdAt: previous?.createdAt || Date.now() });
        payload.llm = { ...payload.llm, base_url: 'https://model.knowhow.invalid', api_key: 'local-placeholder' };
      } else if (!match || !['GET', 'DELETE'].includes(request.method)) return json({ error: 'not_found' }, 404);
      const id = randomUUID();
      const result = await new Promise((resolve, reject) => {
        const clean = () => { clearTimeout(timer); pending.delete(id); request.signal.removeEventListener('abort', abort); };
        const abort = () => { clean(); reject(new DOMException('The operation was aborted', 'AbortError')); };
        const timer = setTimeout(() => { clean(); reject(new Error()); }, 30000);
        request.signal.addEventListener('abort', abort, {once:true});
        pending.set(id, { resolve: value => { clean(); resolve(value); } });
        if (request.signal.aborted) { abort(); return; }
        try { write({ type: 'request', id, method: request.method, key, payload, deepseek: credentials.get(key)?.deepseek === true }); } catch { clean(); reject(new Error()); }
      });
      if (request.method === 'POST' && result.status >= 400 && result.status !== 409) credentials.delete(key);
      // A finished job can no longer make model requests. Keep only its fingerprint for idempotence.
      if (['completed', 'cancelled', 'failed'].includes(result.body?.status)) {
        for (const controller of active) if (controller.job === key) controller.abort();
        const c = credentials.get(key); if (c) { c.key = ''; c.base = ''; c.finishedAt = Date.now(); } }
      return json(result.body, result.status);
    } catch (error) { if (error?.name === 'AbortError') throw error; return json({ error: 'local_request_failed' }, 400); }
  }
  return { get enabled() { return enabled && alive; }, fetch: fetchBridge, async close() {
    fail();
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise(resolve => {
      const timer = setTimeout(() => child.kill('SIGKILL'), 1000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.kill();
    });
  } };
}
