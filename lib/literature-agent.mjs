// Optional literature agent sidecar: native PaperQA2 search, evidence gathering, and answer.
// The built-in search runs first; its candidates seed the agent, and any agent failure falls back to them.
import {deduplicateResearch, record, normalizeResearchDOI, openAlexId, researchIdentity, compatibleResearchIdentity, sharedResearchIdentity, matchesResearchPublication} from './research-search.mjs';
import {requestDeadline, fetchWithSignal, readResponseText, cancelResponse} from './response-lifecycle.mjs';

export const AGENT_TIMEOUT_MS = 240000;
const MAX_CANDIDATES = 60;
const MAX_BYTES = 8 * 1024 * 1024;
// Reserve capacity for the native answer, citation bindings, and bounded execution receipt.
const SESSION_BUDGET = 800 * 1024;
const SOURCE_KEYS = {PubMed: 'pubmed', EuropePMC: 'europepmc', arXiv: 'arxiv', Crossref: 'crossref', OpenAlex: 'openalex'};
const AGENT_SOURCE_KEYS = ['pubmed', 'europepmc', 'arxiv', 'openalex', 'crossref'];
const SAFE_ERRORS = new Set(['request_timeout', 'request_failed', 'rate_limited', 'http_error', 'response_too_large', 'invalid_response', 'invalid_query', 'source_error', 'source_failed', 'host_not_allowed']);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const compatible = compatibleResearchIdentity;
const nativeAgentMethod = method => ['paperqa2_agent', 'langgraph_paperqa2_agent'].includes(method);
const byteSize = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

// Only public, typed progress crosses the sidecar boundary. Never forward model text.
export function sanitizeAgentProgress(value) {
  if (!object(value) || value.version !== 1 || !['planning', 'researching', 'reviewing', 'supplementing', 'complete'].includes(value.stage)
    || ![1, 2].includes(value.round) || ['sequence', 'completedObjectives', 'totalObjectives', 'papersRead'].some(key => count(value[key]) === null)
    || value.completedObjectives > value.totalObjectives) return null;
  return {version: 1, sequence: value.sequence, stage: value.stage, round: value.round,
    completedObjectives: value.completedObjectives, totalObjectives: value.totalObjectives, papersRead: value.papersRead};
}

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

export function agentRequest(plan, builtin, llm, priorCandidates = []) {
  const queries = Object.fromEntries(Object.entries(plan.queries || {}).filter(([, q]) => typeof q === 'string' && q.trim()));
  const seeds = [], seen = [];
  // Prior seeds are owner-scoped by runDialogue and only supplied for explicit expansion.
  for (const candidate of [...(Array.isArray(priorCandidates) ? priorCandidates.slice(0, 30) : []), ...(builtin.candidates || [])]) {
    if (seen.some(previous => matchesResearchPublication(previous, candidate))) continue;
    seen.push(candidate); seeds.push(seedOf(candidate));
    if (seeds.length >= 60) break;
  }
  return {engine: 'langgraph', question: plan.question, field: plan.field || 'interdisciplinary', queries, seeds,
    yearFrom: plan.yearFrom || null, yearTo: plan.yearTo || null, llm, expandLayers: 2, evidence: true, evidencePapers: 8, budgetSeconds: 150};
}

async function callAgent(E, body, fetcher) {
  const deadline = requestDeadline(AGENT_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetchWithSignal(fetcher, E.LITERATURE_AGENT_URL.replace(/\/+$/, '') + '/v1/search', {method: 'POST', redirect: 'manual', signal: deadline.signal,
        headers: {authorization: 'Bearer ' + E.LITERATURE_AGENT_TOKEN, 'content-type': 'application/json'}, body: JSON.stringify(body)});
    } catch (error) { throw Object.assign(new Error('agent'), {code: error?.name === 'TimeoutError' ? 'request_timeout' : 'request_failed'}); }
    if (!response.ok) {
      cancelResponse(response);
      throw Object.assign(new Error('agent'), {code: 'http_' + response.status});
    }
    let raw;
    try { raw = await readResponseText(response, {maxBytes: MAX_BYTES, signal: deadline.signal}); }
    catch (error) { throw Object.assign(new Error('agent'), {code: error?.code === 'response_too_large' ? error.code : error?.name === 'TimeoutError' ? 'request_timeout' : 'request_failed'}); }
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }
    if (!object(data) || !Array.isArray(data.papers)) throw Object.assign(new Error('agent'), {code: 'invalid_response'});
    return data;
  } finally { deadline.dispose(); }
}

