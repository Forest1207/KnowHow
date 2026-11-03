import test from 'node:test';
import assert from 'node:assert/strict';
import {runCrossrefSearch, validateCrossrefCheckpoint, crossrefRequestURL} from './lib/crossref.mjs';

const NOW = Date.parse('2026-10-15T09:00:00Z');
const work = (id, extras = {}) => ({DOI: `10.1234/${id}`, title: [`Paper ${id}`], ...extras});
const ok = (items, cursor = 'next', total = 999999) => new Response(JSON.stringify({message: {items, 'next-cursor': cursor, 'total-results': total}}), {headers: {'content-type': 'application/json'}});
const input = {query: 'graph learning', fromDate: '2026-07-01', now: () => NOW, rows: 2};
function mock(responses, urls = []) {
  return async url => {
    urls.push(new URL(url));
    assert.ok(responses.length, 'unexpected additional request');
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  };
}
const partial = async () => (await runCrossrefSearch({...input, maxPages: 1, fetchImpl: mock([ok([work(1), work(2)], 'opaque+/=')])})).checkpoint;

test('initial keyword search ranks by relevance and freezes publication/index bounds', async () => {
  const urls = [];
  const result = await runCrossrefSearch({...input, fetchImpl: mock([ok([work(1)])], urls)});
  assert.equal(urls[0].searchParams.get('sort'), 'score');
  assert.equal(result.checkpoint.ranking, 'relevance');
  assert.equal(urls[0].searchParams.get('order'), 'desc');
  assert.equal(urls[0].searchParams.get('cursor'), '*');
  assert.match(urls[0].searchParams.get('filter'), /from-index-date:1970-01-01T00:00:00,until-index-date:2026-10-15T09:00:00$/);
  assert.equal(result.complete, true);
  assert.equal(result.checkpoint.watermark, '2026-10-15T09:00:00.000Z');
  assert.equal(result.checkpoint.unique, 1);
  validateCrossrefCheckpoint(result.checkpoint);
});

test('default initial publication range is 90 days and stays fixed on continuation', async () => {
  const first = await runCrossrefSearch({query: 'test', now: () => NOW, maxPages: 1, rows: 2, fetchImpl: mock([ok([work(1), work(2)])])});
  assert.equal(first.checkpoint.fromDate, '2026-07-17');
  const next = await runCrossrefSearch({query: 'test', now: () => NOW + 1000, checkpoint: first.checkpoint, fetchImpl: mock([ok([])])});
  assert.equal(next.reset, false);
  assert.equal(next.checkpoint.fromDate, '2026-07-17');
});

test('full pages never advance watermark, even when total-results says done', async () => {
  const result = await runCrossrefSearch({...input, maxPages: 1, fetchImpl: mock([ok([work(1), work(2)], 'a', 2)])});
  assert.equal(result.complete, false);
  assert.equal(result.checkpoint.watermark, null);
  assert.equal(result.checkpoint.pages, 1);
  assert.equal(result.checkpoint.pending[0].cursor, 'a');
});

test('continuation uses opaque cursor and original fixed upper bounds', async () => {
  const checkpoint = await partial();
  const urls = [];
  const result = await runCrossrefSearch({...input, now: () => NOW + 10000, checkpoint, fetchImpl: mock([ok([work(3)])], urls)});
  assert.equal(urls[0].searchParams.get('cursor'), 'opaque+/=');
  assert.equal(urls[0].searchParams.get('sort'), 'score');
  assert.equal(urls[0].searchParams.get('order'), 'desc');
  assert.match(urls[0].searchParams.get('filter'), /until-index-date:2026-10-15T09:00:00$/);
  assert.equal(result.checkpoint.fetched, 3);
  assert.equal(result.checkpoint.unique, 3);
  assert.equal(result.checkpoint.watermark, checkpoint.windowUntil);
});

test('exact multiple requires empty page; same cursor token is legitimate', async () => {
  const result = await runCrossrefSearch({...input, fetchImpl: mock([ok([work(1), work(2)], 'same'), ok([work(3), work(4)], 'same'), ok([])])});
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 4);
  assert.equal(result.checkpoint.pages, 3);
});

test('next incremental run overlaps by two days and sorts indexed ascending', async () => {
  const initial = await runCrossrefSearch({...input, fetchImpl: mock([ok([])])});
  const urls = [];
  const result = await runCrossrefSearch({...input, checkpoint: initial.checkpoint, now: () => NOW + 86400000, fetchImpl: mock([ok([])], urls)});
  assert.equal(result.checkpoint.mode, 'incremental');
  assert.equal(result.checkpoint.ranking, undefined);
  assert.equal(urls[0].searchParams.get('sort'), 'indexed');
  assert.equal(urls[0].searchParams.get('order'), 'asc');
  assert.match(urls[0].searchParams.get('filter'), /from-index-date:2026-10-13T09:00:00/);
  assert.equal(result.checkpoint.watermark, '2026-10-16T09:00:00.000Z');
});

