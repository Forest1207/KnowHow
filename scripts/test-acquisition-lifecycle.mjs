import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {sqliteD1} from './test-support/sqlite-d1.mjs';
import {lookupIdentifier} from '../lib/identifier-lookup.mjs';
import {evidenceFetch} from '../lib/literature-evidence.mjs';
import {downloadOpenAccessPdf, enrichIdentifierResult} from '../lib/open-access.mjs';

const encode = value => new TextEncoder().encode(value);
const pending = () => new Promise(() => {});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => {let resolve; const promise = new Promise(done => {resolve = done;}); return {promise, resolve};};
const evidenceUrl = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=test';
const emptyPubmed = () => Response.json({result: {uids: []}});
const pdfCandidate = {arxiv: '2301.01234', title: '研究'};
const pdfBytes = encode('%PDF-1.7\n');

function database(t) {
  const value = sqliteD1(t);
  for (const migration of ['0006_identifier_provider_gates.sql', '0007_evidence_provider_gate.sql']) {
    value.sql.exec(readFileSync(new URL(`../drizzle/${migration}`, import.meta.url), 'utf8'));
  }
  return value;
}
function body({status = 200, headers = {}, chunks, cleanup = pending} = {}) {
  const state = {cancelled: 0, reads: 0};
  const values = chunks ? [...chunks] : null;
  state.response = new Response(new ReadableStream({
    pull(controller) {state.reads++; if (!values) return pending(); if (values.length) controller.enqueue(values.shift()); else controller.close();},
    cancel() {state.cancelled++; return cleanup();},
  }, {highWaterMark: 0}), {status, headers});
  return state;
}
function capture(promise) {return promise.then(value => ({value}), error => ({error}));}
async function soon(promise) {
  const result = await Promise.race([capture(promise), pause(100).then(() => ({late: true}))]);
  assert.equal(result.late, undefined, 'operation must settle at its deadline even if transport ignores its signal');
  return result;
}

// These transport mocks never contact external providers.
test('identifier timeout cancels a transport response that arrives after the caller returned', async t => {
  const {db, sql} = database(t), transport = deferred(), incoming = body();
  let calls = 0;
  const result = await soon(lookupIdentifier(db, 'PMID:123', {timeoutMs: 15, fetchImpl: () => {calls++; return transport.promise;}}));
  assert.equal(result.error?.code, 'request_timeout');
  transport.resolve(incoming.response);
  await pause(0);
  assert.equal(calls, 1);
  assert.equal(incoming.cancelled, 1);
  assert.equal(sql.prepare("SELECT token FROM identifier_gate WHERE provider='pmid'").get().token, null);
});

test('identifier cancellation releases a lease acquired by an already pending SQL statement', async t => {
  const {db, sql} = database(t), acquisition = deferred();
  db.beforeFirst = statement => statement.query.includes('RETURNING spacing') ? acquisition.promise : undefined;
  let calls = 0;
  const result = await soon(lookupIdentifier(db, 'PMID:123', {timeoutMs: 15, fetchImpl: () => {calls++; return emptyPubmed();}}));
  assert.equal(result.error?.code, 'request_timeout');
  acquisition.resolve();
  await pause(0);
  assert.equal(calls, 0);
  const row = sql.prepare("SELECT token,lease_until FROM identifier_gate WHERE provider='pmid'").get();
  assert.equal(row.token, null);
  assert.equal(row.lease_until, 0);
});

test('evidence deadline bounds a stalled provider-gate insert without dispatching a request', async t => {
  const {db, sql} = database(t), insertion = deferred();
  db.beforeRun = statement => statement.query.startsWith('INSERT') ? insertion.promise : undefined;
  let calls = 0;
  const request = evidenceFetch(db, evidenceUrl, () => {calls++; return new Response('{}');}, 15);
  try {
    const result = await soon(request);
    assert.equal(result.error?.evidenceCode, 'queue_timeout');
    assert.equal(calls, 0);
  } finally {
    insertion.resolve();
    await capture(request);
  }
  assert.equal(sql.prepare("SELECT token FROM identifier_gate WHERE provider='europepmc'").get().token, null);
});

