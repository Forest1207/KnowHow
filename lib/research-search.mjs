// Independent bounded retrieval. Does not read or mutate the discovery pool or library.
import {reconcileEvidence} from './literature-evidence.mjs';
export const RESEARCH_SOURCES = ['pubmed', 'europepmc', 'crossref'];
const SOURCE_NAMES = {pubmed: 'PubMed', europepmc: 'EuropePMC', crossref: 'Crossref'};
const MAX_BYTES = 2 * 1024 * 1024;
const invalid = message => { throw Object.assign(new Error(message), {status: 400}); };
// Strip only recognized formatting tags, never arbitrary text between scientific < and >.
// Attributes must have an explicit value; comparisons and allele notation remain literal text.
const formattingTag = /<\/?(?:jats:)?(?:abstract|sec|title|label|p|div|span|br|i|b|u|em|strong|italic|bold|sup|sub|xref|ext-link|list|list-item)\b(?:\s+[a-z_:][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))*\s*\/?>/gi;
const text = (v, max = 12000) => String(v ?? '').replace(formattingTag, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const unique = a => [...new Set(a)];
export function normalizeResearchDOI(value) {
  let d = String(value || '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  try { d = decodeURIComponent(d); } catch { return null; }
  d = d.toLowerCase();
  return /^10\.\d{4,9}\/[^\s<>"{}]+$/.test(d) && d.length <= 500 ? d : null;
}
const literal = term => '"' + term.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim() + '"';
export function planResearch(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('检索计划必须是对象');
  const question = text(input.question, 2000);
  let blocks = input.blocks;
  if (!blocks?.length) {
    const keywords = Array.isArray(input.keywords) ? input.keywords : typeof input.keywords === 'string' ? input.keywords.split(/[,;\n]/) : [];
    if (keywords.length) blocks = [keywords];
    else if (question && /^[\x20-\x7E]+$/.test(question)) blocks = [[question]];
    else invalid('请填写英文检索词或概念块；系统不会假装已翻译中文问题');
  }
  if (!Array.isArray(blocks) || blocks.length > 8) invalid('请提供 1–8 个概念块');
  blocks = blocks.map(b => {
    if (!Array.isArray(b) || !b.length || b.length > 12) invalid('每个概念块需要 1–12 个同义词');
    return unique(b.map(term => {
      if (typeof term !== 'string' || !term.trim() || term.length > 160 || /[\x00-\x1f]/.test(term)) invalid('检索词无效或过长');
      return term.trim();
    }));
  });
  const perSource = input.perSource ?? 15, limit = input.limit ?? 45;
  if (!Number.isInteger(perSource) || perSource < 1 || perSource > 20 || !Number.isInteger(limit) || limit < 1 || limit > 60) invalid('每来源限 1–20 篇，总数限 1–60 篇');
  const sources = input.sources ?? RESEARCH_SOURCES;
  if (!Array.isArray(sources) || !sources.length || sources.some(s => !RESEARCH_SOURCES.includes(s)) || unique(sources).length !== sources.length) invalid('检索来源无效');
  const yearFrom = input.yearFrom ?? null, yearTo = input.yearTo ?? null;
  for (const y of [yearFrom, yearTo]) if (y !== null && (!Number.isInteger(y) || y < 1600 || y > 2100)) invalid('年份无效');
  if (yearFrom !== null && yearTo !== null && yearFrom > yearTo) invalid('起始年份不能晚于结束年份');
  const boolean = field => blocks.map(b => '(' + b.map(t => field(literal(t))).join(' OR ') + ')').join(' AND ');
  const pubmed = boolean(t => t + '[Title/Abstract]') + (yearFrom || yearTo ? ` AND (${yearFrom || 1600}:${yearTo || 2100}[Date - Publication])` : '');
  const europepmc = boolean(t => `TITLE_ABS:${t}`) + (yearFrom || yearTo ? ` AND FIRST_PDATE:[${yearFrom || 1600}-01-01 TO ${yearTo || 2100}-12-31]` : '');
  return {version: 1, question, blocks, keywords: unique(blocks.flat()), yearFrom, yearTo, sources: [...sources], perSource, limit,
    queries: {pubmed, europepmc, crossref: blocks.flat().join(' ')},
    method: 'deterministic_keywords', warnings: ['词块内 OR、词块间 AND；Crossref 为相关性文本检索，不保证布尔逻辑。', '每来源仅检索首批结果；排序是词面相关性与来源记录，不是科学可信度。']};
}
const url = (base, params) => { const u = new URL(base); u.search = new URLSearchParams(params).toString(); return u; };
const failure = code => Object.assign(new Error(code), {code});
async function jsonRequest(u, transport, timeoutMs) {
  let timer;
  const controller = new AbortController();
  const work = async () => {
    let value = await transport(u, {signal: controller.signal, redirect: 'error'});
    if (typeof value !== 'string') {
      if (!value?.ok) throw failure(value?.status === 429 ? 'rate_limited' : 'http_error');
      if (Number(value.headers?.get('content-length')) > MAX_BYTES) throw failure('response_too_large');
      const reader = value.body?.getReader();
      if (!reader) throw failure('invalid_response');
      const decoder = new TextDecoder(); let size = 0; value = '';
      try { for (;;) { const {done, value: chunk} = await reader.read(); if (done) break; size += chunk.byteLength; if (size > MAX_BYTES) throw failure('response_too_large'); value += decoder.decode(chunk, {stream: true}); } value += decoder.decode(); }
      finally { await reader.cancel().catch(() => {}); }
    }
    if (new TextEncoder().encode(value).length > MAX_BYTES) throw failure('response_too_large');
    try { return object(JSON.parse(value)); } catch { throw failure('invalid_response'); }
  };
  try { return await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(failure('request_timeout')); }, timeoutMs); })]); }
  finally { clearTimeout(timer); }
}
const count = n => n !== null && n !== undefined && n !== '' && Number.isSafeInteger(Number(n)) && Number(n) >= 0 ? Number(n) : null;
const yearOf = v => { const match = /\b(1[6-9]\d{2}|20\d{2}|2100)\b/.exec(String(v || '')); return match ? Number(match[1]) : null; };
const types = v => unique((Array.isArray(v) ? v : []).map(x => text(x, 200)).filter(Boolean)).slice(0, 40);
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure('invalid_response');
  return value;
}
function strings(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some(v => typeof v !== 'string')) throw failure('invalid_response');
  return value;
}
function objects(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw failure('invalid_response');
  return value.map(object);
}
function stringFields(value, fields) {
  object(value);
  for (const key of fields) if (value[key] != null && typeof value[key] !== 'string') throw failure('invalid_response');
  return value;
}
function crossrefDate(value) {
  if (value == null) return null;
  object(value);
  const rows = value['date-parts'];
  if (!Array.isArray(rows) || rows.length !== 1 || !Array.isArray(rows[0])) throw failure('invalid_response');
  const parts = rows[0];
  if (parts.length < 1 || parts.length > 3 || parts.some(n => !Number.isInteger(n)) || parts[0] < 1600 || parts[0] > 2100 || (parts.length > 1 && (parts[1] < 1 || parts[1] > 12)) || (parts.length > 2 && (parts[2] < 1 || parts[2] > new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate()))) throw failure('invalid_response');
  return parts.map((n, i) => i ? String(n).padStart(2, '0') : String(n)).join('-');
}
function record(source, raw) {
  stringFields(raw, ['title', 'doi', 'pmid', 'date', 'journal', 'abstract', 'id', 'origin']);
  strings(raw.authors); strings(raw.publicationTypes);
  const doi = normalizeResearchDOI(raw.doi), pmid = /^\d{1,12}$/.test(String(raw.pmid || '')) ? String(raw.pmid) : null;
  const publicationTypes = types(raw.publicationTypes), abstract = text(raw.abstract) || null;
  return {source: SOURCE_NAMES[source], title: text(raw.title, 1000), authors: (Array.isArray(raw.authors) ? raw.authors : []).map(a => text(a, 150)).slice(0, 19),
    date: text(raw.date, 40) || null, year: yearOf(raw.date), journal: text(raw.journal, 500) || null, doi, pmid, abstract,
    url: doi ? 'https://doi.org/' + doi : pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : source === 'europepmc' ? `https://europepmc.org/article/${encodeURIComponent(raw.origin || 'MED')}/${encodeURIComponent(raw.id || '')}` : null,
    publicationTypes, sourceRecords: [{source: SOURCE_NAMES[source], doi, pmid, id: text(raw.id, 200) || doi || pmid, status: 'matched', publicationTypes,
      abstractStatus: abstract ? 'available' : 'missing', abstract, evidenceFamily: source === 'europepmc' && raw.origin === 'MED' ? 'PubMed' : SOURCE_NAMES[source]}]};
}
async function searchSource(source, plan, request) {
  const n = plan.perSource, query = plan.queries[source];
  if (source === 'pubmed') {
    const data = await request(url('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi', {db: 'pubmed', term: query, retmode: 'json', retmax: String(n), sort: 'relevance'}));
    const result = data.esearchresult;
    if (data.error || result?.ERROR || !Array.isArray(result?.idlist) || result.idlist.length > n || result.idlist.some(x => !/^\d{1,12}$/.test(String(x)))) throw failure('invalid_response');
    const ids = unique(result.idlist.map(String)); let records = [];
    if (ids.length) {
      const summary = await request(url('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', {db: 'pubmed', id: ids.join(','), retmode: 'json'}));
      if (!summary.result || summary.error || ids.some(id => !summary.result[id] || summary.result[id].error)) throw failure('invalid_response');
      records = ids.map(id => { const r = stringFields(summary.result[id], ['title', 'pubdate', 'fulljournalname', 'source']); objects(r.authors).forEach(a => stringFields(a, ['name'])); objects(r.articleids).forEach(a => stringFields(a, ['idtype', 'value'])); strings(r.pubtype); return record(source, {id, pmid: id, title: r.title, authors: r.authors?.map(a => a.name), date: r.pubdate, journal: r.fulljournalname || r.source,
        doi: r.articleids?.find(a => a.idtype === 'doi')?.value, publicationTypes: r.pubtype}); });
    }
    return {records, total: count(result.count), cursor: null, note: 'ESummary 无摘要；摘要仅在 Europe PMC 返回同篇记录时合并。'};
  }
  if (source === 'europepmc') {
    const data = await request(url('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {query, format: 'json', resultType: 'core', pageSize: String(n), cursorMark: '*'}));
    if (data.error || !Array.isArray(data.resultList?.result)) throw failure('invalid_response');
    return {records: data.resultList.result.slice(0, n).map(r => { object(r); if (r.authorList != null) object(r.authorList); objects(r.authorList?.author).forEach(a => stringFields(a, ['fullName', 'firstName', 'lastName'])); return record(source, {id: r.id, origin: r.source, pmid: r.pmid || (r.source === 'MED' ? r.id : null), doi: r.doi, title: r.title,
      authors: r.authorList?.author?.map(a => a.fullName || [a.firstName, a.lastName].filter(Boolean).join(' ')), date: r.firstPublicationDate || r.pubYear,
      journal: r.journalInfo?.journal?.title, abstract: r.abstractText, publicationTypes: r.pubTypeList?.pubType}); }), total: count(data.hitCount), cursor: text(data.nextCursorMark, 2000) || null};
  }
  const params = {query, rows: String(n)};
  const filters = []; if (plan.yearFrom) filters.push(`from-pub-date:${plan.yearFrom}-01-01`); if (plan.yearTo) filters.push(`until-pub-date:${plan.yearTo}-12-31`); if (filters.length) params.filter = filters.join(',');
  const data = await request(url('https://api.crossref.org/works', params));
  if (!Array.isArray(data.message?.items)) throw failure('invalid_response');
  return {records: data.message.items.slice(0, n).map(r => { stringFields(r, ['DOI', 'abstract', 'type']); strings(r.title); strings(r['container-title']); objects(r.author).forEach(a => stringFields(a, ['name', 'given', 'family'])); return record(source, {doi: r.DOI, title: r.title?.[0], authors: r.author?.map(a => a.name || [a.given, a.family].filter(Boolean).join(' ')),
    date: crossrefDate(r.published ?? r['published-print']), journal: r['container-title']?.[0], abstract: r.abstract, publicationTypes: r.type ? [r.type] : []}); }), total: count(data.message['total-results']), cursor: text(data.message['next-cursor'], 2000) || null};
}
const titleKey = r => r.year && r.title ? r.title.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '') + ':' + r.year : null;
function matches(a, b) {
  if (a.doi && b.doi && a.doi !== b.doi || a.pmid && b.pmid && a.pmid !== b.pmid) return false;
  if (a.doi && b.doi && a.doi === b.doi || a.pmid && b.pmid && a.pmid === b.pmid) return true;
  if (a.dedupAmbiguous || b.dedupAmbiguous) return false;
  return Boolean(titleKey(a) && titleKey(a) === titleKey(b));
}
export function deduplicateResearch(records, keywords = []) {
  const out = [];
  for (const raw of records) {
    if (!raw.title) continue;
    const r = {...raw, sourceRecords: [...raw.sourceRecords], publicationTypes: [...raw.publicationTypes]};
    let same = out.filter(x => matches(x, r));
    // An identifier-less title/year record must not bridge conflicting clusters.
    if (same.some((a, i) => same.slice(i + 1).some(b => !matches(a, b)))) { same = []; r.dedupAmbiguous = true; }
    for (const old of same) {
      out.splice(out.indexOf(old), 1);
      for (const k of ['doi', 'pmid', 'abstract', 'journal', 'date', 'year', 'url']) r[k] ||= old[k];
      if (!r.authors.length) r.authors = old.authors;
      r.sourceRecords.push(...old.sourceRecords); r.publicationTypes = unique([...r.publicationTypes, ...old.publicationTypes]);
    }
    out.push(r);
  }
  return out.map(r => {
    r.sourceRecords = r.sourceRecords.filter((item, i, all) => all.findIndex(other => other.source === item.source && other.id === item.id && other.doi === item.doi && other.pmid === item.pmid) === i).slice(0, 10);
    const evidenceLevel = reconcileEvidence(r.sourceRecords), type = evidenceLevel === 'verified_review' ? 'review' : evidenceLevel === 'research_evidence' ? 'article' : 'unknown';
    const title = r.title.toLowerCase(), abstract = (r.abstract || '').toLowerCase();
    const matchedTerms = keywords.filter(k => title.includes(k.toLowerCase()) || abstract.includes(k.toLowerCase()));
    const lexical = keywords.reduce((sum, k) => sum + (title.includes(k.toLowerCase()) ? 3 : abstract.includes(k.toLowerCase()) ? 1 : 0), 0);
    const families = unique(r.sourceRecords.map(s => s.evidenceFamily)).length;
    const score = lexical + (lexical ? Math.min(2, families - 1) * 0.25 : 0);
    return {...r, id: 'research:' + (r.doi || (r.pmid ? 'pmid:' + r.pmid : titleKey(r) || r.title.toLowerCase())), type, evidenceLevel,
      abstractStatus: r.abstract ? 'available' : 'missing', rank: {score, matchedTerms, basis: 'lexical_and_source_coverage_not_scientific_confidence'}};
  }).sort((a, b) => b.rank.score - a.rank.score || a.id.localeCompare(b.id));
}
export async function runResearchSearch(input, {fetchText = fetch, crossrefFetch = fetch, now = new Date().toISOString(), timeoutMs = 15000} = {}) {
  const plan = planResearch(input), sources = [], records = [];
  timeoutMs = Math.max(1, Math.min(15000, Number(timeoutMs) || 15000));
  // Sequential sources cooperate with shared rate-limit gates. Failure is isolated per source.
  for (const source of plan.sources) {
    try {
      const result = await searchSource(source, plan, u => jsonRequest(u, source === 'crossref' ? crossrefFetch : fetchText, timeoutMs));
      records.push(...result.records);
      sources.push({source, status: 'ok', query: plan.queries[source], total: result.total, retrieved: result.records.length, truncated: result.total === null ? null : result.total > result.records.length,
        cursor: result.cursor, bounded: true, pagesFetched: 1, note: result.note || null, checkedAt: now});
    } catch (error) {
      const code = error.code || error.evidenceCode;
      sources.push({source, status: 'failed', query: plan.queries[source], total: null, retrieved: 0, truncated: null, cursor: null, bounded: true,
        error: ['rate_limited', 'http_error', 'response_too_large', 'invalid_response', 'request_timeout', 'queue_timeout', 'storage_error'].includes(code) ? code : 'network_error', checkedAt: now});
    }
  }
  const merged = deduplicateResearch(records, plan.keywords);
  return {plan, sources, candidates: merged.slice(0, plan.limit).map(c => ({...c, retrievedAt: now, sourceRecords: c.sourceRecords.map(r => ({...r, checkedAt: now}))})), bounded: true, retrieved: records.length, uniqueRetrieved: merged.length, truncated: merged.length > plan.limit || sources.some(s => s.truncated === true)};
}
