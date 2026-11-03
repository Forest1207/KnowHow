/** Bounded Crossref retrieval. Callers persist each page and its checkpoint in one CAS write (see ARCHITECTURE.md). */
const DAY = 86400000;
const CURSOR_IDLE_MS = 4 * 60000; // Conservative margin below Crossref's five-minute expiry.
const MAX_SEEN = 20000;
const iso = ms => new Date(Math.floor(ms / 1000) * 1000).toISOString();
const normalizeDOI = value => String(value || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').toLowerCase();
const problem = (message, status = 400) => Object.assign(new Error(message), {status});
const dateOK = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const instantOK = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/.test(value) && Number.isFinite(Date.parse(value));
const counter = value => Number.isSafeInteger(value) && value >= 0;
const clone = value => JSON.parse(JSON.stringify(value));

/** Canonical ISSN with ISO 3297 checksum; never accepts a URL. */
export function normalizeJournalIssn(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw problem('请输入有效的期刊 ISSN');
  const raw = value.trim().toUpperCase().replace(/-/g, '');
  if (!/^\d{7}[\dX]$/.test(raw)) throw problem('请输入有效的期刊 ISSN');
  const sum = [...raw].reduce((n,c,i) => n + (c === 'X' ? 10 : Number(c)) * (8-i), 0);
  if (sum % 11) throw problem('期刊 ISSN 校验位无效');
  return raw.slice(0,4)+'-'+raw.slice(4);
}
export function crossrefRetrievalKey({query,fromDate,journalIssn,untilDate,typePolicy} = {}) {
  const q = typeof query === 'string' ? query.trim().replace(/\s+/g,' ') : '';
  const issn = normalizeJournalIssn(journalIssn), end = untilDate || '', policy = typePolicy || '';
  // Keep existing checkpoints resumable when no new retrieval options were chosen.
  return JSON.stringify(issn || end || policy ? [q,fromDate,issn,end,policy] : [q,fromDate]);
}

// Public-list pool: one request/second, concurrency one. All callers in this isolate share it.
// Multi-isolate deployments MUST additionally coordinate their shared outbound budget.
let requestTail = Promise.resolve();
let nextRequestAt = 0;
let requestSpacing = 1000;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function fetchCrossref(url, {signal} = {}) {
  let release;
  const previous = requestTail;
  requestTail = new Promise(resolve => { release = resolve; });
  await previous;
  try {
    if (nextRequestAt > Date.now()) await pause(nextRequestAt - Date.now());
    signal?.throwIfAborted();
    const response = await fetch(url, {signal, redirect: 'manual', headers: {Accept: 'application/json', 'User-Agent': 'KnowledgeAtlas/2.0 (scholarly metadata retrieval)'}});
    if (response.status >= 300 && response.status < 400) throw problem('Crossref 重定向已拒绝', 502);
    const limit = Number(response.headers.get('x-rate-limit-limit'));
    const interval = /^([\d.]+)s$/.exec(response.headers.get('x-rate-limit-interval') || '');
    if (limit > 0 && interval) requestSpacing = Math.max(1000, Math.ceil(Number(interval[1]) * 1000 / limit));
    nextRequestAt = Date.now() + requestSpacing;
    if (response.status === 429 || response.status === 503) nextRequestAt = Math.max(nextRequestAt, retryTime(response.headers.get('retry-after'), Date.now()));
    // Hold the concurrency slot until the response body has fully arrived.
    const body = await response.arrayBuffer();
    return new Response(body, {status: response.status, statusText: response.statusText, headers: response.headers});
  } finally {
    nextRequestAt = Math.max(nextRequestAt, Date.now() + requestSpacing);
    release();
  }
}

function retryTime(header, now) {
  const seconds = header !== null && header !== '' ? Number(header) : NaN;
  const parsed = Number.isFinite(seconds) ? now + Math.max(0, seconds) * 1000 : Date.parse(header || '');
  return Number.isFinite(parsed) && parsed > now ? parsed : now + 60000;
}

/** Strictly validate persisted progress; never trust a client-supplied cursor or watermark. */
export function validateCrossrefCheckpoint(state) {
  if (!state || state.version !== 1 || typeof state.key !== 'string' || state.key.length > 1200 || !counter(state.revision)) throw problem('无效的 Crossref 检索进度');
  if (state.journalIssn !== undefined && normalizeJournalIssn(state.journalIssn) !== state.journalIssn) throw problem('无效的 Crossref 期刊范围');
  if (!['initial', 'incremental'].includes(state.mode) || !dateOK(state.fromDate) || !dateOK(state.untilDate) || state.fromDate > state.untilDate) throw problem('无效的 Crossref 检索日期');
  if (state.ranking !== undefined && (state.ranking !== 'relevance' || state.mode !== 'initial')) throw problem('无效的 Crossref 检索排序');
  if (state.watermark !== null && !instantOK(state.watermark)) throw problem('无效的 Crossref 检索检查点');
  if (!instantOK(state.windowFrom) || !instantOK(state.windowUntil) || state.windowFrom > state.windowUntil) throw problem('无效的 Crossref 索引窗口');
  if (!Array.isArray(state.pending) || state.pending.length > 100) throw problem('无效的 Crossref 待检索窗口');
  for (const part of state.pending) {
    if (!part || !instantOK(part.from) || !instantOK(part.until) || part.from > part.until || part.from < state.windowFrom || part.until > state.windowUntil || typeof part.cursor !== 'string' || !part.cursor || part.cursor.length > 32768 || (part.cursorAt !== null && !instantOK(part.cursorAt))) throw problem('无效的 Crossref 分页游标');
  }
  if (!Array.isArray(state.seen) || state.seen.length > MAX_SEEN || state.seen.some(d => typeof d !== 'string' || d.length > 300) || new Set(state.seen).size !== state.seen.length) throw problem('无效的 Crossref 去重记录');
  for (const key of ['pages', 'fetched', 'unique', 'restarts']) if (!counter(state[key])) throw problem('无效的 Crossref 累计进度');
  if (state.unique !== state.seen.length || typeof state.complete !== 'boolean' || state.complete !== (state.pending.length === 0)) throw problem('不一致的 Crossref 检索进度');
  if (state.retryAt !== null && !instantOK(state.retryAt)) throw problem('无效的 Crossref 重试时间');
  return clone(state);
}

function makeCheckpoint(query, fromDate, journalIssn, untilDate, typePolicy, previous, now) {
  const key = crossrefRetrievalKey({query, fromDate, journalIssn, untilDate, typePolicy});
  const matching = previous?.key === key;
  if (previous) validateCrossrefCheckpoint(previous);
  if (matching && !previous.complete) return {state: clone(previous), reset: false};
  const watermark = matching ? previous.watermark : null;
  const until = iso(now);
  const from = watermark ? iso(Math.max(0, Date.parse(watermark) - 2 * DAY)) : '1970-01-01T00:00:00.000Z';
  if (from > until) throw problem('检查点晚于当前时间');
  return {reset: !!previous && !matching, state: {
    version: 1, key, revision: previous?.revision || 0, mode: watermark ? 'incremental' : 'initial',
    // Pin request ordering for the entire cursor walk. Unmarked legacy progress
    // must keep indexed ordering; changing it mid-walk can skip records.
    ...(!watermark && query ? {ranking: 'relevance'} : {}),
    fromDate, untilDate: untilDate || until.slice(0, 10), ...(journalIssn ? {journalIssn} : {}), watermark, windowFrom: from, windowUntil: until,
    pending: [{from, until, cursor: '*', cursorAt: null}], seen: [], pages: 0, fetched: 0, unique: 0,
    restarts: 0, complete: false, retryAt: null,
  }};
}

function splitExpired(state) {
  const part = state.pending[0];
  const from = Date.parse(part.from), until = Date.parse(part.until);
  if (until <= from) return false; // A single overloaded second requires a narrower query/larger run budget.
  const middle = Math.floor((from + until) / 2000) * 1000;
  const halves = [
    {from: part.from, until: iso(middle), cursor: '*', cursorAt: null},
    {from: iso(middle + 1000), until: part.until, cursor: '*', cursorAt: null},
  ];
  if (state.mode === 'initial') halves.reverse();
  state.pending.splice(0, 1, ...halves);
  state.restarts++;
  return true;
}

export function crossrefRequestURL(query, checkpoint, rows = 100) {
  const part = checkpoint.pending[0];
  if (!part) throw problem('当前检索已完成');
  const url = new URL('https://api.crossref.org/works');
  if (query) url.searchParams.set('query.bibliographic', query);
  url.searchParams.set('filter', `${checkpoint.journalIssn ? 'issn:'+checkpoint.journalIssn+',' : ''}from-pub-date:${checkpoint.fromDate},until-pub-date:${checkpoint.untilDate},from-index-date:${part.from.slice(0, 19)},until-index-date:${part.until.slice(0, 19)}`);
  url.searchParams.set('rows', String(rows));
  // Score sorting is cursor-compatible; publication sorting is not. Discover
  // keyword matches by relevance rather than when metadata was last reindexed.
  // Journal-only runs, synchronization, and legacy cursors retain index ordering.
  url.searchParams.set('sort', checkpoint.ranking === 'relevance' ? 'score' : 'indexed');
  url.searchParams.set('order', checkpoint.mode === 'initial' ? 'desc' : 'asc');
  url.searchParams.set('cursor', part.cursor);
  return url;
}

/**
 * onPage({items, checkpoint, expectedRevision}) MUST atomically merge items AND save
 * checkpoint using the owner's database CAS revision. Rejection aborts immediately.
 * With no callback, caller must atomically persist returned items/checkpoint itself,
 * including on recoverable error. Never persist the checkpoint without its items.
 * now() is injectable for tests. No scheduler, credentials, or model calls are used.
 */
export async function runCrossrefSearch({query, fromDate, journalIssn, untilDate, typePolicy, checkpoint = null, now = Date.now, maxPages = 3, rows = 100, maxDurationMs = 25000, fetchImpl = fetchCrossref, onPage} = {}) {
  journalIssn = normalizeJournalIssn(journalIssn);
  if (typePolicy && typePolicy !== 'article_review') throw problem('无效的文献类型策略');
  if (typeof query !== 'string' || (!query.trim() && !journalIssn) || query.length > 500) throw problem('请输入有效的检索关键词');
  query = query.trim().replace(/\s+/g, ' ');
  const started = now();
  fromDate ??= checkpoint?.fromDate || iso(started - 90 * DAY).slice(0, 10);
  if (!dateOK(fromDate) || fromDate > iso(started).slice(0, 10)) throw problem('请输入有效的起始日期');
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10 || !Number.isInteger(rows) || rows < 1 || rows > 1000 || !Number.isInteger(maxDurationMs) || maxDurationMs < 100 || maxDurationMs > 60000) throw problem('无效的分页预算');
  if (untilDate && (!dateOK(untilDate) || untilDate < fromDate || untilDate > iso(started).slice(0,10))) throw problem('请输入有效的截止日期');
  const prepared = makeCheckpoint(query, fromDate, journalIssn, untilDate, typePolicy, checkpoint, started);
  let state = prepared.state;
  const items = [];
  let error = null;
  const persist = async (next, pageItems = []) => {
    const expectedRevision = state.revision;
    next.revision = expectedRevision + 1;
    if (onPage) await onPage({items: pageItems, checkpoint: clone(next), expectedRevision});
    state = next;
    items.push(...pageItems);
  };
  if (state.retryAt && Date.parse(state.retryAt) > started) return {items, checkpoint: state, complete: false, reset: prepared.reset, error: {code: 'backoff', message: 'Crossref 请求暂缓，请在重试时间后继续', retryAt: state.retryAt}};
  for (let requestCount = 0; requestCount < maxPages && state.pending.length && now() - started < maxDurationMs; requestCount++) {
    let next = clone(state);
    next.retryAt = null;
    const part = next.pending[0];
    if (part.cursor !== '*' && (!part.cursorAt || now() - Date.parse(part.cursorAt) >= CURSOR_IDLE_MS)) {
      if (!splitExpired(next)) { error = {code: 'dense_window', message: '单秒索引窗口的分页已过期，请缩小关键词或日期范围后重试'}; break; }
      await persist(next);
      next = clone(state);
    }
    let response, payload;
    try {
      response = await fetchImpl(crossrefRequestURL(query, next, rows), {signal: AbortSignal.timeout(Math.max(1, Math.min(10000, maxDurationMs - (now() - started))))});
    } catch (failure) {
      error = {code: 'request_failed', message: failure?.name === 'TimeoutError' ? 'Crossref 请求超时，可以继续检索' : 'Crossref 请求失败，可以继续检索'};
      break;
    }
      if (!response.ok) {
        const text = (await response.text().catch(() => '')).slice(0, 4000);
        if (next.pending[0].cursor !== '*' && /cursor|search_context_missing/i.test(text) && /expir|invalid|search_context_missing/i.test(text)) {
          if (splitExpired(next)) { await persist(next); continue; }
        }
        error = {code: `http_${response.status}`, message: `Crossref 暂不可用（HTTP ${response.status}）`};
        if (response.status === 429 || response.status === 503) {
          next.retryAt = iso(retryTime(response.headers.get('retry-after'), now()) + 1000);
          error.retryAt = next.retryAt;
        }
        await persist(next);
        break;
      }
    try {
      payload = await response.json();
      if (!Array.isArray(payload?.message?.items) || payload.message.items.length > rows) throw problem('Crossref 响应格式无效', 502);
    } catch (failure) {
      error = {code: 'request_failed', message: failure?.name === 'TimeoutError' ? 'Crossref 请求超时，可以继续检索' : 'Crossref 请求失败，可以继续检索'};
      break;
    }
    const works = payload.message.items;
    const seen = new Set(next.seen);
    const unique = new Map();
    for (const work of works) {
      const doi = normalizeDOI(work?.DOI);
      if (doi && doi.length <= 300 && !seen.has(doi)) unique.set(doi, work);
    }
    if (seen.size + unique.size > MAX_SEEN) { error = {code: 'scope_limit', message: '本窗口超过 20000 条唯一 DOI，请缩小关键词或日期范围'}; break; }
    for (const doi of unique.keys()) seen.add(doi);
    next.seen = [...seen];
    next.pages++;
    next.fetched += works.length;
    next.unique = seen.size;
    // total-results is advisory, not a reliable completion signal. Even an unchanged
    // cursor token can be valid; only a short/empty page establishes exhaustion.
    if (works.length < rows) next.pending.shift();
    else {
      const cursor = payload.message['next-cursor'];
      if (typeof cursor !== 'string' || !cursor || cursor.length > 32768) { error = {code: 'missing_cursor', message: 'Crossref 未返回下一页游标，检查点未推进'}; break; }
      next.pending[0].cursor = cursor;
      next.pending[0].cursorAt = iso(now());
    }
    next.complete = next.pending.length === 0;
    if (next.complete) next.watermark = next.windowUntil;
    await persist(next, [...unique.values()]);
  }
  return {items, checkpoint: state, complete: state.complete, reset: prepared.reset, error};
}
