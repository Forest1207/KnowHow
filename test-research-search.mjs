import test from 'node:test';
import assert from 'node:assert/strict';
import {planResearch, runResearchSearch, normalizeResearchDOI} from './lib/research-search.mjs';
const response = data => new Response(JSON.stringify(data));
const epmc = records => response({hitCount: records.length, resultList: {result: records}});
const crossref = records => response({message: {'total-results': records.length, items: records}});
const plan = overrides => planResearch({question: 'Health question', blocks: [['example', 'sample'], ['trial']], ...overrides});

test('plans are deterministic, editable, bounded and round-trip', () => {
  const p = plan(); assert.deepEqual(planResearch(p), p);
  assert.match(p.queries.pubmed, /OR/); assert.match(p.queries.europepmc, /AND/);
  assert.throws(() => planResearch({question: '中文问题'}), /英文/);
  for (const input of [{blocks: [[]]}, {blocks: [['x']], perSource: 21}, {blocks: [['x']], limit: 61}, {blocks: [['x']], sources: ['bad']}, {blocks: [['x']], yearFrom: 2025, yearTo: 2020}]) assert.throws(() => planResearch(input));
  assert.equal(planResearch({question: '中文问题', keywords: 'example, trial'}).method, 'deterministic_keywords');
});
test('literal quoting and DOI URL normalization cannot inject query syntax', () => {
  const p = plan({blocks: [['a" OR * \\ b']]});
  assert.equal(p.queries.pubmed, '("a OR * b"[Title/Abstract])');
  assert.equal(normalizeResearchDOI('https://doi.org/10.1234/AbC%2Fdef'), '10.1234/abc/def');
  assert.equal(normalizeResearchDOI('javascript:alert(1)'), null);
  assert.equal(normalizeResearchDOI('10.1234/%ZZ'), null);
});
test('independent sources merge exact DOI/PMID and abstract without fake Article evidence', async () => {
  const calls = [];
  const fetchText = async u => {
    calls.push(u.href);
    if (u.pathname.endsWith('esearch.fcgi')) return response({esearchresult: {count: '200', idlist: ['123']}});
    if (u.pathname.endsWith('esummary.fcgi')) return response({result: {123: {title: 'Example trial', pubdate: '2020 Jan', authors: [{name: 'A'}], pubtype: ['Journal Article'], articleids: [{idtype: 'doi', value: '10.1234/X'}]}}});
    return epmc([{id: '123', source: 'MED', doi: 'https://doi.org/10.1234/x', title: 'Example trial', pubYear: '2020', abstractText: 'Actual source abstract', pubTypeList: {pubType: ['Review']}}]);
  };
  const result = await runResearchSearch(plan(), {fetchText, crossrefFetch: async () => crossref([{DOI: '10.1234/x', title: ['Example trial'], type: 'journal-article'}])});
  assert.equal(calls.length, 3); assert.equal(result.sources.length, 3); assert.equal(result.sources[0].truncated, true);
  assert.equal(result.candidates.length, 1);
  const c = result.candidates[0]; assert.equal(c.type, 'review'); assert.equal(c.abstract, 'Actual source abstract'); assert.equal(c.sourceRecords.length, 3); assert.equal(c.doi, '10.1234/x'); assert.equal(c.pmid, '123');
  assert.equal(c.confidence, undefined); assert.match(c.rank.basis, /not_scientific_confidence/);
});
test('failed source is not an empty success, missing metadata remain null', async () => {
  const r = await runResearchSearch(plan(), {fetchText: async u => {if (u.hostname.includes('ncbi')) throw new Error('private implementation detail'); return epmc([]);}, crossrefFetch: async () => crossref([{title: ['Unrelated'], DOI: '10.1234/y', type: 'journal-article'}])});
  assert.equal(r.sources[0].status, 'failed'); assert.equal(r.sources[0].total, null); assert.equal(r.sources[0].error, 'network_error');
  assert.equal(r.sources[1].status, 'ok'); assert.equal(r.sources[1].total, 0);
  const c = r.candidates[0]; assert.equal(c.abstract, null); assert.equal(c.abstractStatus, 'missing'); assert.equal(c.type, 'unknown'); assert.equal(c.rank.score, 0); assert.equal(c.year, null);
});
test('title/year fallback deduplicates but conflicting DOI remains distinct', async () => {
  const r = await runResearchSearch(plan({sources: ['crossref']}), {crossrefFetch: async () => crossref([
    {title: ['Example trial!'], published: {'date-parts': [[2020]]}},
    {title: ['Example trial'], DOI: '10.1234/a', published: {'date-parts': [[2020]]}},
    {title: ['Example trial'], DOI: '10.1234/b', published: {'date-parts': [[2020]]}},
  ])});
  assert.equal(r.candidates.length, 2);
});
test('response caps, malformed responses, HTTP errors and timeouts are isolated', async () => {
  for (const [fetcher, error] of [
    [async () => new Response('x'.repeat(2 * 1024 * 1024 + 1)), 'response_too_large'],
    [async () => response({message: {}}), 'invalid_response'],
    [async () => new Response('', {status: 429}), 'rate_limited'],
    [async () => new Promise(() => {}), 'request_timeout'],
  ]) {
    const r = await runResearchSearch(plan({sources: ['crossref']}), {crossrefFetch: fetcher, timeoutMs: 30});
    assert.equal(r.sources[0].error, error); assert.deepEqual(r.candidates, []);
  }
});
test('only first page requested, candidate limit does not misrepresent totals', async () => {
  let calls = 0;
  const r = await runResearchSearch(plan({sources: ['europepmc'], limit: 1}), {fetchText: async () => { calls++; return response({hitCount: 1000, nextCursorMark: 'next', resultList: {result: [{title: 'Example 1', id: '1', source: 'MED'}, {title: 'Example 2', id: '2', source: 'MED'}]}}); }});
  assert.equal(calls, 1); assert.equal(r.sources[0].total, 1000); assert.equal(r.sources[0].cursor, 'next'); assert.equal(r.candidates.length, 1); assert.equal(r.uniqueRetrieved, 2); assert.equal(r.truncated, true);
});
test('malformed upstream record and field shapes are invalid responses, not coerced metadata', async () => {
  for (const record of [null, 'bad', {title: [{}]}, {title: 'wrong-array-shape'}, {title: ['Example'], author: {}}, {title: ['Example'], author: [{given: {}}]}, {title: ['Example'], abstract: {}}, {title: ['Example'], 'container-title': [{}]}]) {
    const r = await runResearchSearch(plan({sources: ['crossref']}), {crossrefFetch: async () => crossref([record])});
    assert.equal(r.sources[0].error, 'invalid_response'); assert.deepEqual(r.candidates, []);
  }
  const r = await runResearchSearch(plan({sources: ['europepmc']}), {fetchText: async () => epmc([{title: 'Example', authorList: {author: {}}}])});
  assert.equal(r.sources[0].error, 'invalid_response');
});
test('Crossref dates retain precision while padding month and day', async () => {
  for (const [parts, date] of [[[2024], '2024'], [[2024, 2], '2024-02'], [[2024, 2, 9], '2024-02-09']]) {
    const r = await runResearchSearch(plan({sources: ['crossref']}), {crossrefFetch: async () => crossref([{title: ['Example'], published: {'date-parts': [parts]}}])});
    assert.equal(r.candidates[0].date, date);
  }
  for (const parts of [[2023, 2, 29], [2024, 13], ['2024'], [2024, 1, 0]]) {
    const r = await runResearchSearch(plan({sources: ['crossref']}), {crossrefFetch: async () => crossref([{title: ['Example'], published: {'date-parts': [parts]}}])});
    assert.equal(r.sources[0].error, 'invalid_response');
  }
});
test('same PMID with conflicting DOI remains separate and source identifier pairs survive', async () => {
  const r = await runResearchSearch(plan({sources: ['europepmc']}), {fetchText: async () => epmc([
    {title: 'Example trial', id: '123', source: 'MED', doi: '10.1234/a', pubYear: '2020'},
    {title: 'Example trial', id: '123', source: 'MED', doi: '10.1234/b', pubYear: '2020'},
  ])});
  assert.equal(r.candidates.length, 2);
  assert.deepEqual(r.candidates.map(c => [c.doi, c.pmid]), [['10.1234/a', '123'], ['10.1234/b', '123']]);
  for (const c of r.candidates) assert.deepEqual([c.sourceRecords[0].doi, c.sourceRecords[0].pmid], [c.doi, c.pmid]);
});
test('identifier-less title/year match cannot bridge conflicting DOI clusters', async () => {
  const r = await runResearchSearch(plan({sources: ['crossref']}), {crossrefFetch: async () => crossref([
    {title: ['Example trial'], DOI: '10.1234/a', published: {'date-parts': [[2020]]}},
    {title: ['Example trial'], DOI: '10.1234/b', published: {'date-parts': [[2020]]}},
    {title: ['Example trial'], published: {'date-parts': [[2020]]}},
    {title: ['Example trial'], DOI: '10.1234/a', published: {'date-parts': [[2020]]}},
  ])});
  assert.equal(r.candidates.length, 3);
  assert.deepEqual(new Set(r.candidates.map(c => c.doi)), new Set(['10.1234/a', '10.1234/b', null]));
});
test('scientific less-than comparisons and allele notation survive bibliographic tag stripping', async () => {
  const scientific = 'peripheral blood (p < 0.05). A single nucleotide polymorphism (SNP) c.2073A>G was found in the HPSE2 gene; p<0.01 and x < y > z.';
  const formatted = '<jats:abstract><jats:p id="a1">' + scientific + '</jats:p><p><italic>Expression</italic> <sup>2</sup><br/> measured.</p></jats:abstract>';
  const r = await runResearchSearch(plan({sources: ['crossref', 'europepmc']}), {
    crossrefFetch: async () => crossref([{DOI: '10.1007/s13353-012-0119-8', title: ['Expression'], abstract: formatted}]),
    fetchText: async () => epmc([{id: '23109057', source: 'MED', title: 'Expression independent record', abstractText: scientific}]),
  });
  assert.equal(r.sources.every(s => s.status === 'ok'), true);
  const c = r.candidates.find(c => c.doi);
  assert.equal(c.abstract, scientific + ' Expression 2 measured.');
  assert.equal(c.sourceRecords[0].abstract, c.abstract);
  assert.equal(r.candidates.find(c => c.pmid).abstract, scientific);
});
