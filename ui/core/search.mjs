/**
 * Pure text normalization, search matching, and snippet extraction helpers.
 */

export const foldSearch = value => String(value ?? '').normalize('NFKC').toLowerCase();

export function searchTerms(value) {
  return String(value || '').normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesSearchTerms(terms, ...fields) {
  if (!terms.length) return true;
  const text = fields.flat().filter(value => typeof value === 'string').join(' ').normalize('NFKC').toLowerCase();
  return terms.every(term => text.includes(term));
}

export function librarySearchFields(item) {
  return [
    item.journal,
    item.date,
    item.type,
    item.doi,
    item.url,
    item.version,
    item.abstract,
    item.note,
    item.pmid,
    item.pmcid,
    item.isbn,
    item.arxiv,
    item.issns || [],
    item.tags || [],
  ].flat();
}

export function libraryItemMatches(item, terms) {
  return matchesSearchTerms(terms, item.title, item.authors, librarySearchFields(item));
}

export function searchHitRanges(value, terms) {
  const original = String(value ?? '');
  if (!original || !terms?.length) return [];
  const keys = [...new Set(terms.map(foldSearch).filter(Boolean))].slice(0, 32);
  const folded = foldSearch(original);
  const hits = [];
  for (const term of keys) {
    let i = 0;
    let count = 0;
    while (count < 40 && (i = folded.indexOf(term, i)) >= 0) {
      hits.push([i, i + term.length]);
      i += term.length;
      count++;
    }
  }
  if (!hits.length) return [];
  let offsets = null;
  if (folded.length !== original.length) {
    offsets = [];
    let start = 0;
    const pieces = typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(original), x => x.segment)
      : original.match(/\P{M}\p{M}*|\p{M}+/gu) || [];
    for (const part of pieces) {
      const end = start + part.length;
      for (let n = foldSearch(part).length; n > 0; n--) offsets.push([start, end]);
      start = end;
    }
    if (offsets.length !== folded.length) return [];
  }
  const out = [];
  for (let [start, end] of hits.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    if (offsets) {
      start = offsets[start][0];
      end = offsets[end - 1][1];
    }
    const last = out.at(-1);
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else if (out.length < 48) out.push([start, end]);
  }
  return out;
}

export function oneSearchPhrase(value) {
  const term = foldSearch(value).trim();
  return term ? [term] : [];
}

export function searchHitSnippet(terms, ...fields) {
  if (!terms?.length) return '';
  for (const field of fields.flat()) {
    if (typeof field !== 'string' || !field) continue;
    const text = field.replace(/\s+/g, ' ').trim();
    const range = searchHitRanges(text, terms)[0];
    if (!range) continue;
    const start = Math.max(0, range[0] - 12);
    const end = Math.min(text.length, Math.max(range[1] + 24, start + 78));
    return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }
  return '';
}

export function hiddenSearchTerms(terms, ...visible) {
  return terms.filter(term => !visible.some(value => foldSearch(value).slice(0, 36).includes(term)));
}

const EVIDENCE_STOPWORDS = /^(?:a|an|the|of|in|on|to|for|and|or|is|it|are|was|were|do|does|did|how|what|which|can|paper|papers|study|studies|find|search|research|请|帮我|论文|文献|搜索|查找)$/i;

export function evidenceSearchTerms(question, matched = [], keywords = []) {
  const words = foldSearch(question)
    .replace(/[，。；、！？“”‘’、]/g, ' ')
    .match(/[\p{L}\p{N}][\p{L}\p{N}.+_\/-]*/gu) || [];
  const terms = typeof Intl.Segmenter === 'function' && /[\p{Script=Han}]/u.test(String(question ?? ''))
    ? Array.from(new Intl.Segmenter('zh', { granularity: 'word' }).segment(String(question ?? '')))
      .filter(t => t.isWordLike)
      .map(t => t.segment)
    : [];
  return [...new Set([...matched, ...keywords, ...words, ...terms].filter(v => typeof v === 'string' && v.length >= 2 && !EVIDENCE_STOPWORDS.test(v)))].slice(0, 32);
}
