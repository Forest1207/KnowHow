// Optional literature agent sidecar (services/literature-agent): PaSa-style search + PaperQA2 full-text evidence.
// The built-in search runs first; its candidates seed the agent, and any agent failure falls back to them.
import {deduplicateResearch, record, normalizeResearchDOI, openAlexId} from './research-search.mjs';

export const AGENT_TIMEOUT_MS = 240000;
const MAX_CANDIDATES = 60;
const MAX_BYTES = 8 * 1024 * 1024;
const SESSION_BUDGET = 900 * 1024;
const SOURCE_KEYS = {PubMed: 'pubmed', EuropePMC: 'europepmc', arXiv: 'arxiv', Crossref: 'crossref', OpenAlex: 'openalex'};
const AGENT_SOURCE_KEYS = ['pubmed', 'europepmc', 'arxiv', 'openalex', 'crossref'];
const SAFE_ERRORS = new Set(['request_timeout', 'request_failed', 'rate_limited', 'http_error', 'response_too_large', 'invalid_response', 'invalid_query', 'source_error', 'source_failed', 'host_not_allowed']);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const titleKey = title => String(title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const keysOf = c => [normalizeResearchDOI(c.doi) && 'doi:' + normalizeResearchDOI(c.doi), c.pmid && 'pmid:' + c.pmid, openAlexId(c.openalex) && 'openalex:' + openAlexId(c.openalex), titleKey(c.title) && 't:' + titleKey(c.title)].filter(Boolean);
const compatible = (a, b) => !['doi', 'pmid', 'openalex'].some(k => {
  const norm = k === 'doi' ? normalizeResearchDOI : k === 'openalex' ? openAlexId : v => v;
  return norm(a[k]) && norm(b[k]) && norm(a[k]) !== norm(b[k]);
});
const byteSize = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

function searchOutcomes(log) {
  return log.filter(s => s.step === 'search' && AGENT_SOURCE_KEYS.includes(s.source)).map(s => {
    const ok = s.status === 'ok' && count(s.found) !== null;
    const httpStatus = Number.isInteger(s.httpStatus) && s.httpStatus >= 100 && s.httpStatus <= 599 ? s.httpStatus : null;
    return {source: s.source, status: ok ? 'ok' : 'failed', total: ok ? count(s.total) : null, retrieved: ok ? s.found : 0,
      ...(!ok ? {error: SAFE_ERRORS.has(s.error) ? s.error : s.status === 'ok' ? 'invalid_response' : 'source_failed', ...(httpStatus !== null ? {httpStatus} : {})} : {})};
  });
}

function summarizeSources(searches) {
  return [...new Set(searches.map(s => s.source))].map(source => {
    const jobs = searches.filter(s => s.source === source), successful = jobs.filter(s => s.status === 'ok'), failed = jobs.filter(s => s.status !== 'ok');
    const retrieved = successful.reduce((sum, s) => sum + s.retrieved, 0), totals = successful.map(s => s.total).filter(n => n !== null);
    // Queries overlap: the maximum known hit count is useful, but summing them would imply a distinct-paper total.
    return {engine: 'agent', source, status: failed.length ? successful.length ? 'partial' : 'failed' : retrieved ? 'ok' : 'empty',
      total: totals.length ? Math.max(...totals) : null, retrieved,
      ...(failed.length ? {error: failed[0].error, ...(failed[0].httpStatus != null ? {httpStatus: failed[0].httpStatus} : {})} : {})};
  });
}

export function agentConfigured(E) {
  return typeof E?.LITERATURE_AGENT_URL === 'string' && /^https:\/\/[^/?#]+/.test(E.LITERATURE_AGENT_URL)
    && typeof E.LITERATURE_AGENT_TOKEN === 'string' && E.LITERATURE_AGENT_TOKEN.length >= 32;
}

function seedOf(c) {
  const arxiv = c.arxiv || (c.source === 'arXiv' ? /arxiv\.org\/abs\/([\w./-]+?)(?:v\d+)?$/.exec(c.url || '')?.[1] : null);
  return {title: text(c.title, 1000), abstract: text(c.abstract, 20000) || null, authors: (Array.isArray(c.authors) ? c.authors : []).slice(0, 100).map(a => text(a, 300)),
    date: text(String(c.date || c.year || ''), 40) || null, journal: text(c.journal, 1000) || null, doi: c.doi || null, pmid: c.pmid || null,
    arxiv, source: c.source, citedBy: Number.isSafeInteger(c.citedBy) ? c.citedBy : null,
    pmcid: c.pmcid || null, openalex: openAlexId(c.openalex), openAccess: c.openAccess === true, pdfUrl: c.pdfUrl || null,
    sources: [...new Set((c.sourceRecords || []).map(r => r.source).filter(s => SOURCE_KEYS[s]))], publicationTypes: c.publicationTypes || [],
    sourceRecords: (c.sourceRecords || []).slice(0, 10), referencedWorks: (c.referencedWorks || []).slice(0, 25)};
}

export function agentRequest(plan, builtin, llm) {
  const queries = Object.fromEntries(Object.entries(plan.queries || {}).filter(([, q]) => typeof q === 'string' && q.trim()));
  return {question: plan.question, field: plan.field || 'interdisciplinary', queries, seeds: (builtin.candidates || []).slice(0, 60).map(seedOf),
    yearFrom: plan.yearFrom || null, yearTo: plan.yearTo || null, llm, expandLayers: 2, evidence: true, evidencePapers: 8, budgetSeconds: 150};
}

async function callAgent(E, body, fetcher) {
  let response;
  try {
    response = await fetcher(E.LITERATURE_AGENT_URL.replace(/\/+$/, '') + '/v1/search', {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
      headers: {authorization: 'Bearer ' + E.LITERATURE_AGENT_TOKEN, 'content-type': 'application/json'}, body: JSON.stringify(body)});
  } catch (error) { throw Object.assign(new Error('agent'), {code: error?.name === 'TimeoutError' ? 'request_timeout' : 'request_failed'}); }
  if (!response.ok) throw Object.assign(new Error('agent'), {code: 'http_' + response.status});
  const raw = await response.text();
  if (raw.length > MAX_BYTES) throw Object.assign(new Error('agent'), {code: 'response_too_large'});
  let data;
  try { data = JSON.parse(raw); } catch { data = null; }
  if (!object(data) || !Array.isArray(data.papers)) throw Object.assign(new Error('agent'), {code: 'invalid_response'});
  return data;
}

// New papers get the same normalized record and rank fields as built-in results.
function newCandidate(p, plan, now) {
  const source = SOURCE_KEYS[p.source];
  if (!source) return null;
  try {
    const raw = record(source, {id: text(source === 'openalex' ? p.openalex : p.arxiv || p.pmid || p.doi, 200) || null, openalex: p.openalex, pmcid: p.pmcid, openAccess: p.openAccess, pdfUrl: p.pdfUrl, origin: source === 'europepmc' && p.pmid ? 'MED' : null, pmid: p.pmid ?? null, doi: p.doi ?? null,
      title: p.title, authors: Array.isArray(p.authors) ? p.authors.filter(a => typeof a === 'string') : [], date: p.date ?? null, journal: p.journal ?? null,
      abstract: p.abstract ?? null, publicationTypes: Array.isArray(p.publicationTypes) ? p.publicationTypes.filter(t => typeof t === 'string') : [], citedBy: p.citedBy});
    if (!raw.title) return null;
    const provenance = (Array.isArray(p.sourceRecords) ? p.sourceRecords : []).filter(r => object(r) && SOURCE_KEYS[r.source]).slice(0, 10).map(r => record(SOURCE_KEYS[r.source], {
      id: text(r.id, 200) || null, title: p.title, doi: r.doi ?? null, pmid: r.pmid ?? null, abstract: typeof r.abstract === 'string' ? r.abstract : null,
      origin: r.evidenceFamily === 'PubMed' && r.source === 'EuropePMC' ? 'MED' : null,
      publicationTypes: Array.isArray(r.publicationTypes) ? r.publicationTypes.filter(t => typeof t === 'string') : [], authors: []}).sourceRecords[0]);
    if (provenance.length) raw.sourceRecords = provenance;
    if (typeof p.arxiv === 'string' && /^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?$/i.test(p.arxiv)) raw.arxiv = p.arxiv;
    const [ranked] = deduplicateResearch([raw], plan.blocks, {sourceCount: plan.sources?.length || 1});
    return {...ranked, retrievedAt: now, sourceRecords: ranked.sourceRecords.map(r => ({...r, checkedAt: now}))};
  } catch { return null; }
}

function passagesOf(p) {
  return (Array.isArray(p.passages) ? p.passages : []).filter(object).slice(0, 12).map(x => ({section: text(x.section, 200), summary: text(x.summary, 1000),
    excerpt: text(x.excerpt, 4000), score: Number.isFinite(x.score) ? x.score : null,
    ...(['EuropePMC', 'ar5iv'].includes(x.source) ? {source: x.source} : {}),
    ...(/^https:\/\/(?:www\.ebi\.ac\.uk\/europepmc\/webservices\/rest\/PMC\d+\/fullTextXML|ar5iv\.labs\.arxiv\.org\/html\/\d{4}\.\d{4,5})$/.test(x.url || '') ? {url: x.url} : {})})).filter(x => x.excerpt);
}

export function mergeAgentResult(builtin, data, now = new Date().toISOString()) {
  const plan = builtin.plan, index = new Map();
  for (const c of builtin.candidates || []) for (const key of keysOf(c)) if (!index.has(key)) index.set(key, c);
  const papers = data.papers.filter(p => object(p) && typeof p.title === 'string').slice(0, 400);
  const selected = papers.filter(p => p.relevance?.judged === true && Number(p.relevance.score) > 0.5)
    .sort((a, b) => Number(b.relevance.score) - Number(a.relevance.score) || Number(Boolean(b.passages?.length)) - Number(Boolean(a.passages?.length)));
  const candidates = [], used = new Set();
  for (const p of selected) {
    if (candidates.length >= MAX_CANDIDATES) break;
    const existing = keysOf(p).map(key => index.get(key)).find(c => c && compatible(c, p));
    const fresh = newCandidate(p, plan, now);
    const base = existing && fresh ? {...deduplicateResearch([existing, fresh], plan.blocks, {sourceCount: plan.sources?.length || 1})[0], retrievedAt: now} : existing || fresh;
    if (!base || used.has(base.id)) continue;
    used.add(base.id);
    const via = object(p.via) && ['reference', 'citation'].includes(p.via.kind) ? {kind: p.via.kind, seedTitle: text(p.via.seedTitle, 300), ...(p.via.section ? {section: text(p.via.section, 200)} : {})} : base.via;
    const passages = passagesOf(p);
    candidates.push({...base, ...(via ? {via} : {}), agent: {score: Math.round(Number(p.relevance.score) * 1000) / 1000, reason: text(p.relevance.reason, 400), depth: Number.isInteger(p.depth) ? p.depth : 0},
      ...(passages.length ? {passages} : {})});
  }
  // Dialogue evidence uses the first 12 candidates, so full-text papers lead among equal relevance scores.
  candidates.sort((a, b) => b.agent.score - a.agent.score || Number(Boolean(b.passages)) - Number(Boolean(a.passages)));
  while (candidates.length > 1 && byteSize(candidates) > SESSION_BUDGET) candidates.pop();
  const log = Array.isArray(data.steps) ? data.steps.filter(object) : [];
  const stats = object(data.stats) ? data.stats : {};
  const searches = searchOutcomes(log), agentSources = summarizeSources(searches);
  const failed = searches.filter(s => s.status !== 'ok'), allFailed = !searches.length || failed.length === searches.length;
  const exactOnly = log.some(s => s.step === 'select' && s.method === 'exact_identifier');
  const unjudged = exactOnly ? 0 : papers.filter(p => p.relevance?.judged !== true).length;
  const evidenceStep = log.find(s => s.step === 'evidence'), evidenceFailed = ['failed', 'partial'].includes(evidenceStep?.status);
  const selectionFailed = papers.length > 0 && unjudged === papers.length;
  const status = (allFailed || selectionFailed) && !candidates.length ? 'failed' : allFailed || failed.length || unjudged || evidenceFailed ? 'partial' : candidates.length ? 'ok' : 'empty';
  const step = {kind: 'agent', status, method: text(data.method, 80), seconds: Number(stats.seconds) || null, modelCalls: Number(stats.modelCalls) || 0,
    judged: Number(stats.judged) || 0, selected: selected.length, kept: candidates.length, fullText: candidates.filter(c => c.passages).length,
    layers: log.filter(s => s.step === 'expand').map(s => ({layer: s.layer, status: s.status || 'ok', seeds: s.seeds || 0, found: s.found || 0, selected: s.selected || 0})),
    failedSources: agentSources.filter(s => s.status === 'failed').map(s => s.source),
    ...(status === 'failed' ? {error: !searches.length ? 'invalid_response' : allFailed ? 'search_failed' : 'selection_failed'} : {}),
    evidence: evidenceStep?.status === 'ok' && !candidates.some(c => c.passages?.length) ? 'unavailable' : evidenceStep?.status || 'skipped',
    ...(evidenceFailed ? {evidenceError: ['storage_permission_denied', 'evidence_timeout', 'index_timeout', 'index_failed'].includes(evidenceStep.error) ? evidenceStep.error : 'evidence_failed'} : {})};
  if (!candidates.length) return {...builtin, agentSources, steps: [...(builtin.steps || []), step]};
  return {...builtin, agentSources, steps: [step], candidates, retrieved: papers.length, uniqueRetrieved: papers.length, truncated: selected.length > candidates.length, method: step.method};
}

export async function agentSearch(E, builtin, llm, {fetcher = fetch, now} = {}) {
  try {
    return mergeAgentResult(builtin, await callAgent(E, agentRequest(builtin.plan, builtin, llm), fetcher), now);
  } catch (error) {
    return {...builtin, steps: [...(builtin.steps || []), {kind: 'agent', status: 'failed', error: error?.code || 'request_failed'}]};
  }
}
