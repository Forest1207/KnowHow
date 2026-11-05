// Optional literature agent sidecar (services/literature-agent): PaSa-style search + PaperQA2 full-text evidence.
// The built-in search runs first; its candidates seed the agent, and any agent failure falls back to them.
import {deduplicateResearch, record} from './research-search.mjs';

export const AGENT_TIMEOUT_MS = 240000;
const MAX_CANDIDATES = 60;
const MAX_BYTES = 8 * 1024 * 1024;
const SESSION_BUDGET = 900 * 1024;
const SOURCE_KEYS = {PubMed: 'pubmed', EuropePMC: 'europepmc', arXiv: 'arxiv', Crossref: 'crossref'};
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const titleKey = title => String(title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const keysOf = c => [c.doi && 'doi:' + String(c.doi).toLowerCase(), c.pmid && 'pmid:' + c.pmid, titleKey(c.title) && 't:' + titleKey(c.title)].filter(Boolean);
const byteSize = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;

export function agentConfigured(E) {
  return typeof E?.LITERATURE_AGENT_URL === 'string' && /^https:\/\/[^/?#]+/.test(E.LITERATURE_AGENT_URL)
    && typeof E.LITERATURE_AGENT_TOKEN === 'string' && E.LITERATURE_AGENT_TOKEN.length >= 32;
}

function seedOf(c) {
  const arxiv = c.source === 'arXiv' ? /arxiv\.org\/abs\/([\w./-]+?)(?:v\d+)?$/.exec(c.url || '')?.[1] : null;
  return {title: text(c.title, 1000), abstract: text(c.abstract, 20000) || null, authors: (Array.isArray(c.authors) ? c.authors : []).slice(0, 100).map(a => text(a, 300)),
    date: text(String(c.date || c.year || ''), 40) || null, journal: text(c.journal, 1000) || null, doi: c.doi || null, pmid: c.pmid || null,
    arxiv, source: c.source, citedBy: Number.isSafeInteger(c.citedBy) ? c.citedBy : null};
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
    const raw = record(source, {id: text(p.arxiv || p.pmid || p.doi, 200) || null, origin: source === 'europepmc' && p.pmid ? 'MED' : null, pmid: p.pmid ?? null, doi: p.doi ?? null,
      title: p.title, authors: Array.isArray(p.authors) ? p.authors.filter(a => typeof a === 'string') : [], date: p.date ?? null, journal: p.journal ?? null,
      abstract: p.abstract ?? null, publicationTypes: Array.isArray(p.publicationTypes) ? p.publicationTypes.filter(t => typeof t === 'string') : [], citedBy: p.citedBy});
    if (!raw.title) return null;
    const [ranked] = deduplicateResearch([raw], plan.blocks, {sourceCount: plan.sources?.length || 1});
    return {...ranked, retrievedAt: now, sourceRecords: ranked.sourceRecords.map(r => ({...r, checkedAt: now}))};
  } catch { return null; }
}

function passagesOf(p) {
  return (Array.isArray(p.passages) ? p.passages : []).filter(object).slice(0, 4).map(x => ({section: text(x.section, 200), summary: text(x.summary, 1000),
    excerpt: text(x.excerpt, 4000), score: Number.isFinite(x.score) ? x.score : null})).filter(x => x.excerpt);
}

export function mergeAgentResult(builtin, data, now = new Date().toISOString()) {
  const plan = builtin.plan, index = new Map();
  for (const c of builtin.candidates || []) for (const key of keysOf(c)) if (!index.has(key)) index.set(key, c);
  const papers = data.papers.filter(p => object(p) && typeof p.title === 'string').slice(0, 400);
  const selected = papers.filter(p => p.relevance?.judged === true && Number(p.relevance.score) > 0.5);
  const candidates = [], used = new Set();
  for (const p of selected) {
    if (candidates.length >= MAX_CANDIDATES) break;
    const base = keysOf(p).map(key => index.get(key)).find(Boolean) || newCandidate(p, plan, now);
    if (!base || used.has(base)) continue;
    used.add(base);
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
  const searches = log.filter(s => s.step === 'search');
  const step = {kind: 'agent', status: candidates.length ? 'ok' : 'empty', method: text(data.method, 80), seconds: Number(stats.seconds) || null, modelCalls: Number(stats.modelCalls) || 0,
    judged: Number(stats.judged) || 0, selected: selected.length, kept: candidates.length, fullText: candidates.filter(c => c.passages).length,
    layers: log.filter(s => s.step === 'expand').map(s => ({layer: s.layer, status: s.status || 'ok', seeds: s.seeds || 0, found: s.found || 0, selected: s.selected || 0})),
    failedSources: [...new Set(searches.map(s => s.source))].filter(source => searches.filter(s => s.source === source).every(s => s.status !== 'ok')),
    evidence: log.find(s => s.step === 'evidence')?.status || 'skipped'};
  if (!candidates.length) return {...builtin, steps: [...(builtin.steps || []), step]};
  return {...builtin, steps: [step], candidates, retrieved: papers.length, uniqueRetrieved: papers.length, truncated: selected.length > candidates.length, method: step.method};
}

export async function agentSearch(E, builtin, llm, {fetcher = fetch, now} = {}) {
  try {
    return mergeAgentResult(builtin, await callAgent(E, agentRequest(builtin.plan, builtin, llm), fetcher), now);
  } catch (error) {
    return {...builtin, steps: [...(builtin.steps || []), {kind: 'agent', status: 'failed', error: error?.code || 'request_failed'}]};
  }
}