test('OA metadata discards failed HTTP bodies without waiting for cancellation', async () => {
  const responses = [], calls = [];
  const candidate = {doi: '10.1234/test', title: 'test'};
  const result = await enrichIdentifierResult({candidates: [candidate]}, {fetchImpl: async url => {
    calls.push(new URL(url).hostname);
    const incoming = body({status: 503}); responses.push(incoming); return incoming.response;
  }});
  assert.deepEqual(result.candidates, [candidate]);
  assert.deepEqual(calls, ['www.ebi.ac.uk', 'api.openalex.org', 'api.crossref.org']);
  assert.ok(responses.every(value => value.cancelled === 1 && value.reads === 0));
});

test('PDF redirect responses are cancelled and the binary download stays unchanged', async () => {
  const redirect = body({status: 302, headers: {location: 'https://papers.test/result.pdf'}}), calls = [];
  const result = await downloadOpenAccessPdf(pdfCandidate, {fetchImpl: async (url, options) => {
    calls.push(new URL(url).href);
    assert.equal(options.redirect, 'manual');
    return calls.length === 1 ? redirect.response : new Response(pdfBytes);
  }});
  assert.deepEqual(result.bytes, pdfBytes);
  assert.equal(result.filename, '研究.pdf');
  assert.equal(redirect.cancelled, 1);
  assert.equal(redirect.reads, 0);
  assert.deepEqual(calls, ['https://arxiv.org/pdf/2301.01234.pdf', 'https://papers.test/result.pdf']);
});

test('PDF rejected HTTP and declared oversized bodies are cancelled before reading', async () => {
  for (const [options, message] of [
    [{status: 503}, '开放获取全文暂不可用（HTTP 503）'],
    [{headers: {'content-length': String(20 * 1024 * 1024 + 1)}}, '开放获取全文超过 20 MB'],
  ]) {
    const incoming = body(options);
    await assert.rejects(downloadOpenAccessPdf(pdfCandidate, {fetchImpl: async () => incoming.response}), {message});
    assert.equal(incoming.cancelled, 1);
    assert.equal(incoming.reads, 0);
  }
});

test('PDF deadline covers an uncooperative body and releases its reader', async () => {
  const incoming = body();
  const result = await soon(downloadOpenAccessPdf(pdfCandidate, {timeoutMs: 15, fetchImpl: async () => incoming.response}));
  assert.equal(result.error?.name, 'TimeoutError');
  assert.equal(result.error?.message, 'The operation was aborted due to timeout');
  assert.equal(incoming.cancelled, 1);
  assert.equal(incoming.response.body.locked, false);
});

test('PDF deadline cancels late response headers instead of accepting expired data', async () => {
  const transport = deferred(), incoming = body();
  try {
    const result = await soon(downloadOpenAccessPdf(pdfCandidate, {timeoutMs: 15, fetchImpl: () => transport.promise}));
    assert.equal(result.error?.name, 'TimeoutError');
  assert.equal(result.error?.message, 'The operation was aborted due to timeout');
  } finally {transport.resolve(incoming.response); await pause(0);}
  assert.equal(incoming.cancelled, 1);
});

test('evidence cancellation releases a late SQL lease without contacting the provider', async t => {
  const {db, sql} = database(t), acquisition = deferred();
  db.beforeFirst = () => acquisition.promise;
  let calls = 0;
  const result = await soon(evidenceFetch(db, evidenceUrl, () => {calls++; return new Response('{}');}, 15));
  assert.equal(result.error?.evidenceCode, 'queue_timeout');
  acquisition.resolve();
  await pause(0);
  assert.equal(calls, 0);
  const row = sql.prepare("SELECT token,lease_until FROM identifier_gate WHERE provider='europepmc'").get();
  assert.equal(row.token, null);
  assert.equal(row.lease_until, 0);
});

