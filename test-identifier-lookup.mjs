import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare} from 'miniflare';
import {lookupIdentifier, parseIdentifier, normalizeISBN} from './lib/identifier-lookup.mjs';
import {sharedCrossrefFetch} from './lib/crossref-gate.mjs';

// Most tests use a deterministic D1-shaped gate and mocked fetch. No test uses the network.
function fixture() {
  const newRow = () => ({token: null, lease_until: 0, next_at: 0, spacing: 1000});
  const rows = {crossref: newRow(), pmid: newRow(), isbn: newRow(), arxiv: newRow()};
  let active = rows.crossref;
  const sql = [];
  const db = {prepare(query) {
    sql.push(query); let args = [];
    const rowFor = operation => { active = rows[query.includes('identifier_gate') ? args[operation === 'first' ? 1 : operation === 'insert' ? 0 : args.length - 2] : 'crossref']; assert.ok(active); return active; };
    return {bind(...values) { args = values; return this; }, async first() {
      assert.match(query, /^UPDATE (crossref|identifier)_gate SET token=/);
      const row = rowFor('first');
      if (row.lease_until > Date.now() || row.next_at > Date.now()) return null;
      row.token = args[0]; row.lease_until = Date.now() + 30000; return {spacing: row.spacing};
    }, async run() {
      if (query.startsWith('INSERT OR IGNORE')) { rowFor('insert'); return {}; }
      assert.match(query, /^UPDATE (crossref|identifier)_gate SET token=NULL/);
      const row = rowFor('release');
      if (row.token === args.at(-1)) { row.token = null; row.lease_until = 0; row.spacing = Math.max(row.spacing, args[0]); row.next_at = Date.now() + Math.max(row.spacing, args[1], args[2]); }
      return {};
    }};
  }};
  return {db, get row() { return active; }, rows, sql};
}
const json = data => Response.json(data);
const work = extra => ({DOI: '10.1234/test', title: ['A <i>careful</i> study'], author: [{given: 'Ada', family: 'Lovelace'}], 'container-title': ['Journal of Tests'], published: {'date-parts': [[2026, 2, 3]]}, type: 'journal-article', abstract: '<jats:p>p &lt; 0.05 &amp; odds &gt; 2</jats:p>', ...extra});
const crossref = rows => json({message: {items: rows}});
const pubmed = extra => json({result: {uids: ['12345'], '12345': {uid: '12345', title: 'PubMed paper', authors: [{name: 'Author A'}], pubdate: '2020 Jan', fulljournalname: 'Test Journal', articleids: [{idtype: 'pubmed', value: '12345'}, {idtype: 'doi', value: '10.1234/TEST'}], pubtype: ['Review'], ...extra}}});
const book = extra => json({'ISBN:9780140328721': {key: '/books/OL7353617M', title: 'Matilda', identifiers: {isbn_13: ['9780140328721'], isbn_10: ['0140328726']}, authors: [{name: 'Roald Dahl'}], publish_date: '1988', ...extra}});
const atom = (id = '2401.01234v2', extra = '') => `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom"><entry><id>http://arxiv.org/abs/${id}</id><title>A &lt; B and λ</title><author><name>Jane &amp; Roe</name></author><published>2024-01-02T00:00:00Z</published><summary><![CDATA[Rate < 0.1 with C > D]]></summary><arxiv:doi>10.1234/ARXIV</arxiv:doi><arxiv:journal_ref>Journal 1 (2024)</arxiv:journal_ref>${extra}</entry></feed>`;
async function lookup(input, fetchImpl, options = {}) { const f = fixture(); return lookupIdentifier(f.db, input, {fetchImpl, ...options}); }
const rejectsCode = (promise, code) => assert.rejects(promise, e => e.code === code);

