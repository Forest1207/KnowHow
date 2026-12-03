import test from 'node:test';
import assert from 'node:assert/strict';
import {
  searchTerms,
  matchesSearchTerms,
  libraryItemMatches,
  searchHitRanges,
  searchHitSnippet,
  hiddenSearchTerms,
  evidenceSearchTerms,
} from './search.mjs';

test('searchTerms normalizes NFKC and splits whitespace', () => {
  assert.deepEqual(searchTerms('  Ｒｅａｃｔ   Hooks  '), ['react', 'hooks']);
  assert.deepEqual(searchTerms(''), []);
});

test('libraryItemMatches checks title, authors, and metadata fields', () => {
  const item = {
    title: 'Attention Is All You Need',
    authors: 'Vaswani et al.',
    journal: 'NeurIPS',
    tags: ['transformer', 'nlp'],
  };
  assert.equal(libraryItemMatches(item, ['attention', 'neurips']), true);
  assert.equal(libraryItemMatches(item, ['transformer', 'nlp']), true);
  assert.equal(libraryItemMatches(item, ['diffusion']), false);
});

test('searchHitRanges merges overlapping ranges and handles NFKC folding', () => {
  assert.deepEqual(searchHitRanges('Hello World', ['hello', 'lo wo']), [[0, 8]]);
  assert.deepEqual(searchHitRanges('ＡＢＣ test', ['abc']), [[0, 3]]);
});

test('searchHitSnippet extracts bounded context around first match', () => {
  const snippet = searchHitSnippet(['evidence'], 'Unrelated prefix text. Here is the key evidence in the abstract that should appear.');
  assert.ok(snippet.includes('evidence'));
});

test('hiddenSearchTerms filters terms already visible in prefix', () => {
  assert.deepEqual(hiddenSearchTerms(['alpha', 'beta'], 'Alpha study'), ['beta']);
});

test('evidenceSearchTerms filters stopwords and preserves matched keywords', () => {
  const terms = evidenceSearchTerms('请帮我查找 transformer paper 的研究', ['attention']);
  assert.ok(terms.includes('attention'));
  assert.ok(terms.includes('transformer'));
  assert.ok(!terms.includes('paper'));
});
