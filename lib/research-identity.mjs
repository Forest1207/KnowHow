// Canonical publication identity shared by search, enrichment and citation binding.
export const openAlexId = value => /^(?:https:\/\/openalex\.org\/)?(W\d+)\/?$/i.exec(String(value || '').trim())?.[1]?.toUpperCase() || null;
const yearOf = v => { const match = /\b(1[6-9]\d{2}|20\d{2}|2100)\b/.exec(String(v || '')); return match ? Number(match[1]) : null; };
export function normalizeResearchDOI(value) {
  let d = String(value || '').trim().replace(/^doi:\s*/i, '');
  if (/^https?:\/\//i.test(d)) {
    try {
      const link = new URL(d);
      if (!['doi.org', 'dx.doi.org'].includes(link.hostname.toLowerCase()) || link.username || link.password) return null;
      d = link.pathname.slice(1);
    } catch { return null; }
  }
  // URL query/fragment metadata is not part of a DOI. Bare DOI punctuation is.
  try { d = decodeURIComponent(d); } catch { return null; }
  d = d.toLowerCase();
  return /^10\.\d{4,9}\/[^\s<>"{}]+$/.test(d) && d.length <= 500 ? d : null;
}
export const researchTitleKey = r => (r.year || yearOf(r.date)) && r.title ? r.title.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '') + ':' + (r.year || yearOf(r.date)) : null;
const VERSION_IDENTIFIERS = ['doi', 'pmid', 'pmcid', 'arxiv'];
export function researchIdentity(record) {
  const pmid = String(record.pmid || ''), pmcid = String(record.pmcid || '').toUpperCase();
  const rawArxiv = String(record.arxiv || '').toLowerCase();
  const arxiv = rawArxiv.replace(/v\d+$/, '');
  return {doi: normalizeResearchDOI(record.doi), pmid: /^\d{1,12}$/.test(pmid) ? pmid : null,
    pmcid: /^PMC\d+$/.test(pmcid) ? pmcid : null,
    arxiv: /^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})$/.test(arxiv) ? arxiv : null, openalex: openAlexId(record.openalex)};
}
// Keep researchIdentity's serialized signature stable for saved native answers.
// Matching/import need the explicit version in addition to that legacy shape.
export function researchVersionIdentity(record) {
  const identity = researchIdentity(record), version = /v(\d+)$/i.exec(String(record.arxiv || ''))?.[1];
  return {...identity, ...(identity.arxiv && version ? {arxivVersion: version} : {})};
}
export function compatibleResearchIdentity(a, b) {
  const left = researchVersionIdentity(a), right = researchVersionIdentity(b);
  return ![...VERSION_IDENTIFIERS, 'arxivVersion'].some(k => left[k] && right[k] && left[k] !== right[k]);
}
export function sharedResearchIdentity(a, b) {
  const left = researchIdentity(a), right = researchIdentity(b);
  return [...VERSION_IDENTIFIERS, 'openalex'].some(k => left[k] && left[k] === right[k]);
}
export function matchesResearchPublication(a, b) {
  if (!compatibleResearchIdentity(a, b)) return false;
  if (sharedResearchIdentity(a, b)) return true;
  if (a.dedupAmbiguous || b.dedupAmbiguous) return false;
  // A title is not proof that a DOI and an unrelated PMID describe the same version.
  const left = researchIdentity(a), right = researchIdentity(b);
  if (VERSION_IDENTIFIERS.some(k => left[k]) && VERSION_IDENTIFIERS.some(k => right[k])) return false;
  return Boolean(researchTitleKey(a) && researchTitleKey(a) === researchTitleKey(b));
}

// A compact deterministic discriminator, not a cryptographic/security token.
// Two independent 32-bit lanes avoid truncating long publication identifiers.
const identityDigest = value => {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ value.charCodeAt(i), 0x85ebca6b);
  }
  return [a, b].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
};

// Keep established IDs when unique. Conflicting records can share a DOI/title,
// so those groups need separate keys before citations or sessions index them.
export function assignResearchIds(records) {
  const groups = new Map();
  for (const r of records) {
    const group = groups.get(r.id) || [];
    group.push(r); groups.set(r.id, group);
  }
  const occupied = new Set(groups.keys());
  return records.map(r => {
    if (groups.get(r.id).length === 1) return r;
    const identity = researchVersionIdentity(r);
    const discriminator = Object.entries(identity).filter(([, value]) => value).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
    const base = `research:identity:${identityDigest(JSON.stringify([r.id, discriminator || [r.title, r.date, r.source]]))}`;
    // Identical identifier-less records without dates cannot safely be merged.
    const peers = groups.get(r.id).filter(other => JSON.stringify(researchVersionIdentity(other)) === JSON.stringify(identity)
      && (discriminator || JSON.stringify([other.title, other.date, other.source]) === JSON.stringify([r.title, r.date, r.source])));
    let id = peers.length > 1 ? `${base}:record:${peers.indexOf(r) + 1}` : base;
    let suffix = 1;
    while (occupied.has(id)) id = `${base}:record:${suffix++}`;
    occupied.add(id);
    return {...r, id};
  });
}
