// Desktop-only adapter. The public OA resolver is bundled at build time; no
// publisher cookies, browser sessions or subscription credentials enter here.
import {createHash, randomUUID} from 'node:crypto';
import {downloadOpenAccessPdf} from '../../lib/open-access.mjs';
import {invalidateAI} from '../../lib/ai-result.mjs';
import {beginWorkspaceOperation, assertWorkspaceOperation, endWorkspaceOperation} from '../../lib/workspace-operations.mjs';
import {publicFetch} from './network.mjs';

const OWNER = 'local-device';
const MAX_BYTES = 20 * 1024 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (message, code, status = 400) => Object.assign(new Error(message), {code, status});
const json = (value, status = 200) => Response.json(value, {status, headers: {'Cache-Control': 'no-store'}});
const abort = signal => { if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError'); };
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const identity = item => JSON.stringify(['doi', 'pmid', 'pmcid', 'arxiv', 'isbn'].map(key => text(item?.[key], 500).toLowerCase()));

export function fulltextCandidate(input, item = {}) {
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) throw fail('候选信息无效', 'invalid_candidate');
  const source = input || item;
  const candidate = {
    doi: text(source.doi, 500).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase(),
    pmid: text(source.pmid, 20), pmcid: text(source.pmcid, 30).toUpperCase(),
    arxiv: text(source.arxiv, 100).replace(/^arxiv:/i, ''), title: text(source.title || item.title, 1000),
  };
  for (const [key, pattern] of Object.entries({doi: /^10\.\d{4,9}\/\S+$/, pmid: /^\d{1,12}$/, pmcid: /^PMC\d{1,12}$/, arxiv: /^(?:\d{4}\.\d{4,5}|[a-z][a-z.\-]+\/\d{7})(?:v\d+)?$/i})) {
    if (candidate[key] && !pattern.test(candidate[key])) throw fail('文献标识符格式无效：' + key, 'invalid_identifier');
  }
  if (!candidate.doi && !candidate.pmid && !candidate.pmcid && !candidate.arxiv) throw fail('请先填写 DOI、PMID、PMCID 或 arXiv ID', 'missing_identifier');
  // pdfUrl/oa from the renderer is deliberately not trusted as proof of OA.
  return candidate;
}

function filename(value) {
  let name = text(value, 1000);
  try { name = decodeURIComponent(name); } catch { /* Keep a literal percent sign. */ }
  name = name.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, '_').replace(/[. ]+$/g, '').slice(0, 180) || 'paper';
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = 'paper-' + name;
  return /\.pdf$/i.test(name) ? name : name + '.pdf';
}

/** Follow metadata/PDF redirects through the same pinned-DNS HTTPS guard.
 * Never use global fetch: the desktop server temporarily adapts that global.
 */
export function createFulltextFetch({fetchImpl = publicFetch, signal, onFailure = () => {}} = {}) {
  return async (input, options = {}) => {
    const source = new Request(input, options);
    if (source.method !== 'GET') throw fail('全文获取只允许公开读取', 'invalid_method');
    const combined = signal ? AbortSignal.any([signal, source.signal]) : source.signal;
    let url = new URL(source.url);
    const visited = new Set();
    try {
      for (let hop = 0; hop <= 5; hop++) {
        abort(combined);
        if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw fail('开放获取链接不安全', 'unsafe_url', 502);
        if (visited.has(url.href)) throw fail('开放获取链接重定向循环', 'redirect_loop', 502);
        visited.add(url.href);
        // Allow-list headers so caller/browser authentication cannot leak.
        const response = await fetchImpl(url.href, {method: 'GET', redirect: 'manual', credentials: 'omit', signal: combined,
          headers: {Accept: source.headers.get('accept') || '*/*', 'User-Agent': 'KnowHow-Desktop/0.1 (open-access literature)'}});
        if (!REDIRECTS.has(response.status)) return response;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw fail('开放获取链接重定向无效', 'invalid_redirect', 502);
        if (hop === 5) throw fail('开放获取链接重定向过多', 'too_many_redirects', 502);
        const next = new URL(location, url);
        // The optional OpenAlex key is only for OpenAlex, never another host.
        if (next.origin !== url.origin) next.searchParams.delete('api_key');
        url = next;
      }
    } catch (error) { onFailure(error); throw error; }
  };
}