test('query or date edits reset old cursor and watermark, whitespace-only edits do not', async () => {
  const checkpoint = await partial();
  for (const edit of [{query: 'other topic'}, {fromDate: '2026-08-01'}]) {
    const result = await runCrossrefSearch({...input, ...edit, checkpoint, maxPages: 1, fetchImpl: mock([ok([work(3), work(4)])])});
    assert.equal(result.reset, true);
    assert.equal(result.checkpoint.watermark, null);
    assert.equal(result.checkpoint.unique, 2);
  }
  const result = await runCrossrefSearch({...input, query: ' graph   learning ', checkpoint, fetchImpl: mock([ok([])])});
  assert.equal(result.reset, false);
});

test('DOIs are normalized and deduplicated within and across pages', async () => {
  const first = await runCrossrefSearch({...input, maxPages: 1, fetchImpl: mock([ok([work('ABC'), work('abc', {DOI: 'https://doi.org/10.1234/abc'})])])});
  assert.equal(first.items.length, 1);
  assert.equal(first.checkpoint.unique, 1);
  const next = await runCrossrefSearch({...input, checkpoint: first.checkpoint, fetchImpl: mock([ok([work('abc'), work('new')]), ok([])])});
  assert.equal(next.items.length, 1);
  assert.equal(next.checkpoint.unique, 2);
  assert.equal(next.checkpoint.fetched, 4);
});

test('network failure after a successful page preserves resumable progress', async () => {
  const result = await runCrossrefSearch({...input, fetchImpl: mock([ok([work(1), work(2)], 'resume'), new Error('network')])});
  assert.equal(result.error.code, 'request_failed');
  assert.equal(result.items.length, 2);
  assert.equal(result.checkpoint.pending[0].cursor, 'resume');
  assert.equal(result.checkpoint.watermark, null);
  assert.equal(result.checkpoint.pages, 1);
});

test('429 persists Retry-After and makes no request until due', async () => {
  const first = await runCrossrefSearch({...input, fetchImpl: mock([new Response('', {status: 429, headers: {'retry-after': '120'}})])});
  assert.equal(first.error.code, 'http_429');
  assert.equal(first.checkpoint.retryAt, '2026-10-15T09:02:01.000Z');
  const later = await runCrossrefSearch({...input, checkpoint: first.checkpoint, now: () => NOW + 1000, fetchImpl: () => assert.fail('backoff must not fetch')});
  assert.equal(later.error.code, 'backoff');
});

test('503 HTTP-date Retry-After is honored', async () => {
  const result = await runCrossrefSearch({...input, fetchImpl: mock([new Response('', {status: 503, headers: {'retry-after': 'Thu, 15 Oct 2026 09:03:00 GMT'}})])});
  assert.equal(result.checkpoint.retryAt, '2026-10-15T09:03:01.000Z');
});

test('expired saved cursor splits its fixed window rather than repeating first page forever', async () => {
  const checkpoint = await partial();
  const urls = [];
  const result = await runCrossrefSearch({...input, checkpoint, now: () => NOW + 300000, maxPages: 1, fetchImpl: mock([ok([work(2), work(3)])], urls)});
  assert.equal(result.complete, false);
  assert.equal(result.checkpoint.restarts, 1);
  assert.equal(result.checkpoint.pending.length, 2);
  assert.equal(urls[0].searchParams.get('cursor'), '*');
  assert.notEqual(result.checkpoint.pending[0].from, checkpoint.windowFrom);
  assert.equal(result.checkpoint.windowUntil, checkpoint.windowUntil);
  assert.equal(result.checkpoint.watermark, null);
  assert.equal(result.items.length, 1);
  validateCrossrefCheckpoint(result.checkpoint);
});

test('server-reported expired cursor also splits, but generic 400 does not', async () => {
  const checkpoint = await partial();
  const result = await runCrossrefSearch({...input, checkpoint, maxPages: 1, fetchImpl: mock([new Response('cursor expired', {status: 400})])});
  assert.equal(result.checkpoint.restarts, 1);
  assert.equal(result.error, null);
  const bad = await runCrossrefSearch({...input, checkpoint, fetchImpl: mock([new Response('invalid query', {status: 400})])});
  assert.equal(bad.error.code, 'http_400');
  assert.equal(bad.checkpoint.restarts, 0);
});