// Opaque per-owner/request key: users cannot select another account's job handle.
// Stable across transport loss, but never derived from or sent to the model.
export async function agentJobKey(token, owner, requestId) {
  if (typeof token !== 'string' || token.length < 32 || typeof owner !== 'string' || !owner || typeof requestId !== 'string' || !requestId) throw Error('invalid_job_identity');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(token), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(JSON.stringify(['knowhow-paperqa-job-v1', owner, requestId])));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const validJobId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function jobRequest(E, jobId, {fetcher = fetch, method = 'GET', body, timeout = 20000} = {}) {
  if (!validJobId(jobId)) throw Object.assign(Error('agent'), {code: 'invalid_job_identity'});
  const deadline = requestDeadline(timeout);
  try {
    let response;
    try {
      response = await fetchWithSignal(fetcher, E.LITERATURE_AGENT_URL.replace(/\/+$/, '') + '/v1/jobs' + (method === 'POST' ? '' : '/' + jobId), {
        method, redirect: 'manual', signal: deadline.signal,
        headers: {authorization: 'Bearer ' + E.LITERATURE_AGENT_TOKEN, 'content-type': 'application/json',
          ...(method === 'POST' ? {'X-KnowHow-Job-Key': jobId} : {})},
        ...(body ? {body: JSON.stringify(body)} : {})});
    } catch { throw Object.assign(Error('agent'), {code: 'job_connection_unconfirmed'}); }
    if (!response.ok) {
      cancelResponse(response);
      throw Object.assign(Error('agent'), {code: 'job_http_' + response.status});
    }
    let data;
    try { data = JSON.parse(await readResponseText(response, {maxBytes: MAX_BYTES, signal: deadline.signal})); }
    catch { throw Object.assign(Error('agent'), {code: 'job_response_invalid'}); }
    if (!object(data) || data.jobId !== jobId || !['running', 'completed', 'failed', 'cancelled'].includes(data.status)) throw Object.assign(Error('agent'), {code: 'job_response_invalid'});
    if (data.status === 'completed' && (!object(data.result) || !Array.isArray(data.result.papers))) throw Object.assign(Error('agent'), {code: 'job_response_invalid'});
    const progress = sanitizeAgentProgress(data.progress);
    delete data.progress;
    return {...data, ...(progress ? {progress} : {})};
  } finally { deadline.dispose(); }
}

export async function readAgentJob(E, jobId, {fetcher = fetch} = {}) {
  try { return await jobRequest(E, jobId, {fetcher}); }
  catch (error) { if (error.code === 'job_http_404') return {jobId, status: 'not_found'}; throw error; }
}