test('late cleanup never releases a lease now owned by a newer request', async t => {
  const {db, sql} = database(t), acquisition = deferred(), cleanup = deferred();
  db.beforeFirst = () => acquisition.promise;
  db.beforeRun = statement => statement.query.includes('SET token=NULL') ? cleanup.promise : undefined;
  const result = await soon(lookupIdentifier(db, 'PMID:123', {timeoutMs: 15, fetchImpl: () => {throw Error('must not fetch');}}));
  assert.equal(result.error?.code, 'request_timeout');
  acquisition.resolve();
  await pause(0);
  sql.prepare("UPDATE identifier_gate SET token='new-owner',lease_until=123,next_at=456 WHERE provider='pmid'").run();
  cleanup.resolve();
  await pause(0);
  const row = sql.prepare("SELECT token,lease_until,next_at FROM identifier_gate WHERE provider='pmid'").get();
  assert.deepEqual({...row}, {token: 'new-owner', lease_until: 123, next_at: 456});
});

test('evidence deadline also bounds lease-release I/O and keeps cleanup running', async t => {
  const {db, sql} = database(t), cleanup = deferred();
  db.beforeRun = statement => statement.query.includes('SET token=NULL') ? cleanup.promise : undefined;
  try {
    const result = await soon(evidenceFetch(db, evidenceUrl, async () => new Response('ok'), 15));
    assert.equal(result.error?.evidenceCode, 'request_timeout');
  } finally {cleanup.resolve(); await pause(0);}
  assert.equal(sql.prepare("SELECT token FROM identifier_gate WHERE provider='europepmc'").get().token, null);
});

test('identifier and evidence preserve provider spacing, cooldowns and single dispatch', async t => {
  for (const scenario of [
    {provider: 'pmid', run: (db, fetcher) => lookupIdentifier(db, 'PMID:123', {fetchImpl: fetcher}), code: 'rate_limited', status: 429, delay: 5000},
    {provider: 'europepmc', run: (db, fetcher) => evidenceFetch(db, evidenceUrl, fetcher), code: 'rate_limited', status: 429, delay: 5000},
    {provider: 'arxiv', run: (db, fetcher) => evidenceFetch(db, 'https://export.arxiv.org/api/query', fetcher), code: 'http_error', status: 503, delay: 5000},
  ]) {
    const {db, sql} = database(t), incoming = body({status: scenario.status, headers: {'retry-after': '5'}});
    let calls = 0;
    const start = Date.now();
    const result = await capture(scenario.run(db, async () => {calls++; return incoming.response;}));
    assert.equal(result.error?.code || result.error?.evidenceCode, scenario.code);
    assert.equal(calls, 1);
    assert.equal(incoming.cancelled, 1);
    const row = sql.prepare('SELECT * FROM identifier_gate WHERE provider=?').get(scenario.provider);
    assert.equal(row.token, null);
    assert.equal(row.lease_until, 0);
    assert.equal(row.spacing, scenario.provider === 'arxiv' ? 3000 : 1000);
    assert.ok(row.next_at >= start + scenario.delay - 2);
    assert.ok(row.next_at <= Date.now() + scenario.delay + 2);
  }
});

test('identifier retains strict UTF-8 decoding and existing failure messages', async t => {
  for (const scenario of [
    {response: () => new Response(Uint8Array.of(0xff)), code: 'network_error', message: '无法连接文献来源，请稍后重试'},
    {response: () => body({headers: {'content-length': String(2 * 1024 * 1024 + 1)}}).response, code: 'response_too_large', message: '文献来源响应过大，已停止读取'},
    {response: () => body({status: 302, headers: {location: 'https://other.test'}}).response, code: 'redirect_refused', message: '文献来源返回了重定向，已停止请求'},
  ]) {
    const {db} = database(t), response = scenario.response();
    await assert.rejects(lookupIdentifier(db, 'PMID:123', {fetchImpl: async () => response}), {code: scenario.code, message: scenario.message, status: 502});
    assert.equal(response.body.locked, false);
  }
});