test('all split partitions must exhaust before advancing watermark', async () => {
  const checkpoint = await partial();
  const result = await runCrossrefSearch({...input, checkpoint, now: () => NOW + 300000, fetchImpl: mock([ok([]), ok([])])});
  assert.equal(result.complete, true);
  assert.equal(result.checkpoint.watermark, checkpoint.windowUntil);
  assert.equal(result.checkpoint.pending.length, 0);
});

test('single-second dense expired cursor reports a bounded blocker', async () => {
  const checkpoint = await partial();
  checkpoint.pending[0].from = checkpoint.pending[0].until;
  const result = await runCrossrefSearch({...input, checkpoint, now: () => NOW + 300000, fetchImpl: () => assert.fail('must not endlessly repeat')});
  assert.equal(result.error.code, 'dense_window');
  assert.equal(result.checkpoint.watermark, null);
});

test('page commits provide monotonic revision and atomic item/checkpoint payload', async () => {
  const commits = [];
  await runCrossrefSearch({...input, fetchImpl: mock([ok([work(1), work(2)]), ok([])]), onPage: async change => commits.push(change)});
  assert.deepEqual(commits.map(c => c.expectedRevision), [0, 1]);
  assert.deepEqual(commits.map(c => c.checkpoint.revision), [1, 2]);
  assert.equal(commits[0].items.length, 2);
  assert.equal(commits[0].checkpoint.watermark, null);
  assert.equal(commits[1].checkpoint.complete, true);
});

test('CAS conflict aborts immediately; no stale return or subsequent request', async () => {
  const checkpoint = await partial();
  const original = JSON.stringify(checkpoint);
  await assert.rejects(runCrossrefSearch({...input, checkpoint, fetchImpl: mock([ok([])]), onPage: async () => { throw Object.assign(new Error('conflict'), {status: 409}); }}), /conflict/);
  assert.equal(JSON.stringify(checkpoint), original);
});

test('storage failure is never swallowed, including during HTTP-error checkpoint commit', async () => {
  await assert.rejects(runCrossrefSearch({...input, fetchImpl: mock([new Response('', {status: 429})]), onPage: async () => { throw new Error('disk full'); }}), /disk full/);
});

test('invalid/missing cursor or malformed response cannot advance progress', async () => {
  const missing = await runCrossrefSearch({...input, fetchImpl: mock([ok([work(1), work(2)], null)])});
  assert.equal(missing.error.code, 'missing_cursor');
  assert.equal(missing.checkpoint.pages, 0);
  assert.equal(missing.items.length, 0);
  const malformed = await runCrossrefSearch({...input, fetchImpl: mock([new Response('{"message":{}}')])});
  assert.equal(malformed.error.code, 'request_failed');
  assert.equal(malformed.checkpoint.watermark, null);
});

test('validation rejects corrupt progress and invalid budgets before requests', async () => {
  const checkpoint = await partial();
  for (const bad of [{...checkpoint, version: 2}, {...checkpoint, complete: true}, {...checkpoint, unique: 99}, {...checkpoint, pending: [{...checkpoint.pending[0], cursor: ''}]}]) assert.throws(() => validateCrossrefCheckpoint(bad));
  for (const change of [{rows: 1001}, {maxPages: 0}, {fromDate: '2026-02-30'}, {fromDate: '2027-01-01'}]) await assert.rejects(runCrossrefSearch({...input, ...change, fetchImpl: () => assert.fail('invalid configuration fetch')}));
});

test('checkpoint input and callback payload cannot mutate each other', async () => {
  const checkpoint = await partial();
  const original = JSON.stringify(checkpoint);
  const result = await runCrossrefSearch({...input, checkpoint, fetchImpl: mock([ok([])]), onPage: async change => {change.checkpoint.watermark = 'bad';}});
  assert.equal(JSON.stringify(checkpoint), original);
  assert.equal(result.checkpoint.watermark, checkpoint.windowUntil);
  assert.throws(() => crossrefRequestURL(input.query, result.checkpoint));
});

test('production transport serializes concurrent callers and retains public-list 1/s floor', async () => {
  const {fetchCrossref} = await import(`./lib/crossref.mjs?transport-test=${Date.now()}`);
  const original = globalThis.fetch;
  const starts = [];
  let active = 0, peak = 0;
  globalThis.fetch = async () => {
    starts.push(Date.now());
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 20));
    active--;
    return new Response('{}', {headers: {'x-rate-limit-limit': '100', 'x-rate-limit-interval': '1s'}});
  };
  try {
    await Promise.all([fetchCrossref('https://api.crossref.org/works'), fetchCrossref('https://api.crossref.org/works')]);
    assert.equal(peak, 1);
    assert.ok(starts[1] - starts[0] >= 1000);
  } finally {globalThis.fetch = original;}
});

