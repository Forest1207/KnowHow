import assert from 'node:assert/strict';
import {test} from 'node:test';
import {requestDeadline, fetchWithSignal, readResponseText, readResponseBytes, cancelResponse} from '../lib/response-lifecycle.mjs';

const encode = value => new TextEncoder().encode(value);
const pending = () => new Promise(() => {});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function streamed(chunks, {headers, cancel = () => {}} = {}) {
  let index = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else controller.close();
    },
    cancel,
  }, {highWaterMark: 0}), {headers});
}

test('bounded reader preserves UTF-8 split across chunks and releases its lock', async () => {
  const bytes = encode('研究 🧬');
  const response = streamed([...bytes].map(byte => Uint8Array.of(byte)));
  assert.equal(await readResponseText(response, {maxBytes: bytes.byteLength}), '研究 🧬');
  assert.equal(response.body.locked, false);
  const unfinished = streamed([Uint8Array.of(0xe4, 0xb8)]);
  assert.equal(await readResponseText(unfinished, {maxBytes: 2}), '\uFFFD');
});

test('byte limit counts multibyte data, ignores low content length, and stops the stream', async () => {
  let cancelled = 0;
  const response = streamed([encode('研究'), encode('unread')], {headers: {'content-length': '1'}, cancel: () => {cancelled++;}});
  await assert.rejects(readResponseText(response, {maxBytes: 5}), {code: 'response_too_large'});
  assert.equal(cancelled, 1);
  assert.equal(response.body.locked, false);
});

test('oversized advertised body is cancelled without reading or waiting for cancellation', async () => {
  let reads = 0, cancelled = 0;
  const response = new Response(new ReadableStream({pull() {reads++;}, cancel() {cancelled++; return pending();}}, {highWaterMark: 0}), {headers: {'content-length': '10'}});
  await assert.rejects(readResponseText(response, {maxBytes: 9}), {code: 'response_too_large'});
  assert.equal(reads, 0);
  assert.equal(cancelled, 1);
  assert.equal(response.body.locked, false);
});

test('deadline aborts an uncooperative body, cancels it, and releases the reader', async () => {
  const deadline = requestDeadline(10);
  let cancelled = 0;
  const response = new Response(new ReadableStream({pull: pending, cancel() {cancelled++; return pending();}}, {highWaterMark: 0}));
  try {
    await assert.rejects(readResponseText(response, {maxBytes: 100, signal: deadline.signal}), {name: 'TimeoutError'});
    assert.equal(cancelled, 1);
    assert.equal(response.body.locked, false);
  } finally { deadline.dispose(); }
});

test('body transport errors release locks and cleanup failures do not replace them', async () => {
  const original = Error('transport failed');
  const response = new Response(new ReadableStream({pull(controller) {controller.error(original);}}));
  await assert.rejects(readResponseText(response, {maxBytes: 100}), error => error === original);
  assert.equal(response.body.locked, false);
  assert.doesNotThrow(() => cancelResponse({body: {cancel() {throw Error('cleanup');}}}));
  cancelResponse({body: {cancel() {return Promise.reject(Error('cleanup'));}}});
});

test('abort before fetch never invokes transport, late responses are cancelled after timeout', async () => {
  const aborted = AbortSignal.abort();
  let calls = 0;
  await assert.rejects(fetchWithSignal(() => {calls++;}, 'https://unit.test', {signal: aborted}), {name: 'AbortError'});
  assert.equal(calls, 0);
  const deadline = requestDeadline(10);
  let resolveFetch, cancelled = 0;
  const transport = new Promise(resolve => {resolveFetch = resolve;});
  try {
    await assert.rejects(fetchWithSignal(() => {calls++; return transport;}, 'https://unit.test', {signal: deadline.signal}), {name: 'TimeoutError'});
    resolveFetch(new Response(new ReadableStream({cancel() {cancelled++;}})));
    await pause(0);
    assert.equal(calls, 1);
    assert.equal(cancelled, 1);
  } finally { deadline.dispose(); }
});

test('successful requests clear deadline timers rather than aborting completed work', async () => {
  const deadline = requestDeadline(10);
  const response = await fetchWithSignal(async () => new Response('ok'), 'https://unit.test', {signal: deadline.signal});
  assert.equal(await readResponseText(response, {maxBytes: 2, signal: deadline.signal}), 'ok');
  deadline.dispose();
  await pause(20);
  assert.equal(deadline.signal.aborted, false);
  assert.equal(await readResponseText(new Response(null), {maxBytes: 0}), '');
});

test('abort between transport resolution and its consumer still cancels the received body', async () => {
  const controller = new AbortController();
  let cancelled = 0;
  const response = new Response(new ReadableStream({cancel() {cancelled++;}}));
  const transport = Promise.resolve(response);
  transport.then(() => queueMicrotask(() => controller.abort()));
  await assert.rejects(fetchWithSignal(() => transport, 'https://unit.test', {signal: controller.signal}), {name: 'AbortError'});
  assert.equal(cancelled, 1);
});


test('bounded binary reader preserves every byte and exact byte limits', async () => {
  const response = streamed([Uint8Array.of(0, 255), Uint8Array.of(128, 13)]);
  assert.deepEqual(await readResponseBytes(response, {maxBytes: 4}), Uint8Array.of(0, 255, 128, 13));
  assert.equal(response.body.locked, false);
  assert.deepEqual(await readResponseBytes(new Response(null), {maxBytes: 0}), new Uint8Array());
});

test('strict text decoding fails on invalid UTF-8 without keeping a stream locked', async () => {
  let cancelled = 0;
  const response = streamed([Uint8Array.of(0xff), encode('unread')], {cancel: () => {cancelled++;}});
  await assert.rejects(readResponseText(response, {maxBytes: 100, fatal: true}), {name: 'TypeError'});
  assert.equal(cancelled, 1);
  assert.equal(response.body.locked, false);
  const incomplete = streamed([Uint8Array.of(0xe4, 0xb8)]);
  await assert.rejects(readResponseText(incomplete, {maxBytes: 2, fatal: true}), {name: 'TypeError'});
  assert.equal(incomplete.body.locked, false);
});
