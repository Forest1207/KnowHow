// Journal partitions and metrics. Data is fetched at runtime from public
// ShowJCR mirrors and never bundled in the repository.
const CAS_URL = 'https://cdn.jsdelivr.net/gh/hitfyd/ShowJCR@master/%E4%B8%AD%E7%A7%91%E9%99%A2%E5%88%86%E5%8C%BA%E8%A1%A8%E5%8F%8AJCR%E5%8E%9F%E5%A7%8B%E6%95%B0%E6%8D%AE%E6%96%87%E4%BB%B6/FQBJCR2025-UTF8.csv';
const JCR_URL = 'https://cdn.jsdelivr.net/gh/hitfyd/ShowJCR@master/%E4%B8%AD%E7%A7%91%E9%99%A2%E5%88%86%E5%8C%BA%E8%A1%A8%E5%8F%8AJCR%E5%8E%9F%E5%A7%8B%E6%95%B0%E6%8D%AE%E6%96%87%E4%BB%B6/JCR2025-UTF8.csv';
const MAX_CSV = 12 * 1024 * 1024;
const TTL = 24 * 60 * 60 * 1000;
let cache = null, cachedAt = 0;
const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const normIssn = value => { const v = text(value).toUpperCase().replace(/[^0-9X]/g, ''); return v.length === 8 ? v.slice(0, 4) + '-' + v.slice(4) : ''; };
const normTitle = value => text(value).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
const bool = value => /^(?:是|yes|true|1)$/i.test(text(value));

function parseCsv(source) {
 const rows = [], row = []; let field = '', quoted = false;
 for (let i = 0; i < source.length; i++) {
  const char = source[i];
  if (quoted) {
   if (char === '"') { if (source[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
   else field += char;
  } else if (char === '"') quoted = true;
  else if (char === ',') { row.push(field); field = ''; }
  else if (char === '\n') { row.push(field); rows.push(row.splice(0)); field = ''; }
  else if (char !== '\r') field += char;
 }
 if (field || row.length) { row.push(field); rows.push(row); }
 return rows;
}

async function fetchCsv(url, {fetchImpl = fetch, timeoutMs = 15000} = {}) {
 let response;
 try { response = await fetchImpl(url, {signal: AbortSignal.timeout(timeoutMs)}); } catch { return null; }
 if (!response.ok) return null;
 let body;
 try { body = await response.text(); } catch { return null; }
 if (!body || body.length > MAX_CSV) return null;
 return body.replace(/^\uFEFF/, '');
}

function headerIndexes(header, patterns) {
 const normalized = header.map(value => text(value).toLowerCase());
 const find = pattern => normalized.findIndex(value => pattern(value));
 return {
  journal: find(value => value === 'journal' || value.includes('期刊名称')),
  issn: find(value => value.includes('issn/eissn')),
  issn1: find(value => value === 'issn'),
  issn2: find(value => value === 'eissn'),
  major: find(value => value === '大类'),
  majorTier: find(value => value === '大类分区'),
  top: find(value => value === 'top'),
  year: find(value => value === '年份'),
  impact: find(value => /^if\s*\(/.test(value)),
  quartile: find(value => value.includes('if quartile'))
 };
}

function addIssns(map, value, record) {
 for (const part of String(value || '').split(/[\/,;]/)) {
  const issn = normIssn(part);
  if (issn && !map.has(issn)) map.set(issn, record);
 }
}

function buildCas(csv) {
 const rows = parseCsv(csv), header = rows.shift() || [], idx = headerIndexes(header, {});
 const map = new Map(), titles = new Map(), year = text(rows.find(row => row[idx.year])?.[idx.year]) || '2025';
 for (const row of rows) {
  const journal = text(row[idx.journal]);
  if (!journal) continue;
  const tierMatch = /^\s*([1-4])\b/.exec(text(row[idx.majorTier])), tier = tierMatch ? Number(tierMatch[1]) : null;
  if (!tier) continue;
  const record = {tier, major: text(row[idx.major]), top: bool(row[idx.top]), year, journal};
  addIssns(map, row[idx.issn], record);
  const key = normTitle(journal);
  if (key && !titles.has(key)) titles.set(key, record);
 }
 return {map, titles, year};
}

function buildJcr(csv) {
 const rows = parseCsv(csv), header = rows.shift() || [], idx = headerIndexes(header, {});
 const map = new Map(), titles = new Map(), year = (text(header[idx.impact]).match(/\d{4}/) || ['2025'])[0];
 for (const row of rows) {
  const journal = text(row[idx.journal]);
  if (!journal) continue;
  const impactFactor = Number(text(row[idx.impact]).replace(/,/g, ''));
  const quartile = text(row[idx.quartile]).toUpperCase().match(/Q[1-4]/)?.[0] || '';
  if (!Number.isFinite(impactFactor) && !quartile) continue;
  const record = {impactFactor: Number.isFinite(impactFactor) ? impactFactor : null, quartile, year, journal};
  addIssns(map, row[idx.issn1], record); addIssns(map, row[idx.issn2], record);
  const key = normTitle(journal);
  if (key && !titles.has(key)) titles.set(key, record);
 }
 return {map, titles, year};
}

export async function loadJournalRank({fetchImpl = fetch, timeoutMs = 15000, refresh = false} = {}) {
 if (!refresh && cache && Date.now() - cachedAt < TTL) return cache;
 const [casCsv, jcrCsv] = await Promise.all([fetchCsv(CAS_URL, {fetchImpl, timeoutMs}), fetchCsv(JCR_URL, {fetchImpl, timeoutMs})]);
 if (!casCsv && !jcrCsv) return null;
 const next = {cas: casCsv ? buildCas(casCsv) : null, jcr: jcrCsv ? buildJcr(jcrCsv) : null, fetchedAt: new Date().toISOString()};
 cache = next; cachedAt = Date.now(); return next;
}

export function lookupJournalRank(data, issns = [], title = '') {
 if (!data) return null;
 const keys = [...new Set((Array.isArray(issns) ? issns : [issns]).map(normIssn).filter(Boolean))];
 const titleKey = normTitle(title);
 const find = part => {
  if (!part) return null;
  for (const key of keys) if (part.map.has(key)) return part.map.get(key);
  return titleKey && part.titles.has(titleKey) ? part.titles.get(titleKey) : null;
 };
 const cas = find(data.cas), jcr = find(data.jcr);
 if (!cas && !jcr) return null;
 return {
  cas: cas ? {tier: cas.tier, major: cas.major, top: cas.top, year: cas.year} : null,
  jcr: jcr ? {impactFactor: jcr.impactFactor, quartile: jcr.quartile, year: jcr.year} : null,
  source: 'ShowJCR mirrors'
 };
}

export async function findJournalRank(issns, title, options) {
 return lookupJournalRank(await loadJournalRank(options), issns, title);
}