test('identifier enrichment uses the supplied transport and respects the original cancellation', async t => {
  const {db} = database(t), calls = [];
  const pubmed = () => Response.json({result: {uids: ['123'], 123: {uid: '123', title: 'Title', authors: [], articleids: []}}});
  const result = await lookupIdentifier(db, 'PMID:123', {enrich: true, fetchImpl: async url => {
    const host = new URL(url).hostname; calls.push(host);
    return host === 'eutils.ncbi.nlm.nih.gov' ? pubmed() : Response.json({resultList: {result: [{pmid: '123', abstractText: '<p>Abstract 研究</p>'}]}});
  }});
  assert.equal(result.candidates[0].abstract, 'Abstract 研究');
  assert.deepEqual(calls, ['eutils.ncbi.nlm.nih.gov', 'www.ebi.ac.uk']);
  const second = database(t), transport = deferred(), incoming = body();
  let count = 0;
  try {
    const result = await soon(lookupIdentifier(second.db, 'PMID:123', {enrich: true, timeoutMs: 15, fetchImpl: async url => {
      count++;
      return new URL(url).hostname === 'eutils.ncbi.nlm.nih.gov' ? pubmed() : transport.promise;
    }}));
    assert.equal(result.error?.code, 'request_timeout');
  } finally {transport.resolve(incoming.response); await pause(0);}
  assert.equal(count, 2);
  assert.equal(incoming.cancelled, 1);
});

test('OA metadata stops at both advertised and streamed limits and retains fallback order', async () => {
  for (const advertised of [true, false]) {
    const responses = [], calls = [];
    const candidate = {doi: '10.1234/test', title: 'test'};
    const result = await enrichIdentifierResult({candidates: [candidate]}, {fetchImpl: async url => {
      calls.push(new URL(url).hostname);
      const incoming = body(advertised ? {headers: {'content-length': String(2 * 1024 * 1024 + 1)}} : {
        headers: {'content-length': '1'}, chunks: [new Uint8Array(1024 * 1024), new Uint8Array(1024 * 1024), Uint8Array.of(0), encode('unread')],
      });
      responses.push(incoming); return incoming.response;
    }});
    assert.deepEqual(result.candidates, [candidate]);
    assert.deepEqual(calls, ['www.ebi.ac.uk', 'api.openalex.org', 'api.crossref.org']);
    assert.ok(responses.every(value => value.cancelled === 1 && value.reads === (advertised ? 0 : 3) && !value.response.body.locked));
  }
});

test('OA metadata body deadlines fall back once per source; external cancellation stops fallback', async () => {
  const responses = [], candidate = {doi: '10.1234/test', title: 'test'};
  const result = await soon(enrichIdentifierResult({candidates: [candidate]}, {timeoutMs: 15, fetchImpl: async () => {
    const incoming = body(); responses.push(incoming); return incoming.response;
  }}));
  assert.deepEqual(result.value.candidates, [candidate]);
  assert.equal(responses.length, 3);
  assert.ok(responses.every(value => value.cancelled === 1 && !value.response.body.locked));
  const controller = new AbortController(), cancelled = body();
  let calls = 0;
  await assert.rejects(enrichIdentifierResult({candidates: [candidate]}, {signal: controller.signal, fetchImpl: async () => {
    calls++; queueMicrotask(() => controller.abort()); return cancelled.response;
  }}), {name: 'AbortError'});
  assert.equal(calls, 1);
  assert.equal(cancelled.cancelled, 1);
});

test('successful OA and PDF reads dispose deadline timers', async () => {
  const signals = [];
  const result = await enrichIdentifierResult({candidates: [{pmid: '123'}]}, {timeoutMs: 10, fetchImpl: async (_url, options) => {
    signals.push(options.signal); return Response.json({resultList: {result: [{pmid: '123', abstractText: 'abstract'}]}});
  }});
  assert.equal(result.candidates[0].abstract, 'abstract');
  await downloadOpenAccessPdf(pdfCandidate, {timeoutMs: 10, fetchImpl: async (_url, options) => {
    signals.push(options.signal); return new Response(pdfBytes);
  }});
  await pause(20);
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => !signal.aborted));
});

