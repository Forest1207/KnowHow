import {publicationKinds,constrainQueries} from './publication-request.mjs';
import {openAlexId, normalizeResearchDOI, researchTitleKey as titleKey, compatibleResearchIdentity, sharedResearchIdentity, matchesResearchPublication, assignResearchIds} from './research-identity.mjs';
export {openAlexId, normalizeResearchDOI, compatibleResearchIdentity, sharedResearchIdentity, matchesResearchPublication, researchIdentity} from './research-identity.mjs';
import {reconcileEvidence} from './literature-evidence.mjs';
export const RESEARCH_SOURCES = ['pubmed', 'europepmc', 'arxiv', 'crossref', 'openalex'];
export const DEFAULT_SOURCES = ['pubmed', 'europepmc', 'crossref'];
const SOURCE_NAMES = {pubmed: 'PubMed', europepmc: 'EuropePMC', arxiv: 'arXiv', crossref: 'Crossref', openalex: 'OpenAlex'};
const MAX_BYTES = 2 * 1024 * 1024;
let openAlexRetryAt = 0;
const invalid = message => { throw Object.assign(new Error(message), {status: 400}); };
const formattingTag = /<\/?(?:jats:)?(?:abstract|sec|title|label|p|div|span|br|i|b|u|em|strong|italic|bold|sup|sub|xref|ext-link|list|list-item)\b(?:\s+[a-z_:][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))*\s*\/?>/gi;
const text = (v, max = 12000) => String(v ?? '').replace(formattingTag, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const unique = a => [...new Set(a)];
const STOPWORDS = new Set('a an and are as at be by can do does for from how in into is it of on or than that the their there these this to using via was what when which who why with within without study studies research effect effects role use based paper papers review recent latest new approach approaches method methods analysis'.split(' '));
const literal = term => '"' + term.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim() + '"';
export function planResearch(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('检索计划必须是对象');
  const question = text(input.question, 2000);
  let blocks = input.blocks;
  if (!blocks?.length) {
    const keywords = Array.isArray(input.keywords) ? input.keywords : typeof input.keywords === 'string' ? input.keywords.split(/[,;\n]/) : [];
    if (keywords.length) blocks = [keywords];
    else if (question && /^[\x20-\x7E]+$/.test(question)) {
      const words = unique(question.toLowerCase().split(/[^a-z0-9+#.-]+/).map(w => w.replace(/^[.-]+|[.-]+$/g, '')).filter(w => w.length > 1 && !STOPWORDS.has(w)));
      blocks = words.length ? words.slice(0, 8).map(w => [w]) : [[question]];
    }
    else invalid('请填写英文检索词或概念块');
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
  const sources = input.sources ?? DEFAULT_SOURCES;
  if (!Array.isArray(sources) || !sources.length || sources.some(s => !RESEARCH_SOURCES.includes(s)) || unique(sources).length !== sources.length) invalid('检索来源无效');
  const yearFrom = input.yearFrom ?? null, yearTo = input.yearTo ?? null;
  for (const y of [yearFrom, yearTo]) if (y !== null && (!Number.isInteger(y) || y < 1600 || y > 2100)) invalid('年份无效');
  if (yearFrom !== null && yearTo !== null && yearFrom > yearTo) invalid('起始年份不能晚于结束年份');
  let expressions = null;
  if (input.expressions != null) {
    if (typeof input.expressions !== 'object' || Array.isArray(input.expressions)) invalid('检索式无效');
    expressions = {};
    for (const [source, value] of Object.entries(input.expressions)) {
      if (!RESEARCH_SOURCES.includes(source) || typeof value !== 'string' || value.length > 4000 || /[\x00-\x1f]/.test(value)) invalid('检索式无效或过长');
      if (value.trim()) expressions[source] = value.trim();
    }
    if (!Object.keys(expressions).length) expressions = null;
  }
  const boolean = field => blocks.map(b => '(' + b.map(t => field(literal(t))).join(' OR ') + ')').join(' AND ');
  const ranged = yearFrom || yearTo, from = yearFrom || 1600, to = yearTo || 2100;
  const base = {
    pubmed: expressions?.pubmed || boolean(t => t + '[Title/Abstract]'),
    europepmc: expressions?.europepmc || boolean(t => `TITLE_ABS:${t}`),
    arxiv: expressions?.arxiv || boolean(t => `ti:${t} OR abs:${t}`),
    crossref: expressions?.crossref || blocks.map(block => block[0]).join(' '),
    // OpenAlex filter values use "," and "|" as separators, so terms drop them.
    openalex: expressions?.openalex || blocks.map(b => '(' + b.map(t => literal(t.replace(/[,|]/g, ' '))).join(' OR ') + ')').join(' AND ')};
  const wrap = q => expressions ? '(' + q + ')' : q;
  const queries = {
    pubmed: ranged ? `${wrap(base.pubmed)} AND (${from}:${to}[Date - Publication])` : base.pubmed,
    europepmc: ranged ? `${wrap(base.europepmc)} AND FIRST_PDATE:[${from}-01-01 TO ${to}-12-31]` : base.europepmc,
    arxiv: ranged ? `${wrap(base.arxiv)} AND submittedDate:[${from}01010000 TO ${to}12312359]` : base.arxiv,
    crossref: base.crossref, openalex: base.openalex};
  const publicationTypes=publicationKinds.filter(kind=>Array.isArray(input.publicationTypes)&&input.publicationTypes.includes(kind));
  constrainQueries(queries,publicationTypes);
  const field = ['biomedicine', 'computer_science', 'interdisciplinary'].includes(input.field) ? input.field : null;
  return {version: 1, ...(publicationTypes.length?{publicationTypes}:{}), ...(input.sortBy==='date'?{sortBy:'date'}:{}), question, blocks, keywords: unique(blocks.flat()), yearFrom, yearTo, sources: [...sources], perSource, limit, queries,
    ...(expressions ? {expressions} : {}), ...(field ? {field} : {}), ...(expressions && input.intent ? {intent: text(input.intent, 300)} : {}),
    method: expressions ? 'ai_assisted' : 'deterministic_keywords'};
}
const url = (base, params) => { const u = new URL(base); u.search = new URLSearchParams(params).toString(); return u; };
const failure = (code, httpStatus) => Object.assign(new Error(code), {code, ...(Number.isInteger(httpStatus) ? {httpStatus} : {})});
async function bodyRequest(u, transport, timeoutMs) {
  let timer;
  const controller = new AbortController();
  const work = async () => {
    let value = await transport(u, {signal: controller.signal, redirect: 'error'});
    if (typeof value !== 'string') {
      if (!value?.ok) {
        const retry = value?.headers?.get('retry-after');
        const retryAfterMs = retry && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry || '') - Date.now();
        void value?.body?.cancel().catch(() => {});
        throw Object.assign(failure(value?.status === 429 ? 'rate_limited' : 'http_error', value?.status), {retryAfterMs: Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : null});
      }
      if (Number(value.headers?.get('content-length')) > MAX_BYTES) {
        void value.body?.cancel().catch(() => {});
        throw failure('response_too_large');
      }
      const reader = value.body?.getReader();
      if (!reader) throw failure('invalid_response');
      const decoder = new TextDecoder(); let size = 0; value = '';
      try { for (;;) { const {done, value: chunk} = await reader.read(); if (done) break; size += chunk.byteLength; if (size > MAX_BYTES) throw failure('response_too_large'); value += decoder.decode(chunk, {stream: true}); } value += decoder.decode(); }
      finally { await reader.cancel().catch(() => {}); }
    }
    if (new TextEncoder().encode(value).length > MAX_BYTES) throw failure('response_too_large');
    return value;
  };
  try { return await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(failure('request_timeout')); }, timeoutMs); })]); }
  finally { clearTimeout(timer); }
}
async function jsonRequest(u, transport, timeoutMs) {
  const value = await bodyRequest(u, transport, timeoutMs);
  try { return object(JSON.parse(value)); } catch { throw failure('invalid_response'); }
}
const entity = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—'};
function decodeEntities(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|ndash|mdash);/gi, (original, encoded) => {
    if (encoded[0] !== '#') return entity[encoded.toLowerCase()];
    const point = encoded[1].toLowerCase() === 'x' ? parseInt(encoded.slice(2), 16) : Number(encoded.slice(1));
    return Number.isInteger(point) && (point === 9 || point === 10 || point === 13 || point >= 32) && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : original;
  });
}
const xmlDecode = value => decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
const tagText = (xml, tag) => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? xmlDecode(m[1]) : ''; };
const xmlBlocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1]);
const xmlPlain = v => xmlDecode(String(v || '').replace(/<[^>]+>/g, ' '));
export function parsePubMedArticles(xml) {
  if (typeof xml !== 'string' || /<!DOCTYPE[^>]*\[|<!ENTITY/i.test(xml) || !/<PubmedArticleSet(?:\s[^>]*)?>/.test(xml) || /<(?:ERROR|Error)\b/.test(xml)) throw failure('invalid_response');
  return xmlBlocks(xml, 'PubmedArticle').map(article => {
    const citation = xmlBlocks(article, 'MedlineCitation')[0] || '', data = (xmlBlocks(article, 'PubmedData')[0] || '').replace(/<ReferenceList(?:\s[^>]*)?>[\s\S]*?<\/ReferenceList>/g, '');
    const art = xmlBlocks(citation, 'Article')[0] || '', journal = xmlBlocks(art, 'Journal')[0] || '', issue = xmlBlocks(journal, 'PubDate')[0] || '';
    const pmid = xmlPlain(xmlBlocks(citation, 'PMID')[0]).trim();
    const abstract = [...(xmlBlocks(art, 'Abstract')[0] || '').matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m => { const label = /\bLabel="([^"]*)"/.exec(m[1]); return (label ? xmlDecode(label[1]) + ': ' : '') + xmlPlain(m[2]); }).join('\n');
    const authors = xmlBlocks(xmlBlocks(art, 'AuthorList')[0] || '', 'Author').map(a => xmlPlain(xmlBlocks(a, 'CollectiveName')[0]) || [xmlBlocks(a, 'ForeName')[0], xmlBlocks(a, 'LastName')[0]].map(xmlPlain).filter(Boolean).join(' '));
    const year = xmlPlain(xmlBlocks(issue, 'Year')[0]) || /\b(1[6-9]\d{2}|20\d{2})\b/.exec(xmlPlain(xmlBlocks(issue, 'MedlineDate')[0]))?.[1] || '';
    const months = {jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'};
    const rawMonth = xmlPlain(xmlBlocks(issue, 'Month')[0]).trim(), month = months[rawMonth.slice(0, 3).toLowerCase()] || (/^\d{1,2}$/.test(rawMonth) ? rawMonth.padStart(2, '0') : '');
    const pmcid = /<ArticleId\s+[^>]*IdType=["']pmc["'][^>]*>([\s\S]*?)<\/ArticleId>/.exec(data)?.[1] || '';
    const doi = /<ArticleId\s+[^>]*IdType=["']doi["'][^>]*>([\s\S]*?)<\/ArticleId>/.exec(data)?.[1] || /<ELocationID\s+EIdType="doi"[^>]*>([\s\S]*?)<\/ELocationID>/.exec(art)?.[1] || '';
    return {id: pmid, pmid, pmcid: xmlPlain(pmcid).trim().toUpperCase(), title: xmlPlain(xmlBlocks(art, 'ArticleTitle')[0]), abstract, authors: authors.filter(Boolean), date: [year, month].filter(Boolean).join('-'),
      journal: xmlPlain(xmlBlocks(journal, 'Title')[0]), doi: xmlPlain(doi).trim(), publicationTypes: xmlBlocks(xmlBlocks(art, 'PublicationTypeList')[0] || '', 'PublicationType').map(xmlPlain)};
  }).filter(r => /^\d{1,12}$/.test(r.pmid));
}
export function parseArxivFeed(xml) {
  if (typeof xml !== 'string' || !/<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw failure('invalid_response');
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => m[1]);
  return {total: count(tagText(xml, 'opensearch:totalResults')), entries: entries.map(e => {
    const id = /^https?:\/\/arxiv\.org\/abs\/([\w./-]+)$/.exec(tagText(e, 'id').trim())?.[1];
    if (!id) throw failure('invalid_response');
    return {id, title: tagText(e, 'title'), abstract: tagText(e, 'summary'), date: tagText(e, 'published').slice(0, 10),
      authors: [...e.matchAll(/<author>([\s\S]*?)<\/author>/g)].map(a => tagText(a[1], 'name')).filter(Boolean),
      doi: tagText(e, 'arxiv:doi'), journal: tagText(e, 'arxiv:journal_ref') || 'arXiv', category: /<arxiv:primary_category[^>]*term="([^"]+)"/.exec(e)?.[1] || ''};
  })};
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
export function record(source, raw) {
  stringFields(raw, ['title', 'doi', 'pmid', 'date', 'journal', 'abstract', 'id', 'origin']);
  strings(raw.authors); strings(raw.publicationTypes);
  // XML fields were decoded by their parser; decode JSON metadata exactly once.
  if (!['pubmed', 'arxiv'].includes(source)) raw = {...raw,
    title: decodeEntities(raw.title || ''), abstract: decodeEntities(raw.abstract || ''),
    journal: decodeEntities(raw.journal || ''), authors: raw.authors?.map(decodeEntities)};
  const doi = normalizeResearchDOI(raw.doi), pmid = /^\d{1,12}$/.test(String(raw.pmid || '')) ? String(raw.pmid) : null;
  const pmcid = /^PMC\d+$/i.test(raw.pmcid || '') ? raw.pmcid.toUpperCase() : null;
  const publicationTypes = types(raw.publicationTypes), abstract = text(raw.abstract) || null, cited = count(raw.citedBy);
  return {source: SOURCE_NAMES[source], title: text(raw.title, 1000), authors: (Array.isArray(raw.authors) ? raw.authors : []).map(a => text(a, 150)).slice(0, 19),
    date: text(raw.date, 40) || null, year: yearOf(raw.date), journal: text(raw.journal, 500) || null, doi, pmid, abstract,
    ...(openAlexId(raw.openalex || (source === 'openalex' ? raw.id : null)) ? {openalex: openAlexId(raw.openalex || raw.id)} : {}),
    ...(pmcid ? {pmcid} : {}),
    ...(/^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?$/i.test(raw.arxiv || (source === 'arxiv' ? raw.id : '')) ? {arxiv: raw.arxiv || raw.id} : {}),
    url: doi ? 'https://doi.org/' + doi : source === 'arxiv' && raw.id ? 'https://arxiv.org/abs/' + raw.id : pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : source === 'europepmc' ? `https://europepmc.org/article/${encodeURIComponent(raw.origin || 'MED')}/${encodeURIComponent(raw.id || '')}` : source === 'openalex' && /^W\d+$/.test(raw.id || '') ? 'https://openalex.org/' + raw.id : null,
    publicationTypes, ...(cited !== null ? {citedBy: cited} : {}), sourceRanks: [], sourceRecords: [{source: SOURCE_NAMES[source], doi, pmid, ...(pmcid ? {pmcid} : {}), id: text(raw.id, 200) || doi || pmid, status: 'matched', publicationTypes,
      abstractStatus: abstract ? 'available' : 'missing', abstract, evidenceFamily: source === 'europepmc' && raw.origin === 'MED' ? 'PubMed' : SOURCE_NAMES[source]}]};
}
function europePMCRecord(r) {
  object(r); if (r.authorList != null) object(r.authorList); objects(r.authorList?.author).forEach(a => stringFields(a, ['fullName', 'firstName', 'lastName']));
  return record('europepmc', {id: r.id, origin: r.source, pmid: r.pmid || (r.source === 'MED' ? r.id : null), pmcid: r.pmcid, doi: r.doi, title: r.title,
    authors: r.authorList?.author?.map(a => a.fullName || [a.firstName, a.lastName].filter(Boolean).join(' ')), date: r.firstPublicationDate || r.pubYear,
    journal: r.journalInfo?.journal?.title, abstract: r.abstractText, publicationTypes: r.pubTypeList?.pubType, citedBy: r.citedByCount});
}
// OpenAlex ships abstracts as {word: [positions]}; rebuild the word order.
function invertedAbstract(index) {
  if (index == null) return null;
  object(index);
  const words = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) throw failure('invalid_response');
    for (const i of positions) if (Number.isInteger(i) && i >= 0 && i < 20000) words[i] = word;
  }
  return words.filter(Boolean).join(' ');
}
// Paratext, errata and datasets are not papers; editorials and letters stay and are classified as excluded.
const OPENALEX_SKIP = new Set(['paratext', 'erratum', 'retraction', 'peer-review', 'grant', 'dataset', 'libguides', 'supplementary-materials', 'standard']);
function openAlexRecord(r) {
  stringFields(r, ['id', 'doi', 'title', 'display_name', 'publication_date', 'type']);
  if (r.ids != null) stringFields(r.ids, ['pmid']);
  objects(r.authorships).forEach(a => { if (a.author != null) stringFields(a.author, ['display_name']); });
  const source = r.primary_location?.source;
  if (source != null) stringFields(source, ['display_name']);
  return record('openalex', {id: /W\d+$/.exec(r.id || '')?.[0] || null, doi: r.doi, pmid: /(\d{1,12})\/?$/.exec(r.ids?.pmid || '')?.[1] || null, pmcid: /(PMC\d+)\/?$/.exec(r.ids?.pmcid || '')?.[1] || null,
    title: r.title || r.display_name, authors: (r.authorships || []).map(a => a.author?.display_name).filter(Boolean), date: r.publication_date || (r.publication_year ? String(r.publication_year) : null),
    journal: source?.display_name, abstract: invertedAbstract(r.abstract_inverted_index), publicationTypes: r.type ? [r.type] : [], citedBy: r.cited_by_count});
}
async function searchSource(source, plan, request, {openAlexKey} = {}) {
  const n = plan.perSource, query = plan.queries[source];
  if (source === 'pubmed') {
    const data = await request(url('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi', {db: 'pubmed', term: query, retmode: 'json', retmax: String(n), sort: plan.sortBy==='date'?'pub date':'relevance'}));
    const result = data.esearchresult;
    if (data.error || result?.ERROR || !Array.isArray(result?.idlist) || result.idlist.length > n || result.idlist.some(x => !/^\d{1,12}$/.test(String(x)))) throw failure('invalid_response');
    const ids = unique(result.idlist.map(String)); let records = [];
    if (ids.length) {
      const parsed = parsePubMedArticles(await request(url('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi', {db: 'pubmed', id: ids.join(','), retmode: 'xml', tool: 'KnowledgeAtlas'}), 'text'));
      records = ids.map(id => parsed.find(r => r.pmid === id)).filter(Boolean).map(r => record(source, r));
    }
    const total = count(result.count);
    if ((total !== null && total < ids.length) || (total > 0 && !ids.length)) throw failure('invalid_response');
    if (ids.length && !records.length) throw failure('invalid_response');
    return {records, total, cursor: null, ...(records.length < ids.length ? {partial: true, note: 'incomplete_record_fetch'} : {})};
  }
  if (source === 'europepmc') {
    const data = await request(url('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {query:plan.sortBy==='date'?query+' sort_date:y':query, format: 'json', resultType: 'core', pageSize: String(n), cursorMark: '*'}));
    if (data.error || !Array.isArray(data.resultList?.result)) throw failure('invalid_response');
    const total = count(data.hitCount), records = data.resultList.result.slice(0, n).map(europePMCRecord);
    if ((total !== null && total < records.length) || (total > 0 && !records.length)) throw failure('invalid_response');
    return {records, total, cursor: text(data.nextCursorMark, 2000) || null};
  }
  if (source === 'arxiv') {
    const feed = parseArxivFeed(await request(url('https://export.arxiv.org/api/query', {search_query: query, start: '0', max_results: String(n), sortBy: plan.sortBy==='date'?'submittedDate':'relevance'}), 'text'));
    return {records: feed.entries.slice(0, n).map(r => record(source, {...r, publicationTypes: ['preprint']})), total: feed.total, cursor: null};
  }
  if (source === 'openalex') {
    if (!openAlexKey) throw failure('not_configured');
    const filter = ['title_and_abstract.search:' + query]; if(plan.publicationTypes?.length && plan.publicationTypes.every(k=>k==='review'||k==='preprint'))filter.push('type:'+plan.publicationTypes.join('|'));
    if (plan.yearFrom || plan.yearTo) filter.push(`publication_year:${plan.yearFrom || 1600}-${plan.yearTo || 2100}`);
    const data = await request(url('https://api.openalex.org/works', {filter: filter.join(','), sort: plan.sortBy==='date'?'publication_date:desc':'relevance_score:desc', per_page: String(n), api_key: openAlexKey,
      select: 'id,doi,title,display_name,publication_year,publication_date,ids,type,cited_by_count,primary_location,authorships,abstract_inverted_index'}));
    if (!Array.isArray(data.results)) throw failure('invalid_response');
    return {records: data.results.slice(0, n).map(object).filter(r => !OPENALEX_SKIP.has(r.type)).map(openAlexRecord), total: count(data.meta?.count), cursor: null};
  }
  const params = {query,...(plan.sortBy==='date'?{sort:'published',order:'desc'}:{}), rows: String(n)};
  const filters = []; if (plan.yearFrom) filters.push(`from-pub-date:${plan.yearFrom}-01-01`); if (plan.yearTo) filters.push(`until-pub-date:${plan.yearTo}-12-31`); if (filters.length) params.filter = filters.join(',');
  const data = await request(url('https://api.crossref.org/works', params));
  if (!Array.isArray(data.message?.items)) throw failure('invalid_response');
  // Peer-review reports, decision letters, figure components and grants are not papers.
  return {records: data.message.items.slice(0, n).filter(r => !['peer-review', 'component', 'grant'].includes(r?.type)).map(r => { stringFields(r, ['DOI', 'abstract', 'type']); strings(r.title); strings(r['container-title']); objects(r.author).forEach(a => stringFields(a, ['name', 'given', 'family'])); return record(source, {doi: r.DOI, title: r.title?.[0], authors: r.author?.map(a => a.name || [a.given, a.family].filter(Boolean).join(' ')),
    date: crossrefDate(r.published ?? r['published-print']), journal: r['container-title']?.[0], abstract: r.abstract, publicationTypes: r.type ? [r.type] : [], citedBy: r['is-referenced-by-count']}); }), total: count(data.message['total-results']), cursor: text(data.message['next-cursor'], 2000) || null};
}
function corroborateOpenAlexIdentity(r) {
  if (r.source !== 'OpenAlex' || !r.doi) return r;
  // OpenAlex can group a journal DOI with a preprint's biomedical identifiers.
  // Only a same-DOI PubMed/Europe PMC record can assert that association.
  const verified = r.sourceRecords.filter(s => s.status === 'matched' && ['PubMed', 'EuropePMC'].includes(s.source)
    && normalizeResearchDOI(s.doi) === r.doi);
  const coherent = ['pmid', 'pmcid'].every(key => unique(verified.map(s => s[key]).filter(Boolean)).length <= 1);
  for (const key of ['pmid', 'pmcid']) {
    const values = unique(verified.map(s => s[key]).filter(Boolean));
    r[key] = coherent && values.length === 1 ? values[0] : null;
  }
  return r;
}
const escape = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termPattern = term => {
  const t = term.toLowerCase().replace(/^"|"$/g, '').trim(), prefix = t.endsWith('*');
  const body = (prefix ? t.slice(0, -1) : t).split(/[\s-]+/).filter(Boolean).map(escape).join('[\\s-]+');
  return body ? new RegExp(`(?<![\\p{L}\\p{N}])${body}${prefix ? '' : '(?:s|es)?(?![\\p{L}\\p{N}])'}`, 'iu') : null;
};
const termMatcher = term => {
  const phrase = termPattern(term), words = phraseWords(term), tokens = words.length >= 2 ? words.map(termPattern).filter(Boolean) : [];
  return phrase && {test: value => phrase.test(value) || (tokens.length >= 2 && tokens.every(token => token.test(value)))};
};
const conceptBlocks = keywords => (keywords || []).map(b => (Array.isArray(b) ? b : [b]).map(termMatcher).filter(Boolean)).filter(b => b.length);
// Concept coverage counts each concept once, so stacking synonyms of one concept cannot outrank
// a paper matching every concept. The first (core) concept weighs 1.5.
export function conceptCoverage(r, blocks) {
  if (!blocks.length) return {coverage: 0, matched: []};
  let got = 0, total = 0; const matched = [];
  blocks.forEach((block, i) => {
    const w = i ? 1 : 1.5; total += w;
    const hit = block.some(p => p.test(r.title)) ? 1 : block.some(p => p.test(r.abstract || '')) ? 0.7 : 0;
    if (hit) matched.push(i);
    got += w * hit;
  });
  return {coverage: got / total, matched};
}
export function deduplicateResearch(records, keywords = [], {sourceCount} = {}) {
  const out = [];
  const prepared = records.filter(r => r.title).map(raw => corroborateOpenAlexIdentity({...raw,
    sourceRecords: [...raw.sourceRecords], publicationTypes: [...raw.publicationTypes]}));
  // Decide ambiguous bridges before merging: otherwise arrival order can attach
  // title-only or unversioned metadata to the first of two conflicting papers.
  const matching = prepared.map(() => []);
  for (let i = 0; i < prepared.length; i++) for (let j = i + 1; j < prepared.length; j++)
    matching[i][j] = matching[j][i] = matchesResearchPublication(prepared[i], prepared[j]);
  const ambiguous = new Set(prepared.filter((r, index) => {
    const matches = prepared.map((_, i) => i).filter(i => matching[index][i]);
    return matches.some((a, i) => matches.slice(i + 1).some(b => !matching[a][b]));
  }));
  for (const r of prepared) {
    if (ambiguous.has(r)) r.dedupAmbiguous = true;
    const eligible = ambiguous.has(r) ? [] : out.filter(x => !ambiguous.has(x));
    const strong = eligible.filter(x => compatibleResearchIdentity(x, r) && sharedResearchIdentity(x, r));
    let same = strong.length ? strong : eligible.filter(x => matchesResearchPublication(x, r));
    if (same.some((a, i) => same.slice(i + 1).some(b => !matchesResearchPublication(a, b)))) { same = []; r.dedupAmbiguous = true; }
    for (const old of same) {
      out.splice(out.indexOf(old), 1);
      if (!/v\d+$/i.test(r.arxiv || '') && /v\d+$/i.test(old.arxiv || '')) r.arxiv = old.arxiv;
      for (const k of ['doi', 'pmid', 'pmcid', 'arxiv', 'openalex', 'abstract', 'journal', 'date', 'year', 'url']) r[k] ||= old[k];
      if (!r.authors.length) r.authors = old.authors;
      if (old.citedBy != null) r.citedBy = Math.max(r.citedBy ?? 0, old.citedBy);
      r.sourceRanks = [...(r.sourceRanks || []), ...(old.sourceRanks || [])];
      r.sourceRecords.push(...old.sourceRecords); r.publicationTypes = unique([...r.publicationTypes, ...old.publicationTypes]);
    }
    out.push(r);
  }
  const blocks = conceptBlocks(keywords), sources = sourceCount || unique(records.map(r => r.source)).length || 1;
  return assignResearchIds(out.map(r => {
    // Repeated strict/relaxed hits from one engine are not independent votes.
    const rankBySource = new Map();
    for (const item of r.sourceRecords) if (Number.isInteger(item.searchRank) && item.searchRank > 0)
      rankBySource.set(item.source, Math.min(rankBySource.get(item.source) ?? Infinity, item.searchRank));
    const provenance = new Map();
    for (const item of r.sourceRecords) {
      const key = JSON.stringify([item.source, item.id, item.doi, item.pmid, item.pmcid]);
      const old = provenance.get(key);
      if (!old) provenance.set(key, {...item});
      else if (Number.isInteger(item.searchRank) && item.searchRank > 0) old.searchRank = Math.min(old.searchRank > 0 ? old.searchRank : Infinity, item.searchRank);
    }
    r.sourceRecords = [...provenance.values()].slice(0, 10);
    const evidenceLevel = reconcileEvidence(r.sourceRecords), type = evidenceLevel === 'verified_review' ? 'review' : evidenceLevel === 'research_evidence' ? 'article' : 'unknown';
    const {coverage, matched} = conceptCoverage(r, blocks);
    const ranks = rankBySource.size ? [...rankBySource.values()] : (r.sourceRanks || []).filter(n => Number.isInteger(n) && n > 0);
    r.sourceRanks = ranks;
    const rrf = ranks.length ? Math.min(1, ranks.reduce((sum, n) => sum + 1 / (60 + n), 0) / (sources / 61)) : 0;
    const cited = r.citedBy == null ? 0 : Math.min(1, Math.log1p(r.citedBy) / Math.log1p(1000));
    const score = Math.round((0.6 * coverage + 0.25 * rrf + 0.1 * cited + (r.abstract ? 0.05 : 0)) * 10000) / 10000;
    const matchedTerms = keywords.map(b => (Array.isArray(b) ? b : [b])).filter((b, i) => matched.includes(i)).map(b => b[0]);
    return {...r, id: 'research:' + (r.doi || (r.pmid ? 'pmid:' + r.pmid : titleKey(r) || r.title.toLowerCase())), type, evidenceLevel,
      abstractStatus: r.abstract ? 'available' : 'missing', rank: {score, coverage: Math.round(coverage * 100) / 100, concepts: blocks.length, matchedConcepts: matched.length, matchedTerms,
        components: {coverage: Math.round(coverage * 1000) / 1000, rrf: Math.round(rrf * 1000) / 1000, citations: Math.round(cited * 1000) / 1000}, basis: 'concept_coverage_rank_fusion_citations_not_scientific_confidence'}};
  })).sort((a, b) => b.rank.score - a.rank.score || a.id.localeCompare(b.id));
}
const SOURCE_ERRORS = ['not_configured', 'rate_limited', 'http_error', 'response_too_large', 'invalid_response', 'request_timeout', 'queue_timeout', 'storage_error'];
const errorCode = error => SOURCE_ERRORS.includes(error.code || error.evidenceCode) ? error.code || error.evidenceCode : 'network_error';
async function runSources(plan, request, now, options) {
  const outcomes = await Promise.all(plan.sources.map(async source => {
    try {
      const result = await searchSource(source, plan, request(source), options);
      const usable = result.records.filter(record => record.title.trim());
      if (result.records.length && !usable.length) throw failure('invalid_response');
      const partial = result.partial || usable.length !== result.records.length;
      usable.forEach((r, i) => {
        r.sourceRanks = [i + 1];
        r.sourceRecords = r.sourceRecords.map(item => item.source === r.source ? {...item, searchRank: i + 1} : item);
      });
      return {records: usable, source: {engine: 'builtin', source, status: partial ? 'partial' : 'ok', query: plan.queries[source], total: result.total, retrieved: usable.length, truncated: result.total === null ? null : result.total > usable.length,
        cursor: result.cursor, bounded: true, pagesFetched: 1, note: result.note || null, checkedAt: now}};
    } catch (error) {
      return {records: [], source: {engine: 'builtin', source, status: 'failed', query: plan.queries[source], total: null, retrieved: 0, truncated: null, cursor: null, bounded: true, error: errorCode(error),
        ...(Number.isInteger(error.httpStatus) && error.httpStatus >= 100 && error.httpStatus <= 599 ? {httpStatus: error.httpStatus} : {}), checkedAt: now}};
    }
  }));
  return {sources: outcomes.map(outcome => outcome.source), records: outcomes.flatMap(outcome => outcome.records)};
}

// A completed HTTP request is not necessarily a completed search. Keep source
// failures distinct from successful zero-result searches across both engines.
export function researchSearchOutcome(result) {
  const sources = [...(Array.isArray(result?.sources) ? result.sources : []), ...(Array.isArray(result?.agentSources) ? result.agentSources : [])];
  const successful = sources.some(source => ['ok', 'empty', 'complete', 'partial'].includes(source.status));
  const failed = sources.some(source => ['failed', 'error', 'unavailable', 'partial'].includes(source.status))
    || (result?.steps || []).some(step => ['failed', 'partial'].includes(step.status));
  const available = Boolean(result?.candidates?.length);
  if (!successful && !available) return 'failed';
  if (failed) return 'partial';
  return available ? 'complete' : 'empty';
}
const SNOWBALL = {seeds: 2, perList: 25, maxAdded: 10, minSeedCoverage: 0.6, minCoverage: 0.5};
// Citation chaining (PaSa / PaperQA2 style) through Europe PMC: references and citing papers of the
// best-covered seeds, abstracts fetched in one batch, kept only when they still cover the concepts.
async function snowball(plan, ranked, request) {
  const seeds = ranked.slice(0, 3).filter(c => c.pmid && c.rank.coverage >= SNOWBALL.minSeedCoverage).slice(0, SNOWBALL.seeds);
  if (!seeds.length) return {status: 'skipped', reason: 'no_seed', records: []};
  const found = new Map(), known = new Set(ranked.map(c => c.pmid).filter(Boolean)), failures = [];
  for (const seed of seeds) for (const kind of ['references', 'citations']) {
    try {
      const data = await request(url(`https://www.ebi.ac.uk/europepmc/webservices/rest/MED/${seed.pmid}/${kind}`, {format: 'json', pageSize: String(SNOWBALL.perList), page: '1'}));
      const list = kind === 'references' ? data.referenceList?.reference : data.citationList?.citation;
      for (const r of objects(list)) if (r.source === 'MED' && /^\d{1,12}$/.test(String(r.id)) && !known.has(String(r.id)) && !found.has(String(r.id)))
        found.set(String(r.id), {kind: kind === 'references' ? 'reference' : 'citation', seedTitle: text(seed.title, 300), seedPmid: seed.pmid});
    } catch (error) { failures.push(errorCode(error)); }
  }
  const ids = [...found.keys()].slice(0, 40);
  if (!ids.length) return {status: failures.length ? 'failed' : 'ok', seeds: seeds.length, records: [], ...(failures.length ? {error: failures[0]} : {})};
  const ranged = plan.yearFrom || plan.yearTo ? ` AND FIRST_PDATE:[${plan.yearFrom || 1600}-01-01 TO ${plan.yearTo || 2100}-12-31]` : '';
  const data = await request(url('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {query: `(${ids.map(id => 'EXT_ID:' + id).join(' OR ')}) AND SRC:MED${ranged}`, format: 'json', resultType: 'core', pageSize: String(ids.length)}));
  if (!Array.isArray(data.resultList?.result)) throw failure('invalid_response');
  const records = data.resultList.result.map(europePMCRecord).map(r => ({...r, via: found.get(r.pmid)})).filter(r => r.via);
  return {status: failures.length ? 'partial' : 'ok', seeds: seeds.length, records, ...(failures.length ? {error: failures[0]} : {})};
}
// A second pass loosens phrase adjacency, not the user's requested concepts.
const phraseWords = value => /^(?:[A-Za-z0-9]+[ -]+){1,4}[A-Za-z0-9]+$/.test(value)
  ? value.split(/[ -]+/).filter(word => word.length > 1 && !STOPWORDS.has(word.toLowerCase())) : [];
function alternateQuery(source, plan) {
  if (source === 'crossref') {
    const query = plan.blocks.map(block => block[1] || block[0]).join(' ');
    return query === plan.queries.crossref ? null : query;
  }
  // Do not apply unverified parser syntax to OpenAlex or arXiv.
  if (!['pubmed', 'europepmc'].includes(source)) return null;
  const field = term => source === 'pubmed' ? literal(term) + '[Title/Abstract]' : 'TITLE_ABS:' + literal(term);
  let changed = false;
  const query = plan.blocks.map(block => '(' + block.map(term => {
    const words = phraseWords(term);
    if (words.length < 2) return field(term);
    changed = true;
    return '(' + field(term) + ' OR (' + words.map(field).join(' AND ') + '))';
  }).join(' OR ') + ')').join(' AND ');
  if (!changed || query.length > 3200) return null;
  if (!plan.yearFrom && !plan.yearTo) return query;
  const from=plan.yearFrom || 1600, to=plan.yearTo || 2100;
  return query + (source === 'pubmed' ? ` AND (${from}:${to}[Date - Publication])` : ` AND FIRST_PDATE:[${from}-01-01 TO ${to}-12-31]`);
}

export async function runResearchSearch(input, {fetchText = fetch, crossrefFetch = fetch, openAlexFetch = fetch, openAlexKey = '', now = new Date().toISOString(), timeoutMs = 15000, clock = Date.now, budgetMs = 45000} = {}) {
  let plan = planResearch(input);
  // Without a key OpenAlex answers 429, so it is left out unless it is the only requested source.
  if (!openAlexKey && plan.sources.includes('openalex') && plan.sources.length > 1) plan = {...plan, sources: plan.sources.filter(s => s !== 'openalex')};
  const started = clock(), steps = [];
  timeoutMs = Math.max(1, Math.min(15000, Number(timeoutMs) || 15000));
  const remaining = () => budgetMs - (clock() - started);
  const once = (source, u, kind) => {
    const available = remaining();
    if (available <= 0) throw failure('request_timeout');
    return (kind === 'text' ? bodyRequest : jsonRequest)(u, source === 'crossref' ? crossrefFetch : source === 'openalex' ? openAlexFetch : fetchText, Math.max(1, Math.min(timeoutMs, available)));
  };
  // Retry a transient server error once. 503/429 are left to the provider gate, which already waits before the next request.
  const request = source => async (u, kind) => {
    if (source === 'openalex' && openAlexRetryAt > Date.now()) {
      const wait = openAlexRetryAt - Date.now();
      if (wait + 1000 >= remaining()) throw failure('rate_limited', 429);
      await new Promise(resolve => setTimeout(resolve, wait));
    }
    try { return await once(source, u, kind); } catch (error) {
      if (source === 'openalex' && [429, 503].includes(error.httpStatus)) {
        const wait = error.retryAfterMs ?? 1000;
        openAlexRetryAt = Math.max(openAlexRetryAt, Date.now() + wait);
        if (wait + 1000 >= remaining()) throw error;
        await new Promise(resolve => setTimeout(resolve, wait));
        try { return await once(source, u, kind); } catch (retryError) {
          if ([429, 503].includes(retryError.httpStatus)) openAlexRetryAt = Math.max(openAlexRetryAt, Date.now() + (retryError.retryAfterMs ?? 1000));
          throw retryError;
        }
      }
      if (![500, 502, 504].includes(error.httpStatus) || remaining() < 5000) throw error;
      await new Promise(resolve => setTimeout(resolve, 1500));
      return once(source, u, kind);
    }
  };
  const sourceOptions = {openAlexKey}, first = await runSources(plan, request, now, sourceOptions), sources = first.sources, records = [...first.records];
  const rank = list => deduplicateResearch(list, plan.blocks, {sourceCount:plan.sources.length})
    .filter(c => c.sourceRecords.some(r=>r.source!=='Crossref') || c.rank.matchedConcepts===plan.blocks.length);
  let merged = rank(records);
  // An evidence match in the abstract counts as a complete concept match,
  // even though title matches carry more weight for sorting.
  if (!plan.publicationTypes?.length && merged.filter(c => c.rank.matchedConcepts === plan.blocks.length).length < 5 && first.sources.some(s => s.status === 'ok')) {
    const deterministic = planResearch({...plan, expressions: null, yearFrom: null, yearTo: null}).queries;
    const alternatives = Object.fromEntries(first.sources.filter(s => s.status === 'ok' &&
      (!plan.expressions?.[s.source] || plan.expressions[s.source] === deterministic[s.source]))
      .map(s => [s.source, alternateQuery(s.source, plan)]).filter(([, query]) => query));
    if (Object.keys(alternatives).length) {
      if (clock() - started > 15000) steps.push({kind:'phrase_retry', status:'skipped', reason:'time_budget', added:0});
      else {
        const second = await runSources({...plan, sources:Object.keys(alternatives), queries:alternatives}, request, now, sourceOptions);
        const before = merged.length;
        records.push(...second.records); merged = rank(records);
        steps.push({kind:'phrase_retry', status:second.sources.every(s=>s.status==='ok')?'ok':second.sources.some(s=>['ok','partial'].includes(s.status))?'partial':'failed',
          added:merged.length-before, queries:alternatives, ...(second.sources.find(s=>s.error)?{error:second.sources.find(s=>s.error).error}:{})});
      }
    }
  }
  let chained = [];
  if (!plan.publicationTypes?.length && plan.field !== 'computer_science' && plan.sources.some(s => s === 'pubmed' || s === 'europepmc')) {
    if (clock() - started > 25000) steps.push({kind: 'snowball', status: 'skipped', reason: 'time_budget', added: 0});
    else {
      try {
        const result = await snowball(plan, merged, request('europepmc'));
        const ids = new Set(merged.slice(0, plan.limit).map(c => c.id));
        chained = rank([...records, ...result.records]).filter(c => c.via && !ids.has(c.id) && c.rank.coverage >= SNOWBALL.minCoverage).slice(0, SNOWBALL.maxAdded);
        steps.push({kind: 'snowball', status: result.status, ...(result.reason ? {reason: result.reason} : {}), seeds: result.seeds || 0, examined: result.records.length, added: chained.length, ...(result.error ? {error: result.error} : {})});
      } catch (error) { steps.push({kind: 'snowball', status: 'failed', error: errorCode(error), added: 0}); }
    }
  }
  const compare=(a,b)=>(plan.sortBy==='date'?String(b.date||'').localeCompare(String(a.date||'')):0)||b.rank.score-a.rank.score||a.id.localeCompare(b.id);
  if(plan.sortBy==='date')merged.sort(compare);
  const chainedIds = new Set(chained.map(c => c.id));
  const candidates = [...merged.filter(c => !chainedIds.has(c.id)).slice(0, plan.limit), ...chained].sort(compare);
  return {plan, sources, steps, candidates: candidates.map(c => ({...c, retrievedAt: now, sourceRecords: c.sourceRecords.map(r => ({...r, checkedAt: now}))})), bounded: true,
    retrieved: records.length, uniqueRetrieved: merged.length + chained.length, truncated: merged.length > plan.limit || sources.some(s => s.truncated === true)};
}

