import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectPaperContext} from '../../ui/features/reader/paper-context.mjs';

const page = (...lines) => lines.map(str => ({str}));
const citedPages = result => result.segments.map(s => s.page);
function checkBudget({segments}) {
  assert.ok(segments.length <= 96);
  assert.ok(segments.reduce((n, s) => n + s.text.length, 0) <= 72000);
  segments.forEach(({id, text, indices}, i) => {
    assert.equal(id, 'S' + (i + 1));
    assert.ok(text.trim().length && text.length <= 2400);
    assert.ok(text.isWellFormed());
    assert.ok(indices.length);
  });
}

test('paper assistant keeps all readable pages in document order and preserves PDF.js text indices', async () => {
  const source = [page('Title', '   ', 'Abstract'), page('研究', '方法'), page('Results', 'Conclusion')];
  const progress = [];
  const result = await collectPaperContext({
    pageCount: source.length,
    pageData: n => source[n - 1],
    currentPage: 2,
    question: '这篇文章讲什么？',
    onProgress: (n, total) => progress.push([n, total])
  });
  assert.deepEqual(result, {
    totalPages: 3,
    scannedPages: 3,
    partial: false,
    segments: [
      {id: 'S1', page: 1, text: 'Title Abstract', indices: [0, 2]},
      {id: 'S2', page: 2, text: '研究方法', indices: [0, 1]},
      {id: 'S3', page: 3, text: 'Results Conclusion', indices: [0, 1]}
    ]
  });
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3]
  ]);
});

test('very long PDF runs are split safely without inventing additional text-layer indices', async () => {
  const line = 'A'.repeat(2399) + '🔬' + 'B'.repeat(3100);
  const result = await collectPaperContext({pageCount: 1, pageData: () => page('', line)});
  checkBudget(result);
  assert.equal(result.partial, false);
  assert.equal(result.segments.map(s => s.text).join(''), line);
  for (const s of result.segments) assert.deepEqual(s.indices, [1]);
});

test('when a paper exceeds the character budget, a Chinese follow-up reaches late English passages and previous evidence', async () => {
  const result = await collectPaperContext({
    pageCount: 90,
    currentPage: 68,
    preferredPages: [67],
    question: '还有什么局限？',
    history: [{question: 'What affected the Faraday reading?', answer: 'Check the calibration.'}],
    pageData: n =>
      page(
        (n === 72 ? 'Limitations' : n === 70 ? 'Faraday' : n === 81 ? 'Calibration' : 'Other') +
          ' x'.repeat(1100)
      )
  });
  checkBudget(result);
  assert.ok(result.partial);
  const selected = citedPages(result);
  assert.deepEqual(
    selected,
    selected.toSorted((a, b) => a - b)
  );
  for (const n of [1, 67, 68, 70, 72, 81, 90]) assert.ok(selected.includes(n), 'missing page ' + n);
});

test('huge PDFs sample across the paper and preserve explicit pages, active page and prior citations', async () => {
  const read = [];
  const result = await collectPaperContext({
    pageCount: 4000,
    currentPage: 3651,
    preferredPages: [3421],
    question: '第 3120–3122 页与 page 2457 有什么不同？',
    pageData: async n => {
      read.push(n);
      return page('Section ' + n);
    }
  });
  checkBudget(result);
  assert.equal(result.scannedPages, read.length);
  assert.equal(read.length, new Set(read).size);
  assert.ok(read.length <= 144);
  assert.equal(result.totalPages, 4000);
  assert.ok(result.partial);
  for (const n of [1, 2457, 3120, 3121, 3122, 3421, 3651, 4000])
    assert.ok(citedPages(result).includes(n), 'missing page ' + n);
  assert.ok(citedPages(result).some(n => n > 1500 && n < 2200));
});

test('missing and image-only pages never become sources and partial coverage is explicit', async () => {
  const partial = await collectPaperContext({
    pageCount: 3,
    pageData: n => {
      if (n === 1) throw Error('page unavailable');
      return n === 2 ? page(' ') : page('Real passage');
    }
  });
  assert.deepEqual(citedPages(partial), [3]);
  assert.equal(partial.scannedPages, 3);
  assert.ok(partial.partial);
  const blank = await collectPaperContext({pageCount: 2, pageData: () => []});
  assert.ok(blank.partial);
  assert.deepEqual(blank.segments, []);
});

test('cancellation prevents late pages from producing a model context', async () => {
  const controller = new AbortController(),
    read = [];
  await assert.rejects(
    collectPaperContext({
      signal: controller.signal,
      pageCount: 5,
      pageData: n => {
        read.push(n);
        if (n === 2) controller.abort();
        return page('Late');
      }
    }),
    {name: 'AbortError'}
  );
  assert.deepEqual(read, [1, 2]);
});

test('a late relevant passage is not displaced by hundreds of earlier PDF runs', async () => {
  const result = await collectPaperContext({
    pageCount: 120,
    question: 'Which detectors observed the chirp?',
    pageData: n =>
      page('x'.repeat(2400), 'y'.repeat(2400), n === 109 ? 'Both detectors observed the chirp.' : 'Other')
  });
  checkBudget(result);
  assert.ok(result.partial);
  const match = result.segments.find(s => s.text.includes('chirp'));
  assert.equal(match.page, 109);
  assert.deepEqual(match.indices, [2]);
});

test(
  'closing the PDF rejects immediately while the underlying page read is still pending',
  {timeout: 2000},
  async () => {
    const controller = new AbortController();
    const result = collectPaperContext({
      signal: controller.signal,
      pageCount: 2,
      pageData: () => {
        queueMicrotask(() => controller.abort());
        return new Promise(() => {});
      }
    });
    await assert.rejects(result, {name: 'AbortError'});
  }
);
