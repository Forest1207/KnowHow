// Keep PDF coordinates local. Only the selected passages are serialized by the reader.
const maxPages = 144,
  maxSegments = 96,
  maxChars = 72000,
  passageSize = 2400;
const normalize = text =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase();

function mentionedPages(question, total) {
  const pages = new Set();
  const numbers =
    /\b(?:pages?|pp?)\.?\s*(\d+)(?:\s*(?:[-–—]|to)\s*(\d+))?|(\d+)(?:\s*[-–—至到]\s*(\d+))?\s*页/g;
  for (const match of question.matchAll(numbers)) {
    const start = Number(match[1] || match[3]),
      end = Number(match[2] || match[4] || start);
    if (start < 1 || start > total) continue;
    pages.add(start);
    if (end <= total && end > start) pages.add(end);
    for (let n = start + 1; n < Math.min(end, total + 1) && pages.size < 12; n++) pages.add(n);
    if (pages.size >= 12) break;
  }
  return [...pages];
}

function scanPlan(total, pinned) {
  if (total <= maxPages) return Array.from({length: total}, (_, i) => i + 1);
  // Sample the entire book, reserving the pages most likely to contain the answer.
  const pages = new Set([...pinned, 1, 2, total - 1, total]);
  const count = maxPages - pages.size;
  for (let i = 1; i <= count; i++) pages.add(Math.round((i * total) / (count + 1)));
  return [...pages].sort((a, b) => a - b);
}

// Split at PDF text runs when possible. A very long run can cover more than one citation.
function pagePassages(items, page) {
  const passages = [];
  let text = '',
    indices = [],
    size = 0;
  function flush() {
    if (text) passages.push({text, page, indices});
    text = '';
    indices = [];
  }
  for (let i = 0; i < items.length; i++) {
    const value = items[i]?.str?.trim();
    if (!value) continue;
    if (size >= maxChars) {
      flush();
      return {passages, partial: true};
    }
    const space = !!text && !(/\p{Script=Han}$/u.test(text) && /^\p{Script=Han}/u.test(value));
    if (text.length + Number(space) + value.length > passageSize) flush();
    if (space && text) text += ' ';
    for (let start = 0; start < value.length; ) {
      if (size >= maxChars) return {passages, partial: true};
      let end = Math.min(value.length, start + passageSize);
      if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
      text += value.slice(start, end);
      indices.push(i);
      size += end - start;
      start = end;
      if (start < value.length) flush();
    }
  }
  flush();
  return {passages, partial: false};
}

const sections = [
  /摘要|背景|研究问题|研究目的|贡献|创新|\b(?:abstract|introduction|background|contributions?|objectives?)\b/,
  /方法|实验|设计|数据集|样本|如何做|\b(?:method(?:ology|s)?|experiments?|materials|datasets?|participants)\b/,
  /结果|发现|表现|效果|显著性|\b(?:results?|findings|performance|outcomes?)\b/,
  /局限|不足|缺点|偏差|未来|\b(?:limitations?|weaknesses|bias|future work)\b/,
  /结论|讨论|意义|启示|\b(?:conclusions?|discussion|implications?)\b/
];
const common = new Set(
  'a an the and are is do did does what which where why how about this that these those paper article study of in to on for with from please explain'.split(
    ' '
  )
);

function terms(text, limit) {
  const found = new Set();
  for (const match of text.matchAll(/[\p{Script=Han}]+|[\p{L}\d]+/gu)) {
    const word = match[0];
    if (/^\p{Script=Han}/u.test(word)) {
      for (let i = 1; i < word.length && found.size < limit; i++) found.add(word.slice(i - 1, i + 1));
    } else if (!common.has(word) && word.length > 1) found.add(word);
    if (found.size >= limit) break;
  }
  return [...found];
}

