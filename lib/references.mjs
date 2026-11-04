import {findJournalRank} from './journal-rank.mjs';
const MAX_REFERENCES = 200;
const MAX_BYTES = 5 * 1024 * 1024;
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const cleanHtml = value => clean(String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code) => {
 if (code[0] !== '#') return ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '})[code.toLowerCase()];
 const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
 return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
}));
const normalizeDoi = value => clean(value).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
const doiUrl = doi => 'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/');
const problem = (message, status = 502) => Object.assign(new Error(message), {status});

async function fetchJson(url, {fetchImpl = fetch, timeoutMs = 10000} = {}) {
 let response;
 try { response = await fetchImpl(url, {signal: AbortSignal.timeout(timeoutMs), headers: {Accept: 'application/json'}}); }
 catch { throw problem('参考文献来源暂时不可用'); }
 if (!response.ok) throw problem('参考文献来源返回了错误');
 let text;
 try { text = await response.text(); } catch { throw problem('参考文献来源响应无法读取'); }
 if (text.length > MAX_BYTES) throw problem('参考文献来源响应过大');
 try { const data = JSON.parse(text); return data && typeof data === 'object' ? data : {}; }
 catch { throw problem('参考文献来源响应格式无效'); }
}

function europePmcReference(reference, index) {
 const id = clean(reference?.id), source = clean(reference?.source);
 const doi = normalizeDoi(reference?.doi);
 const title = clean(reference?.title) || (doi ? 'DOI ' + doi : '');
 if (!title && !doi) return null;
 const url = source === 'MED' && id ? `https://pubmed.ncbi.nlm.nih.gov/${id}/` : doi ? doiUrl(doi) : '';
 return {
  id: 'epmc-' + (id || index),
  pmid: source === 'MED' ? id : '',
  title, authors: clean(reference?.authorString), journal: clean(reference?.journalAbbreviation) || clean(reference?.journalTitle),
  year: clean(reference?.pubYear), volume: clean(reference?.volume), issue: clean(reference?.issue), pages: clean(reference?.pageInfo),
  doi, url
 };
}

function crossrefReference(reference, index) {
 const doi = normalizeDoi(reference?.DOI);
 const title = clean(reference?.['article-title']) || clean(reference?.unstructured) || (doi ? 'DOI ' + doi : '');
 if (!title && !doi) return null;
 return {
  id: 'crossref-' + (clean(reference?.key) || index),
  title, authors: clean(reference?.author), journal: clean(reference?.['journal-title']),
  year: clean(reference?.year), volume: clean(reference?.volume), issue: clean(reference?.issue),
  pages: clean(reference?.['first-page']), doi, url: doi ? doiUrl(doi) : ''
 };
}

async function findPmid(doi, options) {
 const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.searchParams.set('query', 'DOI:' + doi); url.searchParams.set('format', 'json'); url.searchParams.set('resultType', 'lite'); url.searchParams.set('pageSize', '10');
 const data = await fetchJson(url, options);
 const rows = Array.isArray(data?.resultList?.result) ? data.resultList.result : [];
 const match = rows.find(row => clean(row?.pmid) && clean(row?.source) === 'MED') || rows.find(row => clean(row?.pmid));
 return match ? clean(match.pmid) : '';
}

