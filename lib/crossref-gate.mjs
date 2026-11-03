// Shared by every Worker isolate using this D1 binding. No credentials or user data.
const clockSQL = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const leaseMs = 30000; // Longer than the transport's hard ten-second timeout.
const maxBodyBytes = 2 * 1024 * 1024;
const codedFailure = (code, cause) => Object.assign(new Error(cause.message, {cause}), {name: cause.name || 'Error', code});
async function boundedBody(response, signal) {
  signal.throwIfAborted();
  if (!response.body) return null;
  const reader = response.body.getReader();
  const cancel = reason => { void reader.cancel(reason).catch(() => {}); };
  let abort;
  const aborted = new Promise((resolve, reject) => {
    abort = () => { cancel(signal.reason); reject(signal.reason); };
    signal.addEventListener('abort', abort, {once:true});
  });
  try {
    // Header is only an early rejection hint; count actual streamed bytes too.
    if (Number(response.headers.get('content-length')) > maxBodyBytes) throw codedFailure('response_too_large', new Error('Crossref response exceeds 2 MiB'));
    const chunks = [];
    let size = 0;
    for (;;) {
      signal.throwIfAborted();
      const {done, value} = await Promise.race([reader.read(), aborted]);
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) throw codedFailure('response_too_large', new Error('Crossref response exceeds 2 MiB'));
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } catch (error) {
    // Do not await cancellation: a broken upstream cancel hook must not hold
    // the shared gate past the transport deadline.
    cancel(error);
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  signal?.throwIfAborted();
  const abort = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
  signal?.addEventListener('abort', abort, {once:true});
});
export async function sharedCrossrefFetch(db, url, {signal} = {}, fetchImpl = fetch) {
  const target = new URL(url);
  if (target.origin !== 'https://api.crossref.org' || target.pathname !== '/works') throw new Error('Invalid Crossref destination');
  signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000);
  const token = crypto.randomUUID();
  try {
  await db.prepare('INSERT OR IGNORE INTO crossref_gate(id) VALUES(1)').run();
  for (;;) {
    signal.throwIfAborted();
    const acquired = await db.prepare(`UPDATE crossref_gate SET token=?,lease_until=${clockSQL}+? WHERE id=1 AND lease_until<=${clockSQL} AND next_at<=${clockSQL} RETURNING spacing`).bind(token, leaseMs).first();
    if (acquired) break;
    await sleep(250, signal);
  }
  } catch (error) {
    throw codedFailure(signal.aborted ? 'queue_timeout' : 'storage_error', error);
  }
  let spacing = 1000, retryDelay = 0;
  try {
    signal.throwIfAborted();
    const response = await fetchImpl(target, {signal,redirect:'manual',headers:{Accept:'application/json','User-Agent':'KnowledgeAtlas/2.0 (scholarly metadata retrieval)'}});
    if (response.status >= 300 && response.status < 400) throw new Error('Crossref redirect refused');
    const limit = Number(response.headers.get('x-rate-limit-limit'));
    const interval = /^([\d.]+)s$/.exec(response.headers.get('x-rate-limit-interval') || '');
    if (limit > 0 && interval) spacing = Math.max(1000, Math.ceil(Number(interval[1])*1000/limit));
    if (response.status === 429 || response.status === 503) {
      const header = response.headers.get('retry-after');
      const seconds = header !== null && header !== '' ? Number(header) : NaN;
      retryDelay = Number.isFinite(seconds) ? Math.max(0,seconds*1000) : Math.max(0,Date.parse(header || '')-Date.now());
      if (!Number.isFinite(retryDelay) || retryDelay === 0) retryDelay = 60000;
    }
    // Keep the global slot through body consumption, not just receipt of headers.
    const body = await boundedBody(response, signal);
    signal.throwIfAborted();
    return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
  } catch (error) {
    if (signal.aborted) throw codedFailure('request_timeout', error);
    throw error;
  } finally {
    // Fail closed on storage errors. A crashed request's lease expires automatically.
    await db.prepare(`UPDATE crossref_gate SET token=NULL,lease_until=0,spacing=MAX(spacing,?),next_at=${clockSQL}+MAX(spacing,?,?) WHERE id=1 AND token=?`).bind(spacing,spacing,retryDelay,token).run();
  }
}
