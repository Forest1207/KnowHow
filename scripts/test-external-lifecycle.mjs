import assert from 'node:assert/strict';
import {test} from 'node:test';
import {agentSearch, callAgentJob, readAgentJob} from '../lib/literature-agent.mjs';
import {encrypt, invoke, diagnosePublic} from '../lib/providers.mjs';

const E = {LITERATURE_AGENT_URL: 'https://agent.test', LITERATURE_AGENT_TOKEN: 'b'.repeat(32)};
const jobId = 'a'.repeat(64);
const receipt = value => Response.json({jobId, ...value});
const builtin = {plan: {question: 'test', sources: [], queries: {}, blocks: []}, candidates: [], steps: []};
const pending = () => new Promise(() => {});

function unbounded(status = 200, headers = {}) {
  const state = {cancelled: 0, reads: 0};
  state.response = new Response(new ReadableStream({
    pull() {state.reads++; return pending();},
    cancel() {state.cancelled++; return pending();},
  }, {highWaterMark: 0}), {status, headers});
  return state;
}

test('agent HTTP errors preserve the code even when cancellation never settles', async () => {
  const body = unbounded(503);
  const result = await agentSearch(E, builtin, {}, {fetcher: async () => body.response});
  assert.equal(result.steps.at(-1).error, 'http_503');
  assert.equal(body.cancelled, 1);
  const missing = unbounded(404);
  assert.deepEqual(await readAgentJob(E, jobId, {fetcher: async () => missing.response}), {jobId, status: 'not_found'});
  assert.equal(missing.cancelled, 1);
});

test('agent responses enforce advertised and streamed byte limits before full buffering', async () => {
  const oversized = unbounded(200, {'content-length': String(8 * 1024 * 1024 + 1)});
  const result = await agentSearch(E, builtin, {}, {fetcher: async () => oversized.response});
  assert.equal(result.steps.at(-1).error, 'response_too_large');
  assert.equal(oversized.cancelled, 1);
  assert.equal(oversized.reads, 0);
  let pulls = 0, cancelled = 0;
  const chunk = new TextEncoder().encode('研'.repeat(500000));
  const response = new Response(new ReadableStream({
    pull(controller) {pulls++; controller.enqueue(chunk);},
    cancel() {cancelled++;},
  }, {highWaterMark: 0}));
  await assert.rejects(readAgentJob(E, jobId, {fetcher: async () => response}), {code: 'job_response_invalid'});
  assert.equal(pulls, 6);
  assert.equal(cancelled, 1);
  assert.equal(response.body.locked, false);
});

test('an invalid POST receipt recovers through GET only without resubmission', async () => {
  const calls = [], oversized = unbounded(200, {'content-length': String(9 * 1024 * 1024)});
  const result = await callAgentJob(E, {}, {jobId, fetcher: async (url, options) => {
    calls.push(options.method);
    return options.method === 'POST' ? oversized.response : receipt({status: 'completed', result: {papers: []}});
  }});
  assert.deepEqual(result, {papers: []});
  assert.deepEqual(calls, ['POST', 'GET']);
  assert.equal(oversized.cancelled, 1);
});

test('job overall deadline bounds a stalled submission body and never resubmits', async () => {
  const calls = [], body = unbounded();
  await assert.rejects(callAgentJob(E, {}, {jobId, timeoutMs: 20, fetcher: async (url, options) => {
    calls.push(options.method);
    return body.response;
  }}), error => error.code === 'job_wait_unconfirmed' && error.jobUncertain === true && error.jobId === jobId);
  assert.deepEqual(calls, ['POST']);
  assert.equal(body.cancelled, 1);
  assert.equal(body.response.body.locked, false);
});

function dnsResponse(url) {
  const parsed = new URL(url), host = parsed.searchParams.get('name');
  return Response.json({Status: 0, Answer: parsed.searchParams.get('type') === 'A' ? [{name: host, type: 1, data: '93.184.215.14'}] : []});
}

async function providerFixture() {
  const env = {PKM_PROVIDER_ENCRYPTION_KEY: 'a'.repeat(64)};
  const row = {id: 'provider-test', name: 'test provider', base_url: 'https://api.deepseek.com', model: 'deepseek-flash'};
  row.encrypted_key = await encrypt(env, 'owner', row.id, 'unit-test-secret');
  env.DB = {prepare() {return {bind() {return this;}, async first() {return row;}, async run() {return {meta: {changes: 1}};}};}};
  const request = {confirmed: true, expectedProviderId: row.id, expectedBaseUrl: row.base_url, expectedModel: row.model, messages: [{role: 'user', content: 'test'}]};
  return {env, request};
}

test('oversized DNS responses are cancelled and fall back to the second resolver', async () => {
  const bodies = [], calls = [];
  const result = await diagnosePublic('https://api.deepseek.com', async url => {
    calls.push(url);
    if (url.startsWith('https://cloudflare-dns.com')) {
      const body = unbounded(200, {'content-length': '65537'}); bodies.push(body); return body.response;
    }
    return dnsResponse(url);
  });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 4);
  assert.ok(bodies.every(body => body.cancelled === 1 && body.reads === 0));
  assert.deepEqual(result.attempts.filter(attempt => attempt.resolver === 'cloudflare').map(attempt => attempt.reason), ['json', 'json']);
});

test('provider releases success body locks and retains only the complete-blank JSON retry', async () => {
  const {env, request} = await providerFixture();
  const responses = [], calls = [];
  const result = await invoke(env, 'owner', request, async (url, options) => {
    if (options.method !== 'POST') return dnsResponse(url);
    calls.push(options.method);
    const response = Response.json({choices: [{finish_reason: 'stop', message: {content: calls.length === 1 ? ' ' : '研究 unit-test-secret'}}]});
    responses.push(response); return response;
  });
  assert.equal(result.result, '研究 [密钥已隐藏]');
  assert.equal(result.attemptCount, 2);
  assert.equal(calls.length, 2);
  assert.ok(responses.every(response => !response.body.locked));
});

test('provider body and HTTP failures preserve existing messages and never retry uncertain submissions', async () => {
  for (const scenario of ['oversized', 'http', 'malformed', 'network']) {
    const {env, request} = await providerFixture();
    let calls = 0;
    const body = scenario === 'oversized' ? unbounded(200, {'content-length': '512001'}) : scenario === 'http' ? unbounded(503) : {response: new Response('{')};
    await assert.rejects(invoke(env, 'owner', request, async (url, options) => {
      if (options.method !== 'POST') return dnsResponse(url);
      calls++;
      if (scenario === 'network') throw Error('lost');
      return body.response;
    }), error => {
      assert.equal(error.status, 502);
      assert.equal(error.attemptCount, 1);
      assert.equal(error.message, scenario === 'network' ? '模型响应超时，尚未收到完整结果' : scenario === 'http' ? '服务返回 HTTP 503；请核对地址、模型、API Key 和额度' : '服务返回的响应无效或过大');
      return true;
    });
    assert.equal(calls, 1);
    if (scenario === 'oversized' || scenario === 'http') assert.equal(body.cancelled, 1);
    assert.equal(body.response.body.locked, false);
  }
});
