import assert from 'node:assert/strict';
import test from 'node:test';
import {createResearchRuntime} from '../lib/research-runtime.mjs';

const env = {DB: {}, OPENALEX_API_KEY: 'openalex', LITERATURE_AGENT_TOKEN: 'token'};
const input = {requestId: 'request', confirmed: true, expectedProviderId: 'provider', expectedBaseUrl: 'https://model.test', expectedModel: 'model'};
const provider = {id: input.expectedProviderId, base_url: input.expectedBaseUrl, model: input.expectedModel};
const builtin = {plan: {}, candidates: [{id: 'candidate'}], sources: [], steps: []};
function setup(overrides = {}, owner = 'owner') {
  const events = [];
  const dependencies = {
    runResearchSearch: async () => structuredClone(builtin),
    agentConfigured: () => true,
    providerCredentials: async (...args) => { events.push(['credentials', ...args]); return {model: 'model'}; },
    agentJobKey: async (_token, user, request) => `${user}:${request}`,
    agentSearch: async (_env, result, _llm, options) => { events.push(['submit', options.jobId]); await options.onJob({status: 'running'}); return result; },
    readAgentJob: async (_env, jobId) => { events.push(['read', jobId]); return {status: 'completed', result: {papers: []}}; },
    mergeAgentResult: (result, data) => ({...result, ...data}),
    activeProviderForPreview: async () => provider,
    invoke: async (...args) => { events.push(['model', ...args]); return {result: 'ok'}; },
    ...overrides
  };
  let guards = 0;
  return {runtime: createResearchRuntime(env, owner, async () => { guards++; }, dependencies), events, guardCount: () => guards};
}

test('search without an approved dialogue input never loads provider credentials or submits a job', async () => {
  const {runtime, events, guardCount} = setup();
  assert.deepEqual(await runtime.search({}), builtin);
  assert.deepEqual(events, []);
  assert.equal(guardCount(), 2);
});

test('search preserves transport policy, cancellation signal and per-owner agent key', async () => {
  const requests = [], stages = [], signal = new AbortController().signal;
  const {runtime, events, guardCount} = setup({
    runResearchSearch: async (_plan, options) => {
      assert.equal(options.openAlexKey, 'openalex');
      assert.equal(await (await options.fetchText(new Request('https://europe.test/path'), {signal})).text(), 'evidence');
      await options.crossrefFetch('https://crossref.test', {signal});
      await options.openAlexFetch('https://openalex.test', {signal});
      return builtin;
    },
    evidenceFetch: async (db, url, _fetcher, timeout, requestSignal) => {
      assert.equal(db, env.DB); assert.equal(url.href, 'https://europe.test/path');
      assert.equal(timeout, 15000); assert.equal(requestSignal, signal); return 'evidence';
    },
    sharedCrossrefFetch: async (...args) => requests.push(args),
    fetch: async (...args) => requests.push(args),
    agentSearch: async (_env, result, _llm, options) => {
      assert.equal(options.jobId, 'owner:request');
      assert.deepEqual(options.priorCandidates, [{id: 'prior'}]);
      await options.guard(); await options.onJob({status: 'running'}); return result;
    }
  });
  assert.equal(await runtime.search({}, input, async (...args) => stages.push(args), {previousSession: {candidates: [{id: 'prior'}]}}), builtin);
  assert.equal(events[0][0], 'credentials');
  assert.equal(events[0][2], 'owner');
  assert.equal(requests[0][0], env.DB);
  assert.equal(requests[1][1].signal, signal);
  assert.equal(requests[1][1].redirect, 'manual');
  assert.equal(stages.length, 2);
  assert.equal(guardCount(), 4);
});

test('recovery reads only this owner’s existing job and never loads keys or submits model work', async () => {
  const {runtime, events} = setup();
  assert.deepEqual(await runtime.recover({requestId: 'request', jobId: 'other:request', plan: {}}), {status: 'not_found'});
  assert.deepEqual(events, []);
  assert.deepEqual(await runtime.recover({requestId: 'request', jobId: 'owner:request', plan: {query: 'x'}}), {
    status: 'completed', result: {plan: {query: 'x'}, candidates: [], sources: [], steps: [], papers: []}
  });
  assert.deepEqual(events, [['read', 'owner:request']]);
});

test('nonterminal recovery returns the original safe receipt without result synthesis', async () => {
  const receipt = {status: 'running', progress: {sequence: 1}};
  const {runtime} = setup({readAgentJob: async () => receipt, mergeAgentResult: () => assert.fail('unexpected merge')});
  assert.equal(await runtime.recover({requestId: 'request', jobId: 'owner:request', plan: {}}), receipt);
});

test('model sequencing is isolated per request and preserves provider snapshots', async () => {
  const a = setup(), b = setup({}, 'second');
  await assert.rejects(a.runtime.callModel([], input, {synthesis: true}), {status: 409});
  await a.runtime.callModel(['first'], input, {dialogue: true, tools: ['tool'], toolChoice: 'auto'});
  await assert.rejects(a.runtime.callModel([], input), {status: 409});
  await a.runtime.callModel(['second'], input, {synthesis: true});
  await assert.rejects(a.runtime.callModel([], input, {synthesis: true}), {status: 409});
  await b.runtime.callModel([], input);
  assert.equal(a.events.length, 2); assert.equal(b.events.length, 1);
  assert.equal(a.events[0][3].throttle, false);
  assert.deepEqual(a.events[0][3].tools, ['tool']);
});

test('concurrent model calls cannot both pass the preflight check', async () => {
  let release, calls = 0;
  const {runtime} = setup({invoke: async () => { calls++; await new Promise(resolve => {release = resolve;}); return 'done'; }});
  const first = runtime.callModel([], input);
  await assert.rejects(runtime.callModel([], input), {status: 409});
  while (!release) await Promise.resolve();
  assert.equal(calls, 1); release(); assert.equal(await first, 'done');
});

test('an uncertain model outcome consumes its slot and cannot resubmit the same stage', async () => {
  let calls = 0;
  const {runtime} = setup({invoke: async () => { calls++; throw new Error('lost response'); }});
  await assert.rejects(runtime.callModel([], input), /lost response/);
  await assert.rejects(runtime.callModel([], input), {status: 409});
  assert.equal(calls, 1);
});

test('a stale provider snapshot makes no paid request and does not consume a model slot', async () => {
  const {runtime, events} = setup();
  await assert.rejects(runtime.callModel([], {...input, expectedModel: 'changed'}), /AI 服务已变化/);
  assert.deepEqual(events, []);
  await runtime.callModel([], input);
  assert.equal(events.length, 1);
});
