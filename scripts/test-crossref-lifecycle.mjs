import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sharedCrossrefFetch} from '../lib/crossref-gate.mjs';

const url = 'https://api.crossref.org/works?query=test';
const pending = () => new Promise(() => {});

function gate() {
  const acquisitions = [], releases = [];
  return {acquisitions, releases, prepare(sql) {
    let params = [];
    return {
      bind(...values) {params = values; return this;},
      async first() {acquisitions.push(params); return {spacing: 1000};},
      async run() {if (sql.includes('SET token=NULL')) releases.push(params); return {};},
    };
  }};
}

function assertReleased(db, spacing = 1000, retry = 0) {
  assert.equal(db.acquisitions.length, 1);
  assert.equal(db.releases.length, 1);
  assert.deepEqual(db.releases[0], [spacing, spacing, retry, db.acquisitions[0][0]]);
}

test('Crossref redirects cancel the response without following or waiting on cancellation', async () => {
  for (const cleanup of [pending, () => Promise.reject(Error('cancel failed'))]) {
    const db = gate();
    let calls = 0, cancelled = 0;
    const response = new Response(new ReadableStream({cancel() {cancelled++; return cleanup();}}, {highWaterMark: 0}), {status: 302, headers: {location: 'https://elsewhere.test'}});
    await assert.rejects(sharedCrossrefFetch(db, url, {}, async (target, options) => {
      calls++;
      assert.equal(target.href, url);
      assert.equal(options.redirect, 'manual');
      return response;
    }), {message: 'Crossref redirect refused'});
    assert.equal(calls, 1);
    assert.equal(cancelled, 1);
    assertReleased(db);
  }
});

test('Crossref abort before headers releases the gate and cancels a late transport response', async () => {
  const db = gate(), controller = new AbortController();
  let resolveFetch, calls = 0, cancelled = 0;
  const transport = new Promise(resolve => {resolveFetch = resolve;});
  await assert.rejects(sharedCrossrefFetch(db, url, {signal: controller.signal}, async () => {
    calls++;
    queueMicrotask(() => controller.abort(new DOMException('deadline', 'TimeoutError')));
    return transport;
  }), {code: 'request_timeout', name: 'TimeoutError', message: 'deadline'});
  assert.equal(calls, 1);
  assertReleased(db);
  resolveFetch(new Response(new ReadableStream({cancel() {cancelled++;}})));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(cancelled, 1);
  assert.equal(db.releases.length, 1);
});

test('Crossref preserves response bytes, rate-limit pacing, and Retry-After without retrying', async () => {
  const db = gate();
  let calls = 0;
  const payload = new TextEncoder().encode('{"message":"研究"}');
  const incoming = new Response(payload, {status: 429, statusText: 'Too Many Requests', headers: {
    'content-type': 'application/json', 'x-rate-limit-limit': '2', 'x-rate-limit-interval': '3s', 'retry-after': '5',
  }});
  const result = await sharedCrossrefFetch(db, url, {}, async () => {calls++; return incoming;});
  assert.equal(calls, 1);
  assert.equal(result.status, 429);
  assert.equal(result.statusText, 'Too Many Requests');
  assert.equal(result.headers.get('retry-after'), '5');
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()), payload);
  assert.equal(incoming.body.locked, false);
  assertReleased(db, 1500, 5000);
});

test('Crossref transport errors and pre-acquisition cancellation retain existing gate outcomes', async () => {
  const db = gate(), original = Error('network');
  let calls = 0;
  await assert.rejects(sharedCrossrefFetch(db, url, {}, async () => {calls++; throw original;}), error => error === original);
  assert.equal(calls, 1);
  assertReleased(db);
  const queued = gate();
  await assert.rejects(sharedCrossrefFetch(queued, url, {signal: AbortSignal.abort()}, () => {throw Error('must not fetch');}), {code: 'queue_timeout'});
  assert.equal(queued.acquisitions.length, 0);
  assert.equal(queued.releases.length, 0);
});