test('journal-only retrieval uses canonical exact ISSN and inclusive publication bounds',async()=>{
 const urls=[];const result=await runCrossrefSearch({...input,query:'',journalIssn:'00280836',untilDate:'2026-07-01',fetchImpl:mock([ok([])],urls)});
 assert.equal(urls[0].searchParams.has('query.bibliographic'),false);
 assert.equal(urls[0].searchParams.get('sort'),'indexed');
 assert.equal(urls[0].searchParams.get('order'),'desc');
 assert.match(urls[0].searchParams.get('filter'),/^issn:0028-0836,from-pub-date:2026-07-01,until-pub-date:2026-07-01,/);
 assert.equal(result.checkpoint.journalIssn,'0028-0836');validateCrossrefCheckpoint(result.checkpoint);
});
test('all journal/end/policy changes reset progress; equivalent ISSN spelling preserves it',async()=>{
 const first=await runCrossrefSearch({...input,journalIssn:'0028-0836',untilDate:'2026-08-01',typePolicy:'article_review',maxPages:1,fetchImpl:mock([ok([work(1),work(2)],'old')])});
 const urls=[];const same=await runCrossrefSearch({...input,journalIssn:'00280836',untilDate:'2026-08-01',typePolicy:'article_review',checkpoint:first.checkpoint,fetchImpl:mock([ok([])],urls)});
 assert.equal(same.reset,false);assert.equal(urls[0].searchParams.get('cursor'),'old');
 for(const change of [{journalIssn:'1476-4687'},{untilDate:'2026-08-02'},{typePolicy:undefined}]){
  const urls=[];const r=await runCrossrefSearch({...input,journalIssn:'0028-0836',untilDate:'2026-08-01',typePolicy:'article_review',...change,checkpoint:first.checkpoint,fetchImpl:mock([ok([])],urls)});
  assert.equal(r.reset,true);assert.equal(urls[0].searchParams.get('cursor'),'*');assert.equal(r.checkpoint.mode,'initial');
 }
});
test('legacy checkpoint keeps cursor with absent options; new option resets without wrong continuation',async()=>{
 const old=await partial();const urls=[];const r=await runCrossrefSearch({...input,checkpoint:old,journalIssn:'0028-0836',fetchImpl:mock([ok([])],urls)});
 assert.equal(r.reset,true);assert.equal(urls[0].searchParams.get('cursor'),'*');
});
test('invalid ISSN, reversed dates, future end and unsupported policy fail before network',async()=>{
 let calls=0;for(const change of [{query:''},{journalIssn:'https://evil.test'},{journalIssn:'0028-0837'},{untilDate:'2026-06-30'},{untilDate:'2026-10-16'},{untilDate:'2026-02-30'},{typePolicy:'whatever'}]){
  await assert.rejects(runCrossrefSearch({...input,...change,fetchImpl:async()=>{calls++;return ok([])}}));
 }assert.equal(calls,0);
});

test('legacy keyword checkpoints preserve indexed ordering even after partition restart', async () => {
  const checkpoint = await partial();
  delete checkpoint.ranking;
  for (const elapsed of [1000, 300000]) {
    const urls = [];
    const result = await runCrossrefSearch({...input, checkpoint, now: () => NOW + elapsed, maxPages: 1, fetchImpl: mock([ok([])], urls)});
    assert.equal(result.reset, false);
    assert.equal(result.checkpoint.ranking, undefined);
    assert.equal(urls[0].searchParams.get('sort'), 'indexed');
    assert.equal(urls[0].searchParams.get('order'), 'desc');
    assert.equal(urls[0].searchParams.get('cursor'), elapsed === 1000 ? 'opaque+/=' : '*');
  }
});

test('relevance ranking survives partition restart without changing query or filters', async () => {
  const checkpoint = await partial();
  const urls = [];
  const result = await runCrossrefSearch({...input, checkpoint, now: () => NOW + 300000, maxPages: 1, fetchImpl: mock([ok([])], urls)});
  assert.equal(result.checkpoint.ranking, 'relevance');
  assert.equal(urls[0].searchParams.get('sort'), 'score');
  assert.equal(urls[0].searchParams.get('query.bibliographic'), input.query);
  assert.match(urls[0].searchParams.get('filter'), /^from-pub-date:2026-07-01,until-pub-date:2026-10-15,/);
});

test('checkpoint ranking accepts legacy absence but rejects unsupported or incremental relevance', async () => {
  const checkpoint = await partial();
  assert.throws(() => validateCrossrefCheckpoint({...checkpoint, ranking: 'published'}));
  assert.throws(() => validateCrossrefCheckpoint({...checkpoint, mode: 'incremental'}));
  delete checkpoint.ranking;
  assert.equal(validateCrossrefCheckpoint(checkpoint).ranking, undefined);
});
