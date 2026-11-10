import assert from 'node:assert/strict';
import test from 'node:test';
import {readJsonBody, readRequestBytes} from '../lib/request-body.mjs';

function streamed(chunks, headers = {}) {
  let cancelled = false, reads = 0;
  const body = new ReadableStream({pull(controller) {
    reads++;
    if (chunks.length) controller.enqueue(chunks.shift());
    else controller.close();
  }, cancel() {cancelled = true;}}, {highWaterMark: 0});
  return {request: new Request('https://example.test', {method: 'POST', body, headers, duplex: 'half'}),
    cancelled: () => cancelled, reads: () => reads};
}
const encode = value => new TextEncoder().encode(value);
const rejects = (promise, message, status = 400) => assert.rejects(promise, error => error.message === message && error.status === status);

test('JSON reads UTF-8 split across chunks at its byte boundary', async () => {
  const bytes = encode('{"name":"知域😀"}');
  const input = streamed([...bytes].map(byte => Uint8Array.of(byte)));
  assert.deepEqual(await readJsonBody(input.request, bytes.length), {name: '知域😀'});
  assert.equal(input.request.body.locked, false);
});

test('undeclared body stops at byte limit and cancels remaining chunks', async () => {
  const input = streamed([encode('知'), encode('域'), encode('unread')]);
  await rejects(readRequestBytes(input.request, 5), '请求过大', 413);
  assert.equal(input.reads(), 2);
  assert.equal(input.cancelled(), true);
  assert.equal(input.request.body.locked, false);
});

test('declared oversized body is cancelled without reading', async () => {
  const input = streamed([encode('unread')], {'content-length': '1000'});
  await rejects(readRequestBytes(input.request, 2, '附件上限 20 MB'), '附件上限 20 MB', 413);
  assert.equal(input.reads(), 0);
  assert.equal(input.cancelled(), true);
});

test('understated content length cannot bypass streamed byte limit', async () => {
  const input = streamed([encode('abc'), encode('def')], {'content-length': '1'});
  await rejects(readRequestBytes(input.request, 5), '请求过大', 413);
});

test('binary payload retains exact bytes and accepts an exact size limit', async () => {
  const input = streamed([Uint8Array.of(0, 255), Uint8Array.of(128, 13)]);
  assert.deepEqual(await readRequestBytes(input.request, 4), Uint8Array.of(0, 255, 128, 13));
});

test('invalid JSON and non-object JSON preserve route-specific messages', async () => {
  for (const text of ['', '{']) await rejects(readJsonBody(new Request('https://example.test', {method:'POST', body:text})), 'JSON 格式无效');
  for (const text of ['null', '[]', '1', 'true', '"text"']) {
    await rejects(readJsonBody(new Request('https://example.test', {method:'POST', body:text})), '请求需要 JSON 对象');
    await rejects(readJsonBody(new Request('https://example.test', {method:'POST', body:text}), 100, {invalidObject:'请求无效'}), '请求无效');
  }
});

test('body read failures release the stream lock', async () => {
  const reason = new Error('interrupted');
  const request = new Request('https://example.test', {method:'POST', duplex:'half', body:new ReadableStream({pull(controller) {controller.error(reason);}})});
  await assert.rejects(readRequestBytes(request, 100), error => error === reason);
  assert.equal(request.body.locked, false);
});