function passageRank(question, history) {
  const recent = normalize(
    history
      .slice(-3)
      .reverse()
      .map(turn => turn.question + ' ' + turn.answer)
      .join(' ')
  );
  const direct = terms(question, 32),
    prior = terms(recent, 24);
  const weights = sections.map(pattern => (pattern.test(question) ? 12 : pattern.test(recent) ? 3 : 1));
  return passage => {
    const text = normalize(passage.text);
    let score = 0;
    for (const word of direct) if (text.includes(word)) score += 8;
    for (const word of prior) if (text.includes(word)) score += 1;
    sections.forEach((pattern, i) => {
      if (pattern.test(text)) score += weights[i];
    });
    return score;
  };
}

// Keep a bounded shortlist even if the PDF has hundreds of dense pages.
function passagePool(pinned, totalPages, rank) {
  const candidates = [],
    best = new Map();
  let count = 0,
    first,
    last;
  const byRelevance = (a, b) => b.score - a.score;
  function remember(key, candidate) {
    if (!best.has(key) || candidate.score > best.get(key).score) best.set(key, candidate);
  }
  function add(passage) {
    const candidate = {...passage, score: rank(passage), order: count++};
    first ??= candidate;
    last = candidate;
    if (pinned.includes(candidate.page)) remember(candidate.page, candidate);
    remember('part' + Math.floor(((candidate.page - 1) * 6) / totalPages), candidate);
    candidates.push(candidate);
    if (candidates.length >= 2 * maxSegments) {
      candidates.sort(byRelevance);
      candidates.length = maxSegments;
    }
  }
  function select() {
    const chosen = new Set();
    let chars = 0;
    // Explicit and previous citations survive trimming. Reserve context across the paper too.
    const ranked = [
      ...pinned.map(n => best.get(n)),
      first,
      last,
      ...best.values(),
      ...candidates.sort(byRelevance)
    ];
    for (const candidate of ranked) {
      if (chosen.size === maxSegments) break;
      if (!candidate || chosen.has(candidate) || chars + candidate.text.length > maxChars) continue;
      chosen.add(candidate);
      chars += candidate.text.length;
    }
    const segments = [...chosen]
      .sort((a, b) => a.order - b.order)
      .map(({text, page, indices}, i) => ({id: 'S' + (i + 1), text, page, indices}));
    return {segments, partial: chosen.size < count || !chosen.size};
  }
  return {add, select};
}

// PDF.js text extraction can finish after its reader tab was closed.
async function readPage(pageData, page, signal) {
  if (!signal) return pageData(page);
  let cancel;
  const aborted = new Promise((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, {once: true});
  });
  try {
    return await Promise.race([
      aborted,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return pageData(page);
      })
    ]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function collectPaperContext({
  pageCount,
  pageData,
  currentPage,
  question,
  history = [],
  signal,
  onProgress,
  preferredPages = []
}) {
  const totalPages = Number.isSafeInteger(pageCount) && pageCount > 0 ? pageCount : 0;
  const query = normalize(question);
  const pinned = [
    ...new Set([...mentionedPages(query, totalPages), currentPage, ...preferredPages.slice(0, 5)])
  ].filter(n => Number.isSafeInteger(n) && n >= 1 && n <= totalPages);
  const plan = scanPlan(totalPages, pinned);
  const pool = passagePool(pinned, totalPages, passageRank(query, history));
  let scannedPages = 0,
    partial = plan.length < totalPages;
  signal?.throwIfAborted();
  for (const page of plan) {
    let items;
    try {
      items = await readPage(pageData, page, signal);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      partial = true;
    }
    signal?.throwIfAborted();
    if (Array.isArray(items)) {
      const result = pagePassages(items, page);
      if (result.partial || !result.passages.length) partial = true;
      for (const passage of result.passages) pool.add(passage);
    } else partial = true;
    scannedPages++;
    onProgress?.(scannedPages, plan.length);
    signal?.throwIfAborted();
  }
  const result = pool.select();
  return {segments: result.segments, partial: partial || result.partial, scannedPages, totalPages};
}
