// Exact, read-only bibliographic lookup. Never fetch a caller-supplied URL.
import {sharedCrossrefFetch} from './crossref-gate.mjs';
import {normalizeResearchDOI} from './research-search.mjs';
import {enrichIdentifierResult} from './open-access.mjs';

const SOURCES = {doi: 'Crossref', pmid: 'PubMed', isbn: 'OpenLibrary', arxiv: 'arXiv', ads: 'ADS'};
const MAX_BYTES = 2 * 1024 * 1024;
const clockSQL = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const ATOM = 'http://www.w3.org/2005/Atom', ARXIV = 'http://arxiv.org/schemas/atom';
const messages = {
  invalid_identifier: '请输入有效的 DOI、PMID、ISBN、arXiv ID 或 ADS Bibcode',
  invalid_response: '文献来源返回的元数据格式无效，请稍后重试',
  identifier_mismatch: '文献来源没有返回与输入标识符精确对应的记录',
  response_too_large: '文献来源响应过大，已停止读取',
  redirect_refused: '文献来源返回了重定向，已停止请求',
  request_timeout: '标识符查询超时，请稍后重试',
  queue_timeout: '文献来源请求繁忙，请稍后重试',
  rate_limited: '文献来源暂时限流，请稍后重试',
  storage_error: '查询限流存储暂不可用，请稍后重试',
  http_error: '文献来源暂不可用，请稍后重试',
  network_error: '无法连接文献来源，请稍后重试',
  source_unavailable: '已识别 ADS Bibcode，但当前未配置 ADS API 凭据，暂不能查询 ADS 元数据'
};
const problem = (code, status = 502) => Object.assign(new Error(messages[code] || messages.network_error), {code, status});
const invalid = () => { throw problem('invalid_identifier', 400); };
const malformed = () => { throw problem('invalid_response'); };
const object = v => { if (!v || typeof v !== 'object' || Array.isArray(v)) malformed(); return v; };
const string = v => { if (v == null) return ''; if (typeof v !== 'string') malformed(); return v; };
const array = v => { if (v == null) return []; if (!Array.isArray(v)) malformed(); return v; };
const decode = value => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code) => {
  if (code[0] !== '#') return ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '})[code.toLowerCase()];
  const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
// Strip only recognized formatting; do not erase scientific comparisons such as p < 0.05.
const formatTags = /<\/?(?:jats:)?(?:abstract|sec|title|label|p|div|span|br|i|b|u|em|strong|italic|bold|sup|sub|xref|ext-link|list|list-item)\b(?:\s+[a-z_:][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))*\s*\/?>/gi;
const plain = (v, max = 20000) => string(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const clean = (v, max = 20000) => plain(decode(string(v).replace(formatTags, ' ')), max);
const authors = (values, sanitize = clean) => values.map(v => sanitize(v, 200)).filter(Boolean).slice(0, 100).join('; ').slice(0, 3000);
const doiURL = doi => 'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/');

export function normalizeISBN(value) {
  if (typeof value !== 'string') return null;
  const id = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(id)) return [...id].reduce((sum, c, i) => sum + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11 === 0 ? id : null;
  if (/^97[89]\d{10}$/.test(id)) return [...id].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0 ? id : null;
  return null;
}
function normalizeArxiv(value) {
  const v = value.replace(/^arxiv:\s*/i, '');
  const modern = /^(\d{2})(0[1-9]|1[0-2])\.(\d{4,5})(v[1-9]\d*)?$/i.exec(v);
  if (modern) {
    const year = Number(modern[1]), month = Number(modern[2]), size = modern[3].length;
    if (year < 7 || year === 7 && month < 4 || size !== (year < 15 ? 4 : 5)) return null;
    return v.toLowerCase();
  }
  const legacy = /^([a-z][a-z.-]*)\/(\d{2})(0[1-9]|1[0-2])\d{3}(v[1-9]\d*)?$/i.exec(v);
  if (!legacy || !(Number(legacy[2]) >= 91 || Number(legacy[2]) <= 7) || legacy[2] === '07' && Number(legacy[3]) > 3) return null;
  return v.replace(/V(\d+)$/, 'v$1');
}
export function parseIdentifier(input) {
  const raw = typeof input === 'string' ? input : input && typeof input === 'object' && !Array.isArray(input) ? input.identifier : null;
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 600 || /[\x00-\x1f\x7f]/.test(raw)) invalid();
  let value = raw.trim(), kind;
  if (/^https?:\/\//i.test(value)) {
    let u; try { u = new URL(value); } catch { invalid(); }
    if (u.username || u.password || u.port || u.search || u.hash) invalid();
    if (['doi.org', 'dx.doi.org'].includes(u.hostname)) { kind = 'doi'; value = u.pathname.slice(1); }
    else if (u.hostname === 'pubmed.ncbi.nlm.nih.gov' && /^\/\d+\/?$/.test(u.pathname)) { kind = 'pmid'; value = u.pathname.replace(/\//g, ''); }
    else if (['arxiv.org', 'www.arxiv.org', 'export.arxiv.org'].includes(u.hostname) && /^\/(abs|pdf)\//.test(u.pathname)) { kind = 'arxiv'; value = u.pathname.replace(/^\/(abs|pdf)\//, '').replace(/\.pdf$/i, ''); }
    else if (u.hostname === 'ui.adsabs.harvard.edu' && /^\/abs\/[^/]+(?:\/abstract)?\/?$/.test(u.pathname)) { kind = 'ads'; value = u.pathname.split('/')[2]; }
    else invalid();
    if (kind !== 'doi') { try { value = decodeURIComponent(value); } catch { invalid(); } }
  } else {
    const prefix = /^(doi|pmid|isbn(?:-1[03])?|arxiv|ads|bibcode)\s*:\s*/i.exec(value);
    if (prefix) { kind = prefix[1].toLowerCase().replace(/^isbn.*$/, 'isbn').replace('bibcode', 'ads'); value = value.slice(prefix[0].length); }
  }
  if (!kind) {
    if (/^10\./.test(value)) kind = 'doi';
    else if (normalizeArxiv(value)) kind = 'arxiv';
    else if (/^\d{4}[A-Za-z.&\d]{5}[A-Za-z.\d]{4}[A-Za-z.\d][.\d]{4}[A-Za-z.]$/.test(value)) kind = 'ads';
    else if (/^[\dXx -]+$/.test(value) && [10, 13].includes(value.replace(/[ -]/g, '').length)) kind = 'isbn';
    else if (/^[1-9]\d{0,11}$/.test(value)) kind = 'pmid';
    else invalid();
  }
  const normalized = kind === 'doi' ? normalizeResearchDOI(value) : kind === 'isbn' ? normalizeISBN(value) : kind === 'arxiv' ? normalizeArxiv(value) : kind === 'pmid' ? (/^[1-9]\d{0,11}$/.test(value) ? value : null) : /^\d{4}[A-Za-z.&\d]{5}[A-Za-z.\d]{4}[A-Za-z.\d][.\d]{4}[A-Za-z.]$/.test(value) ? value : null;
  if (!normalized || /[\x00-\x1f\x7f]/.test(normalized)) invalid();
  return {kind, identifier: normalized, source: SOURCES[kind]};
}
const makeURL = (base, params) => { const u = new URL(base); u.search = new URLSearchParams(params).toString(); return u; };
function requestURL({kind, identifier}) {
  if (kind === 'doi') return makeURL('https://api.crossref.org/works', {filter: 'doi:' + identifier, rows: '2'});
  if (kind === 'pmid') return makeURL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', {db: 'pubmed', id: identifier, retmode: 'json', tool: 'KnowledgeAtlas'});
  if (kind === 'isbn') return makeURL('https://openlibrary.org/api/books', {bibkeys: 'ISBN:' + identifier, format: 'json', jscmd: 'data'});
  return makeURL('https://export.arxiv.org/api/query', {id_list: identifier, start: '0', max_results: '1'});
}
function withSignal(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}
async function responseText(response, signal) {
  if (!response || typeof response.status !== 'number' || !response.headers?.get) malformed();
  if (response.status >= 300 && response.status < 400) { void response.body?.cancel().catch(() => {}); throw problem('redirect_refused'); }
  if (!response.ok) { void response.body?.cancel().catch(() => {}); throw problem([429, 503].includes(response.status) ? 'rate_limited' : 'http_error'); }
  if (!response.body?.getReader) malformed();
  const reader = response.body.getReader(); let size = 0, out = '';
  const decoder = new TextDecoder('utf-8', {fatal: true});
  try {
    if (Number(response.headers.get('content-length')) > MAX_BYTES) throw problem('response_too_large');
    for (;;) {
      const {done, value} = await withSignal(reader.read(), signal); if (done) break;
      size += value.byteLength; if (size > MAX_BYTES) throw problem('response_too_large');
      out += decoder.decode(value, {stream: true});
    }
    return out + decoder.decode();
  } finally { void reader.cancel().catch(() => {}); reader.releaseLock(); }
}
async function gatedText(db, target, kind, fetchImpl, signal) {
  // One persisted slot per provider across Workers/users, separate from Crossref.
  // arXiv always retains >=3 seconds of cooldown, including after transport errors.
  const token = crypto.randomUUID(), spacing = kind === 'arxiv' ? 3000 : 1000;
  try {
    await withSignal(db.prepare('INSERT OR IGNORE INTO identifier_gate(provider) VALUES(?)').bind(kind).run(), signal);
    for (;;) {
      signal.throwIfAborted();
      if (await withSignal(db.prepare(`UPDATE identifier_gate SET token=?,lease_until=${clockSQL}+30000 WHERE provider=? AND lease_until<=${clockSQL} AND next_at<=${clockSQL} RETURNING spacing`).bind(token, kind).first(), signal)) break;
      await withSignal(new Promise(resolve => setTimeout(resolve, 250)), signal);
    }
  } catch { throw problem(signal.aborted ? 'queue_timeout' : 'storage_error'); }
  let retry = 0;
  try {
    signal.throwIfAborted();
    const response = await withSignal(fetchImpl(target, {signal, redirect: 'manual', headers: {Accept: kind === 'arxiv' ? 'application/atom+xml' : 'application/json', 'User-Agent': 'KnowledgeAtlas/3.0 (identifier metadata lookup)'}}), signal);
    if ([429, 503].includes(response.status)) {
      const h = response.headers.get('retry-after');
      retry = /^\d+$/.test(h || '') ? Number(h) * 1000 : Date.parse(h || '') - Date.now();
      retry = Number.isFinite(retry) ? Math.max(1000, Math.min(retry, 86400000)) : 60000;
    }
    return await responseText(response, signal);
  } finally {
    try { await db.prepare(`UPDATE identifier_gate SET token=NULL,lease_until=0,spacing=MAX(spacing,?),next_at=${clockSQL}+MAX(spacing,?,?) WHERE provider=? AND token=?`).bind(spacing, spacing, retry, kind, token).run(); }
    catch { throw problem('storage_error'); }
  }
}
function candidate(source, fields, sanitize = clean) {
  const result = {source, title: '', authors: '', journal: '', date: '', type: '', doi: '', pmid: '', isbn: '', arxiv: '', url: '', abstract: '', ...fields};
  result.title = sanitize(result.title, 1000); if (!result.title) malformed();
  for (const [field, max] of Object.entries({journal: 500, date: 40, type: 200, abstract: 20000})) result[field] = sanitize(result[field], max);
  return result;
}
function dateParts(value) {
  if (value == null) return '';
  const parts = object(value)['date-parts'];
  if (!Array.isArray(parts) || parts.length !== 1 || !Array.isArray(parts[0])) malformed();
  const d = parts[0];
  if (d.length < 1 || d.length > 3 || d.some(n => !Number.isInteger(n)) || d[0] < 1000 || d[0] > 2999 || d.length > 1 && (d[1] < 1 || d[1] > 12) || d.length > 2 && (d[2] < 1 || d[2] > new Date(Date.UTC(d[0], d[1], 0)).getUTCDate())) malformed();
  return d.map((n, i) => i ? String(n).padStart(2, '0') : String(n)).join('-');
}
function crossref(data, id) {
  const rows = object(object(data).message).items;
  if (!Array.isArray(rows) || rows.length > 2) malformed();
  if (!rows.length) return [];
  const exact = rows.filter(r => normalizeResearchDOI(string(object(r).DOI)) === id);
  if (exact.length !== 1) throw problem('identifier_mismatch');
  const r = exact[0];
  const licenses = array(r.license), links = array(r.link);
  const oa = licenses.some(l => /creativecommons\.org\/(?:licenses|publicdomain)/i.test(string(object(l).URL)));
  const pdf = oa ? links.map(l => object(l)).find(l => string(l['content-type']).toLowerCase() === 'application/pdf' && /^https:/i.test(string(l.URL)))?.URL : '';
  return [candidate('Crossref', {title: array(r.title).map(string)[0], authors: authors(array(r.author).map(a => { object(a); return string(a.name) || [string(a.given), string(a.family)].filter(Boolean).join(' '); })), journal: array(r['container-title']).map(string)[0], date: dateParts(r.published ?? r.issued ?? r['published-print']), type: string(r.type), doi: id, url: doiURL(id), abstract: string(r.abstract), ...(pdf ? {pdfUrl: string(pdf), oa: true} : {})})];
}
function pubmed(data, id) {
  if (object(data).error) malformed();
  const r = object(data.result);
  if (!Array.isArray(r.uids)) malformed();
  const ids = r.uids.map(string);
  if (ids.length === 0 && !r[id]) return [];
  if (ids.length !== 1 || ids[0] !== id) throw problem('identifier_mismatch');
  const record = object(r[id]);
  if (record.error) { if (/cannot get document summary|invalid uid/i.test(string(record.error))) return []; malformed(); }
  if (string(record.uid) !== id) throw problem('identifier_mismatch');
  const articleids = array(record.articleids).map(object);
  for (const a of articleids) { string(a.idtype); string(a.value); }
  const pmids = articleids.filter(a => a.idtype === 'pubmed');
  if (pmids.some(a => a.value !== id)) throw problem('identifier_mismatch');
  const doi = normalizeResearchDOI(articleids.find(a => a.idtype === 'doi')?.value) || '';
  const pmcid = String(articleids.find(a => a.idtype === 'pmc')?.value || '').toUpperCase();
  const types = array(record.pubtype).map(string);
  return [candidate('PubMed', {title: string(record.title), authors: authors(array(record.authors).map(a => string(object(a).name))), journal: string(record.fulljournalname) || string(record.source), date: string(record.pubdate), type: types.join('; '), doi, pmid: id, pmcid: /^PMC\d+$/.test(pmcid) ? pmcid : '', url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`})];
}
function isbn(data, id) {
  object(data); const key = 'ISBN:' + id;
  if (!Object.hasOwn(data, key)) { if (Object.keys(data).length) throw problem('identifier_mismatch'); return []; }
  const r = object(data[key]), ids = object(r.identifiers);
  const matches = [...array(ids.isbn_10), ...array(ids.isbn_13)].map(string).map(normalizeISBN);
  if (!matches.includes(id)) throw problem('identifier_mismatch');
  const edition = string(r.key);
  if (!/^\/books\/OL\d+M$/.test(edition)) throw problem('identifier_mismatch');
  return [candidate('OpenLibrary', {title: string(r.title), authors: authors(array(r.authors).map(a => string(object(a).name))), date: string(r.publish_date), type: 'book', isbn: id, url: 'https://openlibrary.org' + edition})];
}
// Small bounded XML reader for Atom. No DTD, entity definitions, external resources,
// browser DOM, or executing markup. Namespace and direct-child matching are explicit.
function parseAtom(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) malformed();
  const root = {children: [], namespaces: Object.create(null), parts: []}, stack = [root]; let at = 0, nodes = 0;
  const addText = (s, literal = false) => { if (stack.length === 1 && s.trim()) malformed(); stack.at(-1).parts.push(literal ? s : xmlDecode(s)); };
  while (at < xml.length) {
    if (xml[at] !== '<') { const end = xml.indexOf('<', at); const next = end < 0 ? xml.length : end; addText(xml.slice(at, next)); at = next; continue; }
    if (xml.startsWith('<!--', at)) { const end = xml.indexOf('-->', at + 4); if (end < 0) malformed(); at = end + 3; continue; }
    if (xml.startsWith('<![CDATA[', at)) { const end = xml.indexOf(']]>', at + 9); if (end < 0) malformed(); addText(xml.slice(at + 9, end), true); at = end + 3; continue; }
    if (xml.startsWith('<?xml ', at) && at === 0) { const end = xml.indexOf('?>', at); if (end < 0) malformed(); at = end + 2; continue; }
    const end = xml.indexOf('>', at); if (end < 0) malformed();
    const tag = xml.slice(at + 1, end); at = end + 1;
    if (tag.startsWith('/')) { if (stack.length < 2 || tag.slice(1).trim() !== stack.at(-1).name) malformed(); stack.pop(); continue; }
    const match = /^([A-Za-z_][\w:.-]*)([\s\S]*?)(\/)?$/.exec(tag); if (!match || ++nodes > 5000 || stack.length > 32) malformed();
    const parent = stack.at(-1), namespaces = Object.assign(Object.create(null), parent.namespaces), attrs = Object.create(null);
    let rest = match[2];
    while (rest.trim()) { const a = /^\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/.exec(rest); if (!a || Object.hasOwn(attrs, a[1])) malformed(); attrs[a[1]] = xmlDecode(a[2] ?? a[3]); rest = rest.slice(a[0].length); }
    for (const [key, value] of Object.entries(attrs)) { if (key === 'xmlns') namespaces[''] = value; else if (key.startsWith('xmlns:')) namespaces[key.slice(6)] = value; }
    const names = match[1].split(':'); if (names.length > 2 || names.length === 2 && !namespaces[names[0]]) malformed();
    const node = {name: match[1], local: names.at(-1), namespace: namespaces[names.length === 2 ? names[0] : ''] || '', namespaces, children: [], parts: []};
    parent.children.push(node); parent.parts.push(node); if (!match[3]) stack.push(node);
  }
  if (stack.length !== 1 || root.children.length !== 1) malformed();
  const feed = root.children[0]; if (feed.local !== 'feed' || feed.namespace !== ATOM) malformed(); return feed;
}
function xmlDecode(value) {
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(value)) malformed();
  return decode(value);
}
const children = (node, name, ns = ATOM) => node.children.filter(n => n.local === name && n.namespace === ns);
const xmlText = node => node.parts.map(p => typeof p === 'string' ? p : xmlText(p)).join('');
function field(node, name, ns = ATOM) { const found = children(node, name, ns); if (found.length > 1) malformed(); return found.length ? xmlText(found[0]) : ''; }
function arxiv(xml, id) {
  const entries = children(parseAtom(xml), 'entry');
  if (!entries.length) return [];
  if (entries.length !== 1) malformed();
  const r = entries[0], rawID = field(r, 'id');
  let resolved; try { resolved = parseIdentifier(rawID); } catch { throw problem('invalid_response'); }
  if (resolved.kind !== 'arxiv' || (/v\d+$/.test(id) ? resolved.identifier !== id : resolved.identifier.replace(/v\d+$/, '') !== id)) throw problem('identifier_mismatch');
  const published = field(r, 'published');
  if (published && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(published) || !Number.isFinite(Date.parse(published)) || new Date(published).toISOString() !== published.replace('Z', '.000Z'))) malformed();
  const doi = normalizeResearchDOI(field(r, 'doi', ARXIV)) || '';
  return [candidate('arXiv', {title: field(r, 'title'), authors: authors(children(r, 'author').map(a => field(a, 'name')), plain), journal: field(r, 'journal_ref', ARXIV), date: published.slice(0, 10), type: 'preprint', doi, arxiv: resolved.identifier, url: 'https://arxiv.org/abs/' + resolved.identifier, abstract: field(r, 'summary')}, plain)];
}

/**
 * lookupIdentifier(db, string | {identifier: string}) ->
 * {kind, identifier, source, candidates: [{source,title,authors,journal,date,type,
 * doi,pmid,isbn,arxiv,url,abstract}]}. Authors are semicolon-separated plain text.
 * An empty candidates array means an explicit not-found response; unavailable,
 * malformed, mismatched and rate-limited responses throw {status,code,message}.
 * options are server-side dependency injection only; do not copy HTTP body into it.
 */
export async function lookupIdentifier(db, input, {fetchImpl = fetch, timeoutMs = 10000, signal: callerSignal, enrich = false, openAlexApiKey = ''} = {}) {
  const parsed = parseIdentifier(input);
  if (parsed.kind === 'ads') throw problem('source_unavailable', 503);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(problem('request_timeout', 504)), Math.max(1, Math.min(15000, Number(timeoutMs) || 10000)));
  const signal = callerSignal ? AbortSignal.any([callerSignal, controller.signal]) : controller.signal;
  try {
    signal.throwIfAborted();
    const target = requestURL(parsed);
    const body = parsed.kind === 'doi'
      ? await withSignal(sharedCrossrefFetch(db, target, {signal}, async (url, options) => { const response = await withSignal(fetchImpl(url, options), options.signal); if (response.status >= 300 && response.status < 400) { void response.body?.cancel().catch(() => {}); throw problem('redirect_refused'); } return response; }).then(response => responseText(response, signal)), signal)
      : await withSignal(gatedText(db, target, parsed.kind, fetchImpl, signal), signal);
    let candidates;
    if (parsed.kind === 'arxiv') candidates = arxiv(body, parsed.identifier);
    else {
      let data; try { data = JSON.parse(body); } catch { malformed(); }
      candidates = ({doi: crossref, pmid: pubmed, isbn})[parsed.kind](data, parsed.identifier);
    }
    const result = {...parsed, candidates};
    return enrich ? await enrichIdentifierResult(result, {openAlexApiKey}) : result;
  } catch (error) {
    if (error?.code && Object.hasOwn(messages, error.code)) throw problem(error.code, error.status || (error.code.endsWith('timeout') ? 504 : 502));
    throw problem(signal.aborted ? 'request_timeout' : 'network_error', signal.aborted ? 504 : 502);
  } finally { clearTimeout(timer); }
}