export async function createFulltextService({storage, fetchImpl = publicFetch, openAlexApiKey = '', timeoutMs = 120_000, download = downloadOpenAccessPdf} = {}) {
  if (!storage?.DB || !storage?.BUCKET) throw Error('Fulltext needs local storage');
  const {DB, BUCKET} = storage;
  await DB.prepare(`CREATE TABLE IF NOT EXISTS desktop_fulltext (
    owner TEXT NOT NULL, item_id TEXT NOT NULL, identity TEXT NOT NULL,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    sha256 TEXT NOT NULL, PRIMARY KEY(owner,item_id,identity))`).run();
  const jobs = new Map();
  let closed = false;
  const read = async () => {
    const row = await DB.prepare('SELECT payload,revision FROM workspaces WHERE owner=?').bind(OWNER).first();
    return row ? {state: JSON.parse(row.payload), revision: row.revision} : {state: {items: []}, revision: 0};
  };
  const liveItem = (current, id) => {
    const item = current.state.items.find(value => value.id === id && !value.deletedAt);
    if (!item) throw fail('条目不存在或已移入回收站', 'item_not_found', 404);
    return item;
  };
  async function existing(current, item, key) {
    const row = await DB.prepare('SELECT f.attachment_id,f.sha256,a.object_key,a.size FROM desktop_fulltext f JOIN attachments a ON a.id=f.attachment_id WHERE f.owner=? AND f.item_id=? AND f.identity=? AND a.owner=? AND a.item_id=?').bind(OWNER, item.id, key, OWNER, item.id).first();
    const attachment = row && (item.attachments || []).find(value => value.id === row.attachment_id);
    if (!attachment) return null;
    const object = await BUCKET.get(row.object_key);
    if (!object || object.size !== row.size || digest(new Uint8Array(await object.arrayBuffer())) !== row.sha256) return null;
    return {attached: true, existing: true, ...current, attachment};
  }
  async function run(input, job, requestSignal) {
    let operation;
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(timeoutMs), ...(requestSignal ? [requestSignal] : [])]);
    try {
      abort(signal);
      const start = await read(), original = liveItem(start, input.itemId);
      const candidate = fulltextCandidate(input.candidate, original), key = digest(identity(candidate));
      const present = await existing(start, original, key);
      abort(signal);
      if (present) return json(present);
      operation = await beginWorkspaceOperation(DB, OWNER);
      let networkFailure = false;
      const result = await download(candidate, {openAlexApiKey, fetchImpl: createFulltextFetch({fetchImpl, signal, onFailure: () => { networkFailure = true; }}), timeoutMs: 20_000});
      abort(signal);
      if (!result) return json({attached: false, code: networkFailure ? 'network_unavailable' : 'not_open_access', reason: networkFailure ? '开放获取服务连接失败，请检查网络后重试' : '没有找到可公开下载的 PDF，可打开原文查看合法获取方式'});
      const bytes = new Uint8Array(result.bytes);
      if (bytes.byteLength > MAX_BYTES) throw fail('开放获取全文超过 20 MB', 'too_large', 413);
      if (Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-') throw fail('开放获取链接返回的不是 PDF', 'not_pdf', 502);
      const hash = digest(bytes);
      // Re-read after network I/O so unrelated notes/edits are never overwritten.
      const current = await read(), item = liveItem(current, input.itemId);
      if (identity(item) !== identity(original)) throw fail('文献标识已变化，请重新下载', 'item_changed', 409);
      const found = await existing(current, item, key);
      if (found) return json(found);
      // A manually added identical PDF is also a duplicate, not another file.
      const rows = (await DB.prepare('SELECT id,object_key FROM attachments WHERE owner=? AND item_id=? AND size=?').bind(OWNER, item.id, bytes.byteLength).all()).results;
      for (const row of rows) {
        abort(signal);
        const attachment = (item.attachments || []).find(value => value.id === row.id && value.kind !== 'link');
        const object = attachment && await BUCKET.get(row.object_key);
        if (object && digest(new Uint8Array(await object.arrayBuffer())) === hash) return json({attached: true, existing: true, ...current, attachment});
      }
      await assertWorkspaceOperation(DB, operation);
      abort(signal);
      const id = randomUUID(), objectKey = `${encodeURIComponent(OWNER)}/${id}`, createdAt = new Date().toISOString();
      const attachment = {id, name: filename(result.filename || candidate.title), size: bytes.byteLength, mime: 'application/pdf', createdAt};
      const prior = structuredClone(item);
      item.attachments = [...(item.attachments || []), attachment];
      invalidateAI(prior, item, createdAt);
      await BUCKET.put(objectKey, bytes);
      try {
        abort(signal);
        await assertWorkspaceOperation(DB, operation);
        abort(signal);
        job.phase = 'saving';
        const payload = JSON.stringify(current.state);
        // The local adapter batches these synchronous SQLite statements into one
        // transaction. A stale revision/purge writes neither row nor attachment.
        const results = await DB.batch([
          DB.prepare('INSERT INTO attachments(id,owner,item_id,object_key,name,size,mime,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM workspaces WHERE owner=? AND revision=?) AND EXISTS(SELECT 1 FROM workspace_guards WHERE owner=? AND epoch=? AND blocked=0)').bind(id, OWNER, item.id, objectKey, attachment.name, attachment.size, attachment.mime, createdAt, OWNER, current.revision, OWNER, operation.epoch),
          DB.prepare('UPDATE workspaces SET payload=?,revision=revision+1,updated_at=? WHERE owner=? AND revision=? AND EXISTS(SELECT 1 FROM attachments WHERE id=?)').bind(payload, createdAt, OWNER, current.revision, id),
          DB.prepare('INSERT OR REPLACE INTO desktop_fulltext(owner,item_id,identity,attachment_id,sha256) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM attachments WHERE id=?)').bind(OWNER, item.id, key, id, hash, id),
        ]);
        if (results[0].meta.changes !== 1 || results[1].meta.changes !== 1) throw fail('资料库已变化，请刷新后重试；没有覆盖已有资料', 'workspace_changed', 409);
        job.phase = 'saved';
        return json({attached: true, existing: false, state: current.state, revision: current.revision + 1, attachment});
      } catch (error) {
        await BUCKET.delete(objectKey);
        await DB.prepare('DELETE FROM attachments WHERE id=? AND owner=?').bind(id, OWNER).run();
        throw error;
      }
    } catch (error) {
      if (signal.aborted) return json({attached: false, cancelled: signal.reason?.name !== 'TimeoutError', code: signal.reason?.name === 'TimeoutError' ? 'timeout' : 'cancelled', reason: signal.reason?.name === 'TimeoutError' ? '全文下载超时，请稍后重试' : '已取消全文下载'});
      if (error?.code && error?.status) return json({attached: false, code: error.code, error: error.message, reason: error.message}, error.status);
      // Resolver errors are user-safe Chinese messages, while raw OS errors may
      // contain paths. Never echo those or URLs with provider API keys.
      const reason = /^开放获取/.test(error?.message || '') ? error.message.slice(0, 200) : '开放获取全文下载失败，请检查网络或稍后重试';
      return json({attached: false, code: 'download_failed', reason});
    } finally { await endWorkspaceOperation(DB, operation); }
  }
  return {
    async handle(request) {
      const path = new URL(request.url).pathname;
      if (!['/api/identifiers/attach', '/api/desktop/fulltext/cancel'].includes(path)) return null;
      if (request.method !== 'POST') return json({error: 'method_not_allowed'}, 405);
      if (closed) return json({error: '本地资料库正在关闭', code: 'closed'}, 503);
      if (request.headers.get('x-pkm-user') && request.headers.get('x-pkm-user') !== OWNER) return json({error: '本地账号已变化', code: 'account_changed'}, 409);
      let input;
      try {
        if (Number(request.headers.get('content-length')) > 6000) throw Error();
        const body = await request.text();
        if (body.length > 6000) throw Error();
        input = JSON.parse(body);
        if (!input || Array.isArray(input) || typeof input !== 'object' || !text(input.itemId, 200) || input.itemId.length > 200 || (input.requestId !== undefined && (typeof input.requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(input.requestId)))) throw Error();
      } catch { return json({error: '全文下载请求无效', code: 'invalid_request'}, 400); }
      if (path.endsWith('/cancel')) {
        const job = jobs.get(input.itemId);
        if (!job || !input.requestId || job.requestId !== input.requestId) return json({cancelled: false, code: 'not_running'});
        if (job.phase !== 'downloading') return json({cancelled: false, code: 'finishing'});
        job.controller.abort();
        return json({cancelled: true});
      }
      if (jobs.has(input.itemId)) return json({attached: false, code: 'busy', reason: '这篇文献正在下载，请稍候或取消当前下载'});
      const job = {controller: new AbortController(), phase: 'downloading', requestId: input.requestId || randomUUID()};
      jobs.set(input.itemId, job);
      job.promise = run(input, job, request.signal);
      try { return await job.promise; } finally { if (jobs.get(input.itemId) === job) jobs.delete(input.itemId); }
    },
    async close() {
      closed = true;
      for (const job of jobs.values()) if (job.phase === 'downloading') job.controller.abort();
      await Promise.allSettled([...jobs.values()].map(job => job.promise));
    },
  };
}