test('PDF byte limits, redirect count and destination validation keep their original errors', async () => {
  const oversized = body({headers: {'content-length': '1'}, chunks: [new Uint8Array(20 * 1024 * 1024), Uint8Array.of(0), encode('unread')]});
  await assert.rejects(downloadOpenAccessPdf(pdfCandidate, {fetchImpl: async () => oversized.response}), {message: '开放获取全文超过 20 MB', status: 502});
  assert.equal(oversized.reads, 2);
  assert.equal(oversized.cancelled, 1);
  assert.equal(oversized.response.body.locked, false);
  for (const [location, message, expectedCalls] of [
    ['https://localhost/private.pdf', '开放获取链接不安全', 1],
    ['', '开放获取链接重定向无效', 1],
    ['https://papers.test/again.pdf', '开放获取链接重定向过多', 4],
  ]) {
    const responses = [];
    await assert.rejects(downloadOpenAccessPdf(pdfCandidate, {fetchImpl: async () => {
      const incoming = body({status: 302, headers: {location}}); responses.push(incoming); return incoming.response;
    }}), {message, status: 502});
    assert.equal(responses.length, expectedCalls);
    assert.ok(responses.every(value => value.cancelled === 1 && value.reads === 0));
  }
});

function loseClaimAcknowledgement(db, afterCommit = () => {}) {
  const prepare = db.prepare.bind(db);
  db.prepare = query => {
    const prepared = prepare(query);
    if (!query.includes('RETURNING spacing')) return prepared;
    return {bind(...values) {
      const statement = prepared.bind(...values), first = statement.first.bind(statement);
      statement.first = async () => {
        const row = await first();
        await afterCommit(row);
        throw Error('claim acknowledgement lost');
      };
      return statement;
    }};
  };
}

test('provider leases are released when SQL commits but its acknowledgement is lost', async t => {
  for (const provider of ['pmid', 'europepmc']) {
    const {db, sql} = database(t);
    loseClaimAcknowledgement(db);
    let calls = 0;
    const fetcher = () => {calls++; return new Response('{}');};
    const result = await capture(provider === 'pmid'
      ? lookupIdentifier(db, 'PMID:123', {fetchImpl: fetcher})
      : evidenceFetch(db, evidenceUrl, fetcher));
    assert.equal(result.error?.code || result.error?.evidenceCode, 'storage_error');
    await pause(0);
    assert.equal(calls, 0);
    const row = sql.prepare('SELECT token,lease_until FROM identifier_gate WHERE provider=?').get(provider);
    assert.equal(row.token, null);
    assert.equal(row.lease_until, 0);
  }
});

test('lost claim acknowledgement after cancellation still triggers lease cleanup', async t => {
  const {db, sql} = database(t), acquisition = deferred();
  db.beforeFirst = () => acquisition.promise;
  loseClaimAcknowledgement(db);
  const result = await soon(lookupIdentifier(db, 'PMID:123', {timeoutMs: 15, fetchImpl: () => {throw Error('must not fetch');}}));
  assert.equal(result.error?.code, 'request_timeout');
  acquisition.resolve();
  await pause(0);
  const row = sql.prepare("SELECT token,lease_until FROM identifier_gate WHERE provider='pmid'").get();
  assert.equal(row.token, null);
  assert.equal(row.lease_until, 0);
});

test('lost claim acknowledgement cleanup cannot release a newer provider owner', async t => {
  const {db, sql} = database(t);
  loseClaimAcknowledgement(db, () => {
    sql.prepare("UPDATE identifier_gate SET token='new-owner',lease_until=123,next_at=456 WHERE provider='pmid'").run();
  });
  await assert.rejects(lookupIdentifier(db, 'PMID:123', {fetchImpl: () => {throw Error('must not fetch');}}), {code: 'storage_error'});
  await pause(0);
  const row = sql.prepare("SELECT token,lease_until,next_at FROM identifier_gate WHERE provider='pmid'").get();
  assert.deepEqual({...row}, {token: 'new-owner', lease_until: 123, next_at: 456});
});