async function europePmcReferences(pmid, options) {
 const data = await fetchJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/MED/${encodeURIComponent(pmid)}/references?format=json&pageSize=200`, options);
 const rows = Array.isArray(data?.referenceList?.reference) ? data.referenceList.reference : [];
 return {
  source: 'Europe PMC',
  total: Number.isFinite(Number(data?.hitCount)) ? Number(data.hitCount) : rows.length,
  references: rows.map(europePmcReference).filter(Boolean)
 };
}

async function crossrefReferences(doi, options) {
 const data = await fetchJson('https://api.crossref.org/works/' + encodeURIComponent(doi), options);
 const rows = Array.isArray(data?.message?.reference) ? data.message.reference : [];
 return {
  source: 'Crossref',
  total: Number.isFinite(Number(data?.message?.['reference-count'])) ? Number(data.message['reference-count']) : rows.length,
  references: rows.map(crossrefReference).filter(Boolean)
 };
}

async function openAlexMetrics(item, options) {
 const doi = normalizeDoi(item?.doi), pmid = clean(item?.pmid);
 const filter = doi ? 'doi:' + doi : pmid ? 'pmid:' + pmid : '';
 if (!filter) return null;
 const url = new URL('https://api.openalex.org/works');
 url.searchParams.set('filter', filter); url.searchParams.set('per-page', '1');
 let data;
 try { data = await fetchJson(url, options); } catch { return null; }
 const work = Array.isArray(data?.results) ? data.results[0] : null;
 if (!work || typeof work !== 'object') return null;
 const source = work.primary_location?.source || {};
 return {
  citedBy: Number.isFinite(Number(work.cited_by_count)) ? Number(work.cited_by_count) : null,
  source: 'OpenAlex',
  journal: {title: clean(source.display_name), issn: clean(source.issn_l)},
  twoYearMeanCitedness: Number.isFinite(Number(work.summary_stats?.['2yr_mean_citedness'])) ? Number(work.summary_stats['2yr_mean_citedness']) : null
 };
}

async function europePmcMetrics(item, options) {
 const doi = normalizeDoi(item?.doi), pmid = clean(item?.pmid);
 const query = doi ? 'DOI:' + doi : pmid ? 'EXT_ID:' + pmid + ' AND SRC:MED' : '';
 if (!query) return null;
 const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.searchParams.set('query', query); url.searchParams.set('format', 'json'); url.searchParams.set('resultType', 'core'); url.searchParams.set('pageSize', '1');
 let data;
 try { data = await fetchJson(url, options); } catch { return null; }
 const record = Array.isArray(data?.resultList?.result) ? data.resultList.result[0] : null;
 if (!record || typeof record !== 'object') return null;
 return {
  citedBy: Number.isFinite(Number(record.citedByCount)) ? Number(record.citedByCount) : null,
  source: 'Europe PMC',
  journal: {title: clean(record.journalInfo?.journal?.title) || clean(item?.journal), issn: clean(record.journalInfo?.journal?.issn)}
 };
}

async function itemMetrics(item, options) {
 return await openAlexMetrics(item, options) || await europePmcMetrics(item, options) || {citedBy: null, source: '', journal: {title: clean(item?.journal), issn: ''}};
}

export async function lookupItemMetrics(item, options = {}) {
 const metrics = await itemMetrics(item, options).catch(() => null) || {citedBy: null, source: '', journal: {title: clean(item?.journal), issn: ''}};
 if ((normalizeDoi(item?.doi) || clean(item?.pmid)) && (item?.issns?.length || metrics.journal?.issn || metrics.journal?.title || item?.journal)) {
  const rank = await findJournalRank([...(item?.issns || []), metrics.journal?.issn], metrics.journal?.title || item?.journal || '', options).catch(() => null);
  if (rank) metrics.journalRank = rank;
 }
 return metrics;
}

const CITATION_CHUNK = 25;
async function europePmcCounts(query, options) {
 const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.searchParams.set('query', query); url.searchParams.set('format', 'json'); url.searchParams.set('resultType', 'lite'); url.searchParams.set('pageSize', '100');
 try { const data = await fetchJson(url, options); return Array.isArray(data?.resultList?.result) ? data.resultList.result : []; } catch { return []; }
}
const chunks = (list, size) => Array.from({length: Math.ceil(list.length / size)}, (_, i) => list.slice(i * size, i * size + size));
export async function addCitationCounts(references, options = {}) {
 const pmids = [...new Set(references.map(r => r.pmid).filter(id => /^[1-9]\d{0,11}$/.test(id)))];
 const dois = [...new Set(references.filter(r => !r.pmid && r.doi).map(r => r.doi.toLowerCase()).filter(doi => !/["\\]/.test(doi)))];
 const queries = [...chunks(pmids, CITATION_CHUNK).map(ids => '(' + ids.map(id => 'EXT_ID:' + id).join(' OR ') + ') AND SRC:MED'),
  ...chunks(dois, CITATION_CHUNK).map(list => list.map(doi => 'DOI:"' + doi + '"').join(' OR '))];
 const byPmid = new Map(), byDoi = new Map();
 for (const rows of await Promise.all(queries.map(query => europePmcCounts(query, options)))) {
  for (const row of rows) {
   const count = Number(row?.citedByCount);
   if (!Number.isFinite(count)) continue;
   if (clean(row.pmid)) byPmid.set(clean(row.pmid), Math.max(count, byPmid.get(clean(row.pmid)) ?? 0));
   const doi = normalizeDoi(row.doi).toLowerCase();
   if (doi) byDoi.set(doi, Math.max(count, byDoi.get(doi) ?? 0));
  }
 }
 return references.map(r => ({...r, citedBy: byPmid.get(r.pmid) ?? byDoi.get(r.doi.toLowerCase()) ?? null}));
}
export const byCitations = references => references.map((r, i) => [r, i]).sort(([a, i], [b, j]) => (b.citedBy ?? -1) - (a.citedBy ?? -1) || i - j).map(([r]) => r);

export async function lookupReferences(item, {fetchImpl = fetch, timeoutMs = 10000} = {}) {
 const options = {fetchImpl, timeoutMs};
 const doi = normalizeDoi(item?.doi);
 let pmid = clean(item?.pmid);
 let result = null;
 if (pmid) {
  try { result = await europePmcReferences(pmid, options); } catch { result = null; }
 }
 if (!result && doi) {
  if (!pmid) { try { pmid = await findPmid(doi, options); } catch { pmid = ''; } }
  if (pmid) { try { result = await europePmcReferences(pmid, options); } catch { result = null; } }
 }
 if ((!result || !result.references.length) && doi) {
  try { result = await crossrefReferences(doi, options); } catch (error) { if (!result) throw error; }
 }
 const metrics = await lookupItemMetrics(item, options);
 if (!result || !result.references.length) {
  return {source: result?.source || '', references: [], total: result?.total || 0, truncated: false, reason: doi || pmid ? '未找到参考文献' : '缺少 DOI 或 PMID', metrics};
 }
 const references = byCitations(await addCitationCounts(result.references.slice(0, MAX_REFERENCES), options));
 return {
  source: result.source,
  references,
  total: Math.max(result.total, result.references.length),
  truncated: result.references.length > MAX_REFERENCES || result.total > references.length,
  reason: '',
  metrics
 };
}

export async function lookupReferenceDetail(reference, {fetchImpl = fetch, timeoutMs = 10000} = {}) {
 const options = {fetchImpl, timeoutMs};
 const pmid = /^[1-9]\d{0,11}$/.test(clean(reference?.pmid)) ? clean(reference.pmid) : '';
 const doi = normalizeDoi(reference?.doi);
 if (pmid) {
  const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
  url.searchParams.set('query', 'EXT_ID:' + pmid + ' AND SRC:MED'); url.searchParams.set('format', 'json'); url.searchParams.set('resultType', 'core'); url.searchParams.set('pageSize', '1');
  try {
   const data = await fetchJson(url, options);
   const record = Array.isArray(data?.resultList?.result) ? data.resultList.result[0] : null;
   if (record && typeof record === 'object') return {
    title: clean(record.title) || clean(reference?.title), authors: clean(record.authorString) || clean(reference?.authors),
    journal: clean(record.journalInfo?.journal?.title) || clean(record.journalTitle) || clean(reference?.journal),
    year: clean(record.pubYear) || clean(reference?.year), doi: normalizeDoi(record.doi) || doi,
    abstract: cleanHtml(record.abstractText), citedBy: Number.isFinite(Number(record.citedByCount)) ? Number(record.citedByCount) : null,
    url: 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/', source: 'Europe PMC'
   };
  } catch {}
 }
 if (doi) {
  try {
   const data = await fetchJson('https://api.crossref.org/works/' + encodeURIComponent(doi), options);
   const record = data?.message || {};
   return {
    title: clean(Array.isArray(record.title) ? record.title[0] : record.title) || clean(reference?.title),
    authors: clean(Array.isArray(record.author) ? record.author.map(author => [author?.given, author?.family].filter(Boolean).join(' ')).join('; ') : '') || clean(reference?.authors),
    journal: clean(Array.isArray(record['container-title']) ? record['container-title'][0] : record['container-title']) || clean(reference?.journal),
    year: clean(record.issued?.['date-parts']?.[0]?.[0]) || clean(reference?.year), doi,
    abstract: cleanHtml(record.abstract), citedBy: Number.isFinite(Number(record['is-referenced-by-count'])) ? Number(record['is-referenced-by-count']) : null,
    url: doiUrl(doi), source: 'Crossref'
   };
  } catch {}
 }
 return {
  title: clean(reference?.title), authors: clean(reference?.authors), journal: clean(reference?.journal), year: clean(reference?.year),
  doi, abstract: '', citedBy: null, url: clean(reference?.url), source: ''
 };
}
