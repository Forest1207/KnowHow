const TEXT_LIMIT = 72000;
const EXCERPT_LIMIT = 4000;
const GAP = '\n[…]\n';

export function sampleIndex(index, count, length) {
  return count === 1 ? 0 : Math.round(index * (length - 1) / (count - 1));
}

// Keep the beginning, middle and end. Never join two noncontiguous quotes into a passage.
function sampleText(text, limit, count = Math.max(3, Math.ceil(limit / EXCERPT_LIMIT))) {
  if (text.length <= limit) return [text];
  if (count % 2 === 0) count++;
  const width = Math.floor((limit - (count - 1) * GAP.length) / count);
  return Array.from({length: count}, (_, index) => {
    let start = sampleIndex(index, count, text.length - width + 1);
    let end = start + width;
    if (/[\uDC00-\uDFFF]/.test(text[start])) start++;
    if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    return text.slice(start, end);
  });
}

// Cap an unusually large decoded page immediately. Joining copies the windows so
// small string slices cannot keep the entire original PDF text in memory.
export function researchPage(page, text) {
  if (text.length <= TEXT_LIMIT) return {page, text};
  const pieces = sampleText(text, TEXT_LIMIT, 3);
  const bounded = pieces.join(GAP);
  let offset = 0;
  const windows = pieces.map(piece => {
    const result = bounded.slice(offset, offset + piece.length);
    offset += piece.length + GAP.length;
    return result;
  });
  return {page, text: bounded, windows};
}

function addExcerpts(passages, page, text) {
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + EXCERPT_LIMIT, text.length);
    if (end < text.length) {
      const boundary = Math.max(text.lastIndexOf('\n', end), text.lastIndexOf(' ', end));
      if (boundary > start + EXCERPT_LIMIT * 0.8) end = boundary;
      if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    const excerpt = text.slice(start, end).trim();
    if (excerpt) passages.push({page, excerpt});
    start = end;
  }
}

// Reserve space for page labels first, then share any unused allowance from shorter pages.
export function researchExcerpt(pageTexts, truncated = false) {
  const rows = pageTexts.filter(p => p.text.trim()).map(p => ({
    page: p.page, windows: p.windows, text: p.text.trim(), label: p.page ? '[第 ' + p.page + ' 页]\n' : ''
  }));
  if (!rows.length) throw Object.assign(Error('文件中没有可提取文字'), {status: 400});
  let available = TEXT_LIMIT - rows.length + 1 - rows.reduce((sum, row) => sum + row.label.length, 0);
  const ordered = [...rows].sort((a, b) => a.text.length - b.text.length);
  for (const [index, row] of ordered.entries()) {
    const limit = Math.floor(available / (rows.length - index));
    if (row.windows || row.text.length > limit) truncated = true;
    const windows = row.windows || [row.text];
    const perWindow = Math.floor((limit - (windows.length - 1) * GAP.length) / windows.length);
    row.pieces = windows.flatMap(text => sampleText(text, perWindow));
    available -= Math.min(limit, row.text.length);
  }
  const passages = [];
  const text = rows.map(row => {
    for (const piece of row.pieces) addExcerpts(passages, row.page, piece);
    return row.label + row.pieces.join(GAP);
  }).join('\n');
  return {text, passages, truncated};
}

export async function researchFileText(bytes, name, extract, pdf) {
  if (pdf) {
    const parsed = await extract(bytes, {maxPages: 60, allowEmptyPages: true, samplePages: true});
    return parsed.passages ? parsed : researchExcerpt(parsed.pageTexts, parsed.truncated);
  }
  let text;
  try {
    text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw Object.assign(Error('文本文件不是 UTF-8 编码'), {status: 400});
  }
  if (/\.html?$/i.test(name)) text = text.replace(/<[^>]+>/g, ' ');
  return researchExcerpt([{page: null, text}]);
}