// Submission is attempted exactly once. Only GET polling is retried on connection
// failure. A proxy timeout must never create a second paid agent run.
export async function callAgentJob(E, body, {jobId, fetcher = fetch, onJob = async () => {}, guard = async () => {},
  wait = sleep, clock = Date.now, pollMs = 3000, timeoutMs = AGENT_TIMEOUT_MS} = {}) {
  const deadline = clock() + timeoutMs;
  let lastStatus = '', lastProgress = null, accepted = false, transientMissingUntil = 0;
  const update = async (status, rawProgress) => {
    const progress = sanitizeAgentProgress(rawProgress);
    const advanced = progress && (!lastProgress || progress.sequence > lastProgress.sequence);
    if (advanced) lastProgress = progress;
    if (status !== lastStatus || advanced) {
      lastStatus = status;
      await onJob({jobId, status, ...(lastProgress ? {progress: {...lastProgress}} : {})});
    }
  };
  const uncertain = async code => {
    await update('unknown');
    throw Object.assign(Error('agent'), {code, jobUncertain: true, jobId});
  };
  const ensureOwner = async () => {
    try { await guard(); }
    catch (error) {
      // A changed/removed account or superseded operation must stop further work.
      try { await jobRequest(E, jobId, {fetcher, method: 'DELETE', timeout: 10000}); } catch { /* Outcome may be uncertain; never retry submission. */ }
      throw error;
    }
  };
  await ensureOwner();
  await update('submitting'); // Persist handle before a possibly uncertain POST.
  let receipt;
  try {
    receipt = await jobRequest(E, jobId, {fetcher, method: 'POST', body, timeout: Math.max(1, Math.min(20000, deadline - clock()))});
    accepted = true;
  } catch (error) {
    // Definite schema/auth/conflict failures cannot have started this payload.
    if (error.code === 'job_http_409') return uncertain('job_payload_conflict');
    if (/^job_http_(?:400|401|403|404|413|422)$/.test(error.code)) { await update('failed'); throw error; }
    transientMissingUntil = clock() + 20000;
    await update('unknown');
  }
  while (clock() < deadline) {
    await ensureOwner();
    if (!receipt) {
      try { receipt = await jobRequest(E, jobId, {fetcher, timeout: Math.max(1, Math.min(20000, deadline - clock()))}); }
      catch (error) {
        if (error.code === 'job_http_404' && (accepted || clock() >= transientMissingUntil)) return uncertain('job_result_unavailable');
        if (/^job_http_(?:401|403|409)$/.test(error.code)) return uncertain('job_access_unconfirmed');
        await update('unknown');
        await wait(Math.min(pollMs, Math.max(1, deadline - clock())));
        continue;
      }
    }
    accepted = true;
    await update(receipt.status, receipt.progress);
    if (receipt.status === 'completed') return receipt.result;
    if (receipt.status === 'failed' || receipt.status === 'cancelled') throw Object.assign(Error('agent'), {
      code: receipt.status === 'cancelled' ? 'job_cancelled' : receipt.error === 'job_timeout' ? 'job_timeout' : 'job_failed'});
    receipt = null;
    await wait(Math.min(pollMs, Math.max(1, deadline - clock())));
  }
  // Keep the existing job recoverable rather than cancel or silently re-submit it.
  return uncertain('job_wait_unconfirmed');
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
      id: text(r.id, 200) || null, title: p.title, doi: r.doi ?? null, pmid: r.pmid ?? null, pmcid: r.pmcid ?? null, arxiv: r.arxiv ?? null, openalex: r.openalex ?? null, abstract: typeof r.abstract === 'string' ? r.abstract : null,
      origin: r.evidenceFamily === 'PubMed' && r.source === 'EuropePMC' ? 'MED' : null,
      publicationTypes: Array.isArray(r.publicationTypes) ? r.publicationTypes.filter(t => typeof t === 'string') : [], authors: []}).sourceRecords[0]);
    if (provenance.length) raw.sourceRecords = provenance;
    if (typeof p.arxiv === 'string' && /^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?$/i.test(p.arxiv)) raw.arxiv = p.arxiv;
    const [ranked] = deduplicateResearch([raw], plan.blocks, {sourceCount: plan.sources?.length || 1});
    return {...ranked, retrievedAt: now, sourceRecords: ranked.sourceRecords.map(r => ({...r, checkedAt: now}))};
  } catch { return null; }
}

const contextId = value => typeof value === 'string' && /^pqac-[A-Za-z0-9_-]{1,120}$/.test(value) ? value : null;
const originalExcerpt = value => typeof value === 'string' && value.trim() && value.length <= 4000 ? value : '';
const extractionNoteOf = value => ['PDF text extraction; equations, tables and reading order may be incomplete.', 'pdf_text_may_omit_layout'].includes(value) ? value : null;
const passageIdentity = p => JSON.stringify([p.contextId, p.excerpt, p.evidenceLevel]);