test('recognizes labels, canonical service links, DOI casing, ISBN and versioned arXiv IDs', () => {
  for (const [input, kind, id] of [
    ['DOI: 10.1234/AbC', 'doi', '10.1234/abc'], ['https://doi.org/10.1234/AbC%2Fdef', 'doi', '10.1234/abc/def'],
    ['PMID: 12345', 'pmid', '12345'], ['https://pubmed.ncbi.nlm.nih.gov/12345/', 'pmid', '12345'],
    ['ISBN-13: 978-0-14-032872-1', 'isbn', '9780140328721'], ['0-8044-2957-X', 'isbn', '080442957X'],
    ['arXiv:2401.01234v2', 'arxiv', '2401.01234v2'], ['https://arxiv.org/pdf/2401.01234v2.pdf', 'arxiv', '2401.01234v2'],
    ['hep-th/9901001v2', 'arxiv', 'hep-th/9901001v2'], ['0704.0001', 'arxiv', '0704.0001'],
    ['ADS: 2019ApJ...875L...1E', 'ads', '2019ApJ...875L...1E'], ['https://ui.adsabs.harvard.edu/abs/2019ApJ...875L...1E/abstract', 'ads', '2019ApJ...875L...1E']
  ]) { const result = parseIdentifier({identifier: input}); assert.equal(result.kind, kind, input); assert.equal(result.identifier, id, input); }
});
test('rejects malformed inputs, invalid checksums, arbitrary URLs, credentials and batch identifiers before network', async () => {
  assert.equal(normalizeISBN('9780140328721'), '9780140328721'); assert.equal(normalizeISBN('0140328726'), '0140328726');
  for (const input of [null, {}, [], 12345, '', 'ISBN:9780140328722', 'ISBN:0140328727', '9780140328722', '1234567890', 'PMID:0', 'PMID:123,456', '10.12/x', '10.1234/%0a', '10.1234/%ZZ', 'arxiv:2400.01234', 'arxiv:2401.0123', 'arxiv:1501.1234', 'arxiv:0703.0001', 'http://127.0.0.1/123', 'https://doi.org@evil.test/10.1234/x', 'https://user@doi.org/10.1234/x', 'https://doi.org:444/10.1234/x', 'https://arxiv.org/abs/2401.01234?extra=1', 'https://evil.test/doi/10.1234/x', '12345\n67890', 'x'.repeat(601)]) {
    await assert.rejects(lookup(input, () => { throw Error('network should never run'); }), e => e.code === 'invalid_identifier' && e.status === 400, JSON.stringify(input));
  }
});
test('ADS is recognized but explicitly unavailable without credentials and never contacts a service', async () => {
  await assert.rejects(lookup('2019ApJ...875L...1E', () => { throw Error('must not fetch'); }), e => e.code === 'source_unavailable' && e.status === 503 && /ADS API/.test(e.message));
});
test('DOI uses only Crossref fixed /works endpoint and preserves exact scientific text', async () => {
  let calls = 0; const f = fixture();
  const result = await lookupIdentifier(f.db, 'https://doi.org/10.1234/TEST', {fetchImpl: async (url, options) => {
    calls++; assert.equal(url.origin, 'https://api.crossref.org'); assert.equal(url.pathname, '/works'); assert.equal(url.searchParams.get('filter'), 'doi:10.1234/test'); assert.equal(url.searchParams.get('rows'), '2'); assert.equal(options.redirect, 'manual');
    return crossref([work()]);
  }});
  assert.equal(calls, 1); assert.equal(result.kind, 'doi'); assert.equal(result.source, 'Crossref');
  assert.deepEqual(result.candidates[0], {source: 'Crossref', title: 'A careful study', authors: 'Ada Lovelace', journal: 'Journal of Tests', date: '2026-02-03', type: 'journal-article', doi: '10.1234/test', pmid: '', isbn: '', arxiv: '', url: 'https://doi.org/10.1234/test', abstract: 'p < 0.05 & odds > 2'});
  assert.equal(f.row.token, null); assert.ok(f.row.next_at > Date.now());
});
test('DOI only accepts exactly one matching record; rejects mismatches and ambiguity', async () => {
  assert.deepEqual((await lookup('10.1234/test', async () => crossref([]))).candidates, []);
  for (const rows of [[work({DOI: '10.1234/other'})], [work(), work()], [work(), work(), work()]]) await assert.rejects(lookup('10.1234/test', async () => crossref(rows)));
  const result = await lookup('10.1234/test', async () => crossref([work({DOI: '10.1234/other'}), work()])); assert.equal(result.candidates.length, 1);
});
test('DOI suffix punctuation cannot redirect the fetch, and its output URL is safely encoded', async () => {
  const id = '10.1234/a?redirect=https://evil.test/#x';
  const result = await lookup(id, async u => { assert.equal(u.origin, 'https://api.crossref.org'); assert.equal(u.pathname, '/works'); return crossref([work({DOI: id})]); });
  assert.ok(result.candidates[0].url.includes('%3F')); assert.ok(result.candidates[0].url.includes('%23'));
});
test('PMID directly queries exact NCBI summary with no title search or guessed abstract', async () => {
  const result = await lookup('PMID:12345', async (u, options) => {
    assert.equal(u.origin, 'https://eutils.ncbi.nlm.nih.gov'); assert.equal(u.pathname, '/entrez/eutils/esummary.fcgi'); assert.equal(u.searchParams.get('id'), '12345'); assert.equal(u.searchParams.get('db'), 'pubmed'); assert.equal(u.searchParams.get('retmode'), 'json'); assert.equal(options.redirect, 'manual'); return pubmed();
  });
  assert.equal(result.source, 'PubMed'); assert.equal(result.candidates[0].pmid, '12345'); assert.equal(result.candidates[0].doi, '10.1234/test'); assert.equal(result.candidates[0].type, 'Review'); assert.equal(result.candidates[0].abstract, '');
  await rejectsCode(lookup('12345', async () => pubmed({uid: '999'})), 'identifier_mismatch');
  await rejectsCode(lookup('12345', async () => pubmed({articleids: [{idtype: 'pubmed', value: '999'}]})), 'identifier_mismatch');
  assert.deepEqual((await lookup('12345', async () => json({result: {uids: []}}))).candidates, []);
});
test('ISBN requires a checksum-valid exact edition and ignores untrusted response links', async () => {
  const result = await lookup('9780140328721', async (u, options) => {
    assert.equal(u.origin, 'https://openlibrary.org'); assert.equal(u.pathname, '/api/books'); assert.equal(u.searchParams.get('bibkeys'), 'ISBN:9780140328721'); assert.equal(u.searchParams.get('format'), 'json'); assert.equal(u.searchParams.get('jscmd'), 'data'); assert.equal(options.redirect, 'manual'); return book({url: 'javascript:alert(1)'});
  });
  assert.equal(result.candidates[0].isbn, '9780140328721'); assert.equal(result.candidates[0].url, 'https://openlibrary.org/books/OL7353617M'); assert.equal(result.candidates[0].authors, 'Roald Dahl'); assert.equal(result.candidates[0].type, 'book');
  await rejectsCode(lookup('9780140328721', async () => book({identifiers: {isbn_13: ['9780140328722']}})), 'identifier_mismatch');
  await rejectsCode(lookup('9780140328721', async () => book({key: '/works/OL123W'})), 'identifier_mismatch');
  await rejectsCode(lookup('9780140328721', async () => json({'ISBN:other': {}})), 'identifier_mismatch');
  assert.deepEqual((await lookup('9780140328721', async () => json({}))).candidates, []);
});
test('arXiv uses fixed id_list API, exact paper/version, and emits safe plain metadata', async () => {
  const f = fixture(); const result = await lookupIdentifier(f.db, '2401.01234', {fetchImpl: async (u, options) => {
    assert.equal(u.origin, 'https://export.arxiv.org'); assert.equal(u.pathname, '/api/query'); assert.equal(u.searchParams.get('id_list'), '2401.01234'); assert.equal(u.searchParams.get('max_results'), '1'); assert.equal(u.searchParams.get('search_query'), null); assert.equal(options.redirect, 'manual'); return new Response(atom());
  }});
  const c = result.candidates[0]; assert.equal(c.arxiv, '2401.01234v2'); assert.equal(c.title, 'A < B and λ'); assert.equal(c.abstract, 'Rate < 0.1 with C > D'); assert.equal(c.authors, 'Jane & Roe'); assert.equal(c.date, '2024-01-02'); assert.equal(c.type, 'preprint'); assert.equal(c.doi, '10.1234/arxiv');
  assert.equal(f.row.spacing, 3000); assert.ok(f.row.next_at >= Date.now() + 2900); assert.equal(f.row.token, null);
  assert.equal((await lookup('arxiv:2401.01234v2', async () => new Response(atom()))).candidates.length, 1);
  await rejectsCode(lookup('arxiv:2401.01234v1', async () => new Response(atom())), 'identifier_mismatch');
  await rejectsCode(lookup('arxiv:2401.01234', async () => new Response(atom('2402.01234v2'))), 'identifier_mismatch');
  assert.deepEqual((await lookup('arxiv:2401.01234', async () => new Response('<feed xmlns="http://www.w3.org/2005/Atom"/>'))).candidates, []);
});
test('Atom parser accepts namespace prefixes but rejects foreign entry nodes and malicious/malformed XML', async () => {
  const prefixed = atom().replace('<feed xmlns=', '<atom:feed xmlns:atom=').replace('</feed>', '</atom:feed>').replace(/<(\/?)(entry|id|title|author|name|published|summary)(?=>)/g, '<$1atom:$2');
  assert.equal((await lookup('2401.01234', async () => new Response(prefixed))).candidates.length, 1);
  for (const xml of [
    '<!DOCTYPE feed [<!ENTITY x SYSTEM "https://evil.test/secret">]>' + atom(),
    atom().replace('A &lt; B', '&attacker; B'), atom().replace('</entry>', '</broken>'), atom().replace('</feed>', ''), atom().replace('<entry>', '<entry><title>duplicate</title>'),
    atom().replace('http://www.w3.org/2005/Atom', 'https://evil.test/Atom'), atom().replace('<entry>', '<entry xmlns:bad="evil"><bad:title>Not a title</bad:title>').replace('<title>A &lt; B and λ</title>', ''),
    atom().replace('<summary>', '<summary><x>'.repeat(40)), atom().replace('<entry>', '<entry a="1" a="2">')
  ]) await assert.rejects(lookup('2401.01234', async () => new Response(xml)));
});
test('Atom decodes XML entities once and validates calendar dates', async () => {
  const result = await lookup('2401.01234', async () => new Response(atom().replace('A &lt; B and λ', 'A &amp;lt; B &lt;i&gt;literal&lt;/i&gt;')));
  assert.equal(result.candidates[0].title, 'A &lt; B <i>literal</i>');
  await rejectsCode(lookup('2401.01234', async () => new Response(atom().replace('2024-01-02', '2024-02-31'))), 'invalid_response');
});
test('metadata shapes, dates and missing titles fail explicitly instead of becoming plausible fake records', async () => {
  for (const payload of [{message: {}}, {message: {items: [work({title: {malicious: true}})]}}, {message: {items: [work({title: ['']})]}}, {message: {items: [work({published: {'date-parts': [[2025, 2, 29]]}})]}}, {message: {items: [work({author: [{given: []}]})]}}]) await rejectsCode(lookup('10.1234/test', async () => json(payload)), 'invalid_response');
  await rejectsCode(lookup('12345', async () => json({error: 'bad'})), 'invalid_response');
  await rejectsCode(lookup('12345', async () => json({result: {}})), 'invalid_response');
  await rejectsCode(lookup('12345', async () => new Response('{bad json')), 'invalid_response');
});
test('manual redirects never make a follow-up request on any source', async () => {
  for (const id of ['10.1234/test', '12345', '9780140328721', '2401.01234']) {
    let calls = 0;
    await rejectsCode(lookup(id, async (_u, options) => { calls++; assert.equal(options.redirect, 'manual'); return new Response(null, {status: 302, headers: {location: 'http://127.0.0.1/private'}}); }), 'redirect_refused');
    assert.equal(calls, 1);
  }
});
test('HTTP and rate limits are errors, with durable cooldown rather than empty success', async () => {
  for (const status of [401, 404, 500, 429, 503]) await rejectsCode(lookup('12345', async () => new Response('error', {status})), [429, 503].includes(status) ? 'rate_limited' : 'http_error');
  const f = fixture(); await rejectsCode(lookupIdentifier(f.db, '2401.01234', {fetchImpl: async () => new Response('busy', {status: 429, headers: {'retry-after': '60'}})}), 'rate_limited');
  assert.ok(f.row.next_at > Date.now() + 59000); assert.equal(f.row.token, null); assert.equal(f.row.spacing, 3000);
});
test('caps declared and actual streamed bytes, cancels bad streams and releases the shared slot', async () => {
  for (const declared of [true, false]) {
    const f = fixture(); let cancelled = 0;
    const stream = new ReadableStream({start(c) { if (!declared) c.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); }, cancel() { cancelled++; throw Error('cancel hook failed'); }});
    await rejectsCode(lookupIdentifier(f.db, '12345', {fetchImpl: async () => new Response(stream, {headers: {'content-length': declared ? String(2 * 1024 * 1024 + 1) : '1'}})}), 'response_too_large');
    assert.equal(cancelled, 1); assert.equal(stream.locked, false); assert.equal(f.row.token, null);
  }
});
test('a transport that ignores abort and a stalled body both hit the hard deadline', async () => {
  for (const id of ['12345', '10.1234/test']) {
    const f = fixture(), start = Date.now();
    await rejectsCode(lookupIdentifier(f.db, id, {fetchImpl: async () => new Promise(() => {}), timeoutMs: 25}), 'request_timeout');
    assert.ok(Date.now() - start < 1000);
  }
  const f = fixture(); let cancelled = 0;
  const stream = new ReadableStream({cancel() { cancelled++; return new Promise(() => {}); }});
  await rejectsCode(lookupIdentifier(f.db, '2401.01234', {fetchImpl: async () => new Response(stream), timeoutMs: 25}), 'request_timeout');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(cancelled, 1); assert.equal(stream.locked, false); assert.equal(f.row.token, null); assert.equal(f.row.spacing, 3000);
});
test('storage failure and held leases fail closed without making a request; no runtime DDL', async () => {
  let calls = 0;
  await rejectsCode(lookupIdentifier({prepare() { throw Error('private db failure'); }}, '12345', {fetchImpl: async () => { calls++; }}), 'storage_error');
  const f = fixture(); f.rows.arxiv.lease_until = Date.now() + 30000;
  await assert.rejects(lookupIdentifier(f.db, '2401.01234', {fetchImpl: async () => { calls++; }, timeoutMs: 25}), e => ['queue_timeout', 'request_timeout'].includes(e.code));
  assert.equal(calls, 0); assert.ok(f.sql.every(q => !/CREATE|ALTER|DROP/.test(q)));
});
test('real D1 isolates arXiv three-second spacing from Crossref and other identifier providers', async () => {
  const mf = new Miniflare({modules: true, script: 'export default {fetch(){return new Response("test")}}', d1Databases: ['DB']});
  try {
    const db = await mf.getD1Database('DB');
    for (const file of ['0003_clammy_chimera.sql', '0006_identifier_provider_gates.sql']) await db.exec((await readFile('drizzle/' + file, 'utf8')).replace(/\n/g, ' '));
    const starts = [];
    await lookupIdentifier(db, '2401.01234', {fetchImpl: async () => { starts.push(Date.now()); return new Response(atom()); }});
    assert.equal(await db.prepare('SELECT * FROM crossref_gate WHERE id=1').first(), null);
    const first = await db.prepare("SELECT * FROM identifier_gate WHERE provider='arxiv'").first();
    assert.equal(first.spacing, 3000); assert.ok(first.next_at > Date.now());
    await sharedCrossrefFetch(db, 'https://api.crossref.org/works?query=test', {}, async () => json({}));
    const before = await db.prepare('SELECT * FROM crossref_gate WHERE id=1').first(); assert.equal(before.spacing, 1000);
    await lookupIdentifier(db, 'PMID:12345', {fetchImpl: async () => pubmed()});
    await lookupIdentifier(db, '9780140328721', {fetchImpl: async () => book()});
    await lookupIdentifier(db, '2401.01234', {fetchImpl: async () => { starts.push(Date.now()); return new Response(atom()); }});
    assert.ok(starts[1] - starts[0] >= 3000);
    assert.deepEqual(await db.prepare('SELECT * FROM crossref_gate WHERE id=1').first(), before);
    const rows = (await db.prepare('SELECT * FROM identifier_gate ORDER BY provider').all()).results;
    assert.deepEqual(rows.map(r => [r.provider, r.spacing]), [['arxiv', 3000], ['isbn', 1000], ['pmid', 1000]]);
    for (const row of rows) { assert.equal(row.token, null); assert.equal(row.lease_until, 0); }
  } finally { await mf.dispose(); }
});
test('missing identifier gate migration fails closed without creating a table or calling the network', async () => {
  const mf = new Miniflare({modules: true, script: 'export default {fetch(){return new Response("test")}}', d1Databases: ['DB']});
  try {
    const db = await mf.getD1Database('DB'); let calls = 0;
    await rejectsCode(lookupIdentifier(db, '2401.01234', {fetchImpl: async () => { calls++; return new Response(atom()); }}), 'storage_error');
    assert.equal(calls, 0); assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='identifier_gate'").first(), null);
  } finally { await mf.dispose(); }
});