// A narrow access-claim guard, not semantic verification of the answer's scientific claims.
export function unsupportedFulltextClaim(value, records, citationMentions = null) {
  // Track explicit source-type labels only, in reading order. A later disclaimer or
  // another paper's full text cannot repair an earlier abstract mislabeled as full text.
  let occurrence = 0;
  const tokens = /全文片段(?:[（(]fulltext_passages[）)])?\s*(?=包括|包含|如下|[：:])|(?:全文|正文)(?:片段|内容|证据)?\s*(?=包括|包含|显示|表明|指出|[：:])|(?:根据|依据|基于|来自)(?:提供的?|所提供的?)?(?:全文|正文)(?:片段)?|fulltext_passages|\bfull[ -]?text(?: passages?| excerpts?| evidence)?\s*(?=include|shows|states|reports|:)|摘要(?:片段|证据)?|\babstract(?:s| evidence)?\b|\[(\d+)\]/gi;
  // Paragraphs/sentences end a label's scope; commas and list separators do not.
  for (const sentence of value.split(/[。！？.!?\n]/)) {
    let type = null;
    for (const token of sentence.matchAll(tokens)) {
      if (token[1]) {
        const number = Number(token[1]), mention = citationMentions?.[occurrence++];
        if (type !== 'fulltext') continue;
        const record = records.find(r => r.number === number);
        const passages = record?.passages?.filter(p => !mention || mention.number === number && mention.contextIds.includes(p.contextId)) || [];
        if (record && !passages.some(p => p.evidenceLevel === 'fulltext_passages')) return true;
      } else {
        const prefix = sentence.slice(Math.max(0, token.index - 35), token.index).split(/[,，;；]/).at(-1);
        if (/(?:无法|不能|未能|没有|并非|不是|尚未|未曾|不等同于|not |cannot |can't |without |no )[^。！？.!?;；]{0,25}$/i.test(prefix)) { type = null; continue; }
        type = /摘要|abstract/i.test(token[0]) ? 'abstract' : 'fulltext';
      }
    }
  }
  if (!records.length || records.some(r => r.passages?.some(p => p.evidenceLevel === 'fulltext_passages'))) return false;
  const pattern = /(?:根据|依据|基于|结合|来自)(?:所提供的?|提供的?|已获取的?)?(?:论文)?(?:全文|正文)(?:片段|内容|证据)?|(?:全文|正文)(?:明确)?(?:显示|表明|指出|记载)|(?:已经?|我已)(?:通读|阅读)(?:了)?(?:论文)?全文|\b(?:based on|according to|from) (?:the |provided |retrieved )*(?:full[ -]?text|full paper)\b|\b(?:full[ -]?text|full paper) (?:shows|states|demonstrates|reports)\b|\b(?:I|we) (?:have )?(?:read|reviewed) the full (?:text|paper)\b/gi;
  return [...value.matchAll(pattern)].some(match => !/(?:无法|不能|未能|没有|并非|不是|尚未|未曾|不可|未 |not |cannot |can't |unable to )[^。！？.!?;；]{0,35}$/i.test(value.slice(Math.max(0, match.index - 45), match.index)));
}

function safePassageURL(value) {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; }
}

function passagesOf(p, citedContextIds = new Set()) {
  return (Array.isArray(p.passages) ? p.passages : []).filter(object).sort((a, b) => Number(citedContextIds.has(b.contextId)) - Number(citedContextIds.has(a.contextId))).slice(0, 32).map(x => ({section: text(x.section, 200), summary: text(x.summary, 1000),
    ...(contextId(x.contextId) ? {contextId: x.contextId} : {}),
    ...(extractionNoteOf(x.extractionNote) ? {extractionNote: x.extractionNote} : {}),
    excerpt: x.contextId != null ? originalExcerpt(x.excerpt) : text(x.excerpt, 4000), evidenceLevel: x.evidenceLevel === 'abstract' || p.evidenceLevel === 'abstract' ? 'abstract' : 'fulltext_passages', score: Number.isFinite(x.score) ? x.score : null,
    ...(typeof x.source === 'string' && x.source.length <= 80 ? {source: x.source} : {}),
    ...(safePassageURL(x.url) ? {url: x.url} : {})})).filter(x => x.excerpt);
}

function fullTextDiagnostics(log) {
  const tag = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,100}$/.test(value) ? value : null;
  return log.filter(s => s.step === 'fulltext').slice(0, 40).map(s => ({
    ...(tag(s.pid || s.paper) ? {paper: tag(s.pid || s.paper)} : {}),
    ...(count(s.attempt) !== null ? {attempt: s.attempt} : {}), exactTarget: s.exactTarget === true,
    ...(['EuropePMC', 'ar5iv', 'arXiv'].includes(s.source) ? {source: s.source} : {}),
    ...(tag(s.status) ? {status: s.status} : {}), ...(tag(s.error) ? {error: s.error} : {}),
    ...(Number.isInteger(s.httpStatus) && s.httpStatus >= 100 && s.httpStatus <= 599 ? {httpStatus: s.httpStatus} : {}),
    routes: (Array.isArray(s.routes) ? s.routes : []).filter(object).slice(0, 12).map(r => ({
      ...(tag(r.route) ? {route: r.route} : {}), ...(tag(r.status) ? {status: r.status} : {}), ...(tag(r.error) ? {error: r.error} : {}),
      ...(Number.isInteger(r.httpStatus) && r.httpStatus >= 100 && r.httpStatus <= 599 ? {httpStatus: r.httpStatus} : {})})),
    ...(extractionNoteOf(s.extractionNote) ? {extractionNote: s.extractionNote} : {})}));
}

function safeTokenCounts(value) {
  return object(value) ? Object.fromEntries(Object.entries(value).filter(([key, n]) => /^[a-zA-Z_]{1,40}$/.test(key) && count(n) !== null).slice(0, 20)) : {};
}

const nativeIdentity = c => JSON.stringify([c.title, normalizeResearchDOI(c.doi), c.pmid || '', openAlexId(c.openalex)]);
const hasEvidence = c => Boolean(text(c.abstract, 4000) || c.passages?.some(p => text(p.excerpt, 4000)));

const BACKEND_ANSWER_ERRORS = {invalid_citations: 'native_invalid_citations', no_grounded_answer: 'native_no_grounded_answer', agent_failed: 'native_agent_failed'};
const NATIVE_ANSWER_ERRORS = new Set([...Object.values(BACKEND_ANSWER_ERRORS), 'native_failed', 'native_unavailable', 'invalid_native_text', 'invalid_native_citations',
  'ambiguous_native_identity', 'native_context_mapping_missing', 'native_context_mapping_invalid', 'native_context_evidence_missing', 'native_evidence_missing',
  'native_fulltext_claim_unsupported', 'native_session_mismatch', 'native_evidence_validation_failed', 'fulltext_required_unavailable', 'answer_validation_failed', 'answer_capacity_exceeded']);
export const safeNativeAnswerError = value => NATIVE_ANSWER_ERRORS.has(value) ? value : value ? 'native_failed' : null;

export function safeNativeAnswerDiagnostics(value) {
  if (!object(value)) return {};
  const result = {};
  const enums = {upstreamStatus: ['success', 'unsure', 'truncated', 'fail', 'unknown'],
    reason: ['ok', 'unknown_context_key', 'unresolved_citation_syntax', 'foreign_numbered_citation', 'injected_output_marker', 'empty_answer', 'no_citations', 'answer_too_long', 'agent_failed'],
    runtimeFailure: ['none', 'timeout', 'storage_permission_denied', 'runtime_failed']};
  for (const [key, allowed] of Object.entries(enums)) if (allowed.includes(value[key])) result[key] = value[key];
  for (const key of ['rawAnswerChars', 'knownContextCount', 'citationTokenCount', 'unknownCitationCount', 'normalizedCitationGroups', 'toolFailureCount']) {
    if (Number.isSafeInteger(value[key]) && value[key] >= 0 && value[key] <= 1000000) result[key] = value[key];
  }
  for (const key of ['hasWideCitationDelimiters', 'hasNumberedCitations']) if (typeof value[key] === 'boolean') result[key] = value[key];
  return result;
}

function nativeAnswerOf(data, candidates, bindings) {
  if (!nativeAgentMethod(data.method) && !object(data.answer)) return null;
  const answer = object(data.answer) ? data.answer : {};
  const status = ['success', 'truncated', 'unsure', 'fail'].includes(answer.status) ? answer.status : 'fail';
  const result = {status, valid: false, model: text(answer.model, 200), diagnostics: safeNativeAnswerDiagnostics(answer.diagnostics),
    toolHistory: (Array.isArray(answer.toolHistory) ? answer.toolHistory : []).slice(0, 64).map(row =>
      (Array.isArray(row) ? row : []).slice(0, 8).map(name => text(name, 60)))};
  const reject = error => ({...result, error});
  if (typeof answer.error === 'string' && answer.error) return reject(Object.hasOwn(BACKEND_ANSWER_ERRORS, answer.error) ? BACKEND_ANSWER_ERRORS[answer.error] : 'native_failed');
  if (status === 'fail') return reject('native_failed');
  if (typeof answer.text !== 'string' || !answer.text.trim() || answer.text.length > 20000) return reject('invalid_native_text');
  // Do not truncate an answer across a citation or silently accept a second numbering scheme.
  if (/\[\d+\]|<think\b|<followups\b/i.test(answer.text)) return reject('invalid_native_citations');
  if (new Set(data.papers.map(p => p?.id).filter(Boolean)).size !== data.papers.filter(p => p?.id).length) return reject('ambiguous_native_identity');
  const matches = [...answer.text.matchAll(/\[\[PQA:([a-zA-Z0-9_-]{1,100})\]\]/g)];
  const ids = [...new Set(matches.map(m => m[1]))];
  if (!ids.length || /\[\[|\]\]/.test(answer.text.replace(/\[\[PQA:([a-zA-Z0-9_-]{1,100})\]\]/g, ''))) return reject('invalid_native_citations');
  if (!Array.isArray(answer.citedPaperIds) || answer.citedPaperIds.length > 400 || answer.citedPaperIds.some(id => !ids.includes(id)) || ids.some(id => !answer.citedPaperIds.includes(id))) return reject('invalid_native_citations');
  const citations = [];
  for (const id of ids) {
    const binding = bindings.get(id), number = binding ? candidates.indexOf(binding.candidate) + 1 : 0;
    if (!number || binding.paper.relevance?.judged !== true || !compatible(binding.paper, binding.candidate) || !hasEvidence(binding.candidate)) return reject('native_evidence_missing');
    citations.push({paperId: id, number, identity: nativeIdentity(binding.candidate), versionIdentity: JSON.stringify(researchIdentity(binding.candidate))});
  }
  if (!Array.isArray(answer.citationMentions) || answer.citationMentions.length !== matches.length || matches.length > 300) return reject('native_context_mapping_missing');
  const citationMentions = [];
  for (let i = 0; i < matches.length; i++) {
    const mention = answer.citationMentions[i], paperId = matches[i][1], binding = bindings.get(paperId);
    if (!object(mention) || mention.paperId !== paperId || !Array.isArray(mention.contextIds) || !mention.contextIds.length || mention.contextIds.length > 12 || new Set(mention.contextIds).size !== mention.contextIds.length) return reject('native_context_mapping_invalid');
    for (const id of mention.contextIds) {
      const raw = (Array.isArray(binding.paper.passages) ? binding.paper.passages : []).filter(p => p.contextId === id);
      const retained = (binding.candidate.passages || []).filter(p => p.contextId === id);
      const owners = data.papers.filter(p => Array.isArray(p?.passages) && p.passages.some(x => x?.contextId === id));
      if (!contextId(id) || owners.length !== 1 || raw.length !== 1 || retained.length !== 1 || !originalExcerpt(raw[0].excerpt)
        || !['abstract', 'fulltext_passages'].includes(raw[0].evidenceLevel) || passageIdentity(raw[0]) !== passageIdentity(retained[0])) return reject('native_context_evidence_missing');
    }
    citationMentions.push({number: citations.find(c => c.paperId === paperId).number, contextIds: [...mention.contextIds]});
  }
  const citedRecords = citations.map(c => ({number: c.number, passages: candidates[c.number - 1].passages?.filter(p => citationMentions.some(m => m.number === c.number && m.contextIds.includes(p.contextId)))}));
  const numberedText = answer.text.trim().replace(/\[\[PQA:([a-zA-Z0-9_-]{1,100})\]\]/g, (_, id) => '[' + citations.find(c => c.paperId === id).number + ']');
  if (unsupportedFulltextClaim(numberedText, citedRecords, citationMentions)) return reject('native_fulltext_claim_unsupported');
  return {...result, valid: true, text: answer.text.trim().replace(/\[\[PQA:([a-zA-Z0-9_-]{1,100})\]\]/g, (_, id) => '[' + citations.find(c => c.paperId === id).number + ']'), citations, citationMentions};
}

// Candidate UUIDs change on persistence. Bind to final order and immutable bibliographic identity,
// then check again against owner-scoped stored evidence before the answer is used.
export function validatedNativeAnswer(session, evidence = null) {
  const answer = session?.nativeAnswer;
  if (!answer?.valid || !['success', 'truncated', 'unsure'].includes(answer.status) || typeof answer.text !== 'string' || answer.text.length > 20000 || !answer.citations?.length) return null;
  const numbers = [...new Set([...answer.text.matchAll(/\[(\d+)\]/g)].map(m => Number(m[1])))];
  if (numbers.length !== answer.citations.length || answer.citations.some(citation => {
    const candidate = session.candidates?.[citation.number - 1];
    const record = evidence?.records.find(r => r.number === citation.number);
    return !numbers.includes(citation.number) || !candidate || nativeIdentity(candidate) !== citation.identity || (citation.versionIdentity && JSON.stringify(researchIdentity(candidate)) !== citation.versionIdentity) || !hasEvidence(candidate)
      || (evidence && (!record || record.candidateId !== candidate.id || (!record.abstract && !record.passages?.length)));
  })) return null;
  // Legacy stored answers without context mappings remain paper-level only.
  if (answer.citationMentions !== undefined) {
    const occurrences = [...answer.text.matchAll(/\[(\d+)\]/g)].map(m => Number(m[1]));
    if (!Array.isArray(answer.citationMentions) || answer.citationMentions.length !== occurrences.length || occurrences.length > 300) return null;
    for (let i = 0; i < occurrences.length; i++) {
      const mention = answer.citationMentions[i], candidate = session.candidates[occurrences[i] - 1];
      if (!object(mention) || mention.number !== occurrences[i] || !Array.isArray(mention.contextIds) || !mention.contextIds.length || mention.contextIds.length > 12 || new Set(mention.contextIds).size !== mention.contextIds.length) return null;
      for (const id of mention.contextIds) {
        const retained = candidate.passages?.filter(p => p.contextId === id) || [];
        const owners = session.candidates.filter(c => c.passages?.some(p => p.contextId === id));
        const record = evidence?.records.find(r => r.number === mention.number);
        const provided = record?.passages?.filter(p => p.contextId === id) || [];
        if (!contextId(id) || owners.length !== 1 || retained.length !== 1 || !originalExcerpt(retained[0].excerpt)
          || (evidence && (provided.length !== 1 || passageIdentity(provided[0]) !== passageIdentity(retained[0])))) return null;
      }
    }
  }
  if (unsupportedFulltextClaim(answer.text, answer.citations.map(c => ({...session.candidates[c.number - 1], number: c.number})), answer.citationMentions)) return null;
  return answer;
}

export function mergeAgentResult(builtin, data, now = new Date().toISOString()) {
  const plan = builtin.plan, original = builtin.candidates || [];
  const papers = data.papers.filter(p => object(p) && typeof p.title === 'string').slice(0, 400);
  const citedIds = new Set(Array.isArray(data.answer?.citedPaperIds) ? data.answer.citedPaperIds.filter(id => typeof id === 'string') : []);
  const rawEvidence = p => nativeAgentMethod(data.method) && p.evidenceAvailable === true && passagesOf(p).length > 0;
  const selected = papers.filter(p => (p.relevance?.judged === true && Number.isFinite(p.relevance.score) && (p.relevance.score > 0.5 || citedIds.has(p.id))) || rawEvidence(p))
    .sort((a, b) => Number(citedIds.has(b.id)) - Number(citedIds.has(a.id)) || Number(b.relevance?.score || 0) - Number(a.relevance?.score || 0) || Number(Boolean(b.passages?.length)) - Number(Boolean(a.passages?.length)));
  const candidates = [], used = new Set(), nativeBindings = new Map();
  for (const p of selected) {
    if (candidates.length >= MAX_CANDIDATES) break;
    const strong = original.filter(c => compatible(c, p) && sharedResearchIdentity(c, p));
    const matches = strong.length ? strong : original.filter(c => matchesResearchPublication(c, p));
    // Never attach native passages to one arbitrary version of an ambiguous title.
    const existing = matches.length === 1 ? matches[0] : null;
    const fresh = newCandidate(p, plan, now);
    const combined = existing && fresh ? deduplicateResearch([existing, fresh], plan.blocks, {sourceCount: plan.sources?.length || 1}) : [];
    const base = combined.length === 1 ? {...combined[0], retrievedAt: now} : fresh || existing;
    if (!base || used.has(base.id)) continue;
    used.add(base.id);
    const via = object(p.via) && ['reference', 'citation'].includes(p.via.kind) ? {kind: p.via.kind, seedTitle: text(p.via.seedTitle, 300), ...(p.via.section ? {section: text(p.via.section, 200)} : {})} : base.via;
    const citedContextIds = new Set((Array.isArray(data.answer?.citationMentions) ? data.answer.citationMentions : []).filter(m => m?.paperId === p.id).flatMap(m => Array.isArray(m.contextIds) ? m.contextIds : []));
    const passages = passagesOf(p, citedContextIds);
    const candidate = {...base, ...(via ? {via} : {}), agent: {score: p.relevance?.judged === true && Number.isFinite(p.relevance.score) ? Math.round(p.relevance.score * 1000) / 1000 : 0, judged: p.relevance?.judged === true, reason: p.relevance?.judged === true ? text(p.relevance.reason, 400) : '', depth: Number.isInteger(p.depth) ? p.depth : 0},
      ...(passages.length ? {passages} : {})};
    candidates.push(candidate);
    if (typeof p.id === 'string' && !nativeBindings.has(p.id)) nativeBindings.set(p.id, {candidate, paper: p});
  }
  // Dialogue evidence uses the first 12 candidates, so full-text papers lead among equal relevance scores.
  const citedCandidates = new Set([...nativeBindings.entries()].filter(([id]) => citedIds.has(id)).map(([, binding]) => binding.candidate));
  candidates.sort((a, b) => Number(citedCandidates.has(b)) - Number(citedCandidates.has(a)) || b.agent.score - a.agent.score || Number(Boolean(b.passages)) - Number(Boolean(a.passages)));
  while (candidates.length > 1 && byteSize(candidates) > SESSION_BUDGET) candidates.pop();
  const log = Array.isArray(data.steps) ? data.steps.filter(object) : [];
  const stats = object(data.stats) ? data.stats : {};
  const searches = searchOutcomes(log), agentSources = summarizeSources(searches);
  const failed = searches.filter(s => s.status !== 'ok'), allFailed = !searches.length || failed.length === searches.length;
  const exactOnly = log.some(s => s.step === 'select' && s.method === 'exact_identifier');
  const unjudged = exactOnly ? 0 : papers.filter(p => p.relevance?.judged !== true).length;
  const evidenceStep = log.find(s => s.step === 'evidence'), evidenceFailed = ['failed', 'partial'].includes(evidenceStep?.status);
  const selectionFailed = papers.length > 0 && unjudged === papers.length;
  let status = (allFailed || selectionFailed) && !candidates.length ? 'failed' : allFailed || failed.length || unjudged || evidenceFailed ? 'partial' : candidates.length ? 'ok' : 'empty';
  const nativeAnswer = nativeAnswerOf(data, candidates, nativeBindings);
  if (nativeAgentMethod(data.method)) status = failed.length || evidenceFailed ? 'partial' : candidates.length ? 'ok' : 'empty';
  if (nativeAnswer && (!nativeAnswer.valid || nativeAnswer.status !== 'success')) status = candidates.length ? 'partial' : 'failed';
  const step = {kind: 'agent', status, method: text(data.method, 80), seconds: Number.isFinite(stats.seconds) && stats.seconds >= 0 ? stats.seconds : null, modelCalls: count(stats.modelCalls) ?? 0,
    sidecarModelCalls: count(stats.modelCalls) ?? count(stats.nativeModelCalls),
    orchestrationModelCalls: count(stats.orchestrationModelCalls) ?? 0,
    fullTextDiagnostics: fullTextDiagnostics(log),
    nativeModelCalls: count(stats.nativeModelCalls) ?? 0, sourceRequests: count(stats.sourceRequests) ?? 0,
    tokenCounts: safeTokenCounts(stats.tokenCounts), tokenCountsKnown: stats.tokenCountsKnown !== false, ...(nativeAnswer ? {nativeAnswerStatus: nativeAnswer.status, nativeAnswerValid: nativeAnswer.valid, nativeAnswerDiagnostics: nativeAnswer.diagnostics || {}, ...(nativeAnswer.error ? {nativeAnswerError: nativeAnswer.error} : {})} : {}),
    judged: count(stats.judged) ?? 0, selected: selected.length, kept: candidates.length, fullText: candidates.filter(c => c.passages?.some(p => p.evidenceLevel !== 'abstract')).length,
    layers: log.filter(s => s.step === 'expand').map(s => ({layer: s.layer, status: s.status || 'ok', seeds: s.seeds || 0, found: s.found || 0, selected: s.selected || 0})),
    failedSources: agentSources.filter(s => s.status === 'failed').map(s => s.source),
    ...(status === 'failed' ? {error: nativeAnswer?.error || (!searches.length ? 'invalid_response' : allFailed ? 'search_failed' : 'selection_failed')} : {}),
    evidence: evidenceStep?.status === 'ok' && !candidates.some(c => c.passages?.length) ? 'unavailable' : evidenceStep?.status || 'skipped',
    ...(evidenceFailed ? {evidenceError: ['storage_permission_denied', 'evidence_timeout', 'index_timeout', 'index_failed'].includes(evidenceStep.error) ? evidenceStep.error : 'evidence_failed'} : {})};
  if (!candidates.length) return {...builtin, ...(nativeAnswer ? {nativeAnswer} : {}), agentSources, steps: [...(builtin.steps || []), step]};
  return {...builtin, ...(nativeAnswer ? {nativeAnswer} : {}), agentSources, steps: [step], candidates, retrieved: papers.length, uniqueRetrieved: papers.length, truncated: selected.length > candidates.length, method: step.method};
}

export async function agentSearch(E, builtin, llm, {fetcher = fetch, now, priorCandidates = [], jobId = '', onJob = async job => { void job; }, guard = async () => {}} = {}) {
  try {
    const body = agentRequest(builtin.plan, builtin, llm, priorCandidates);
    const data = jobId ? await callAgentJob(E, body, {jobId, fetcher, onJob, guard}) : await callAgent(E, body, fetcher);
    return mergeAgentResult(builtin, data, now);
  } catch (error) {
    if (error?.jobUncertain || jobId && !/^(?:job_|invalid_job_)/.test(error?.code || '')) throw error;
    return {...builtin, ...(jobId ? {agentJobFailure: true} : {}), nativeAnswer: {status: 'fail', valid: false, error: 'native_unavailable'}, steps: [...(builtin.steps || []), {kind: 'agent', method: 'paperqa2_agent', status: 'failed', ...(jobId ? {modelCallsKnown: false, nativeModelCalls: null, modelCalls: null} : {}), nativeAnswerStatus: 'fail', nativeAnswerValid: false, error: error?.code || 'request_failed'}]};
  }
}
