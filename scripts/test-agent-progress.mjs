import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parse} from 'acorn';
import {sanitizeAgentProgress, callAgentJob, readAgentJob, mergeAgentResult} from '../lib/literature-agent.mjs';

const progress = (sequence, stage = 'researching') => ({version: 1, sequence, stage, round: 1, completedObjectives: 1, totalObjectives: 2, papersRead: 3});
assert.deepEqual(sanitizeAgentProgress({...progress(1), thoughts: 'SECRET', message: '<script>bad</script>', chunks: ['private']}), progress(1));
for (const bad of [null, [], {}, {...progress(1), version: 2}, {...progress(1), sequence: -1}, {...progress(1), sequence: 0.5}, {...progress(1), sequence: Number.MAX_SAFE_INTEGER + 1}, {...progress(1), stage: '<script>'}, {...progress(1), round: 3}, {...progress(1), papersRead: '3'}, {...progress(1), totalObjectives: Infinity}, {...progress(1), completedObjectives: 3}]) assert.equal(sanitizeAgentProgress(bad), null);
const jobId = 'a'.repeat(64), E = {LITERATURE_AGENT_URL: 'https://agent.test', LITERATURE_AGENT_TOKEN: 'b'.repeat(32)};
const response = value => new Response(JSON.stringify({jobId, ...value}), {status: 200});
const events = [], requests = [], receipts = [
 {status: 'running', progress: {...progress(0, 'planning'), thoughts: 'SECRET'}},
 {status: 'running', progress: progress(1)},
 {status: 'running', progress: progress(1, 'reviewing')},
 {status: 'running', progress: progress(0)},
 {status: 'running', progress: {...progress(2), papersRead: 'private'}},
 {status: 'running', progress: progress(2, 'reviewing')},
 {status: 'completed', progress: progress(3, 'complete'), result: {papers: []}},
];
let now = 0;
const result = await callAgentJob(E, {}, {jobId, fetcher: async (url, options) => {requests.push(options.method); return response(receipts.shift());},
 onJob: async job => events.push(job), clock: () => now, wait: async ms => {now += ms;}, pollMs: 1, timeoutMs: 100});
assert.deepEqual(result, {papers: []});
assert.deepEqual(events.map(e => [e.status, e.progress?.sequence]), [['submitting', undefined], ['running', 0], ['running', 1], ['running', 2], ['completed', 3]]);
assert.equal(requests.filter(method => method === 'POST').length, 1);
assert.ok(!JSON.stringify(events).includes('SECRET'));
// Lost POST response: recover with GET only, keep prior submission semantics.
now = 0; const recoveryMethods = [];
await callAgentJob(E, {}, {jobId, fetcher: async (url, options) => {recoveryMethods.push(options.method); if(options.method === 'POST') throw Error('lost'); return response({status: 'completed', progress: progress(1, 'complete'), result: {papers: []}});}, clock: () => now, wait: async ms => {now += ms;}, pollMs: 1, timeoutMs: 100});
assert.deepEqual(recoveryMethods, ['POST', 'GET']);
// Owner invalidation still cancels the original handle, without resubmission.
let guards = 0; const cancelledMethods = [];
await assert.rejects(callAgentJob(E, {}, {jobId, guard: async () => {if (++guards === 2) throw Error('owner changed');}, fetcher: async (url, options) => {cancelledMethods.push(options.method); return response({status: options.method === 'DELETE' ? 'cancelled' : 'running', progress: progress(1)});}}), /owner changed/);
assert.deepEqual(cancelledMethods, ['POST', 'DELETE']);
now = 0; const pendingMethods = [], pendingEvents = [];
await assert.rejects(callAgentJob(E, {}, {jobId, fetcher: async (url, options) => {pendingMethods.push(options.method); return response({status: 'running', progress: progress(1)});}, onJob: async job => pendingEvents.push(job), clock: () => now, wait: async ms => {now += ms;}, pollMs: 1, timeoutMs: 3}), error => error.jobUncertain === true && error.code === 'job_wait_unconfirmed');
assert.deepEqual(pendingMethods, ['POST', 'GET', 'GET']);
assert.equal(pendingEvents.at(-1).status, 'unknown');
assert.deepEqual(pendingEvents.at(-1).progress, progress(1));
const readMethods = [];
const recovered = await readAgentJob(E, jobId, {fetcher: async (url, options) => {readMethods.push(options.method); return response({status: 'running', progress: {...progress(1), thoughts: 'SECRET'}});}});
assert.deepEqual(readMethods, ['GET']); assert.deepEqual(recovered.progress, progress(1));
const missing = await readAgentJob(E, jobId, {fetcher: async () => new Response('', {status: 404})});
assert.deepEqual(missing, {jobId, status: 'not_found'});
const builtin = {plan: {blocks: [], sources: []}, candidates: [], steps: []};
const merged = mergeAgentResult(builtin, {method: 'langgraph_paperqa2_agent', papers: [], stats: {modelCalls: 8, nativeModelCalls: 5, orchestrationModelCalls: 3}});
assert.equal(merged.steps[0].sidecarModelCalls, 8); assert.equal(merged.steps[0].nativeModelCalls, 5); assert.equal(merged.steps[0].orchestrationModelCalls, 3);
const dialogueSource = await readFile(new URL('../lib/research-dialogue.mjs', import.meta.url), 'utf8');
const dialogueAST = parse(dialogueSource, {ecmaVersion: 'latest', sourceType: 'module'});
const safeJobFn = dialogueAST.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === 'safeAgentJob');
const dialogueCtx = vm.createContext({sanitizeAgentProgress, object: value => value && typeof value === 'object' && !Array.isArray(value), JOB_STATUSES: new Set(['running', 'completed'])});
vm.runInContext(dialogueSource.slice(safeJobFn.start, safeJobFn.end), dialogueCtx);
assert.deepEqual(JSON.parse(JSON.stringify(dialogueCtx.safeAgentJob({jobId, status: 'running', progress: {...progress(1), thoughts: 'SECRET'}, secret: 'SECRET'}))), {jobId, status: 'running', progress: progress(1)});
assert.equal(dialogueCtx.safeAgentJob({jobId: 'bad', status: 'running', progress: progress(1)}), null);
assert.equal(dialogueCtx.safeAgentJob({jobId, status: 'running', progress: {...progress(1), stage: 'SECRET'}}).progress, undefined);
const source = await readFile(new URL('../ui/app.js', import.meta.url), 'utf8');
const ast = parse(source, {ecmaVersion: 'latest', sourceType: 'script'});
const fn = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === 'researchLiveSteps');
const ctx = vm.createContext({researchLive: {search: {status: 'running', stage: 'agent', agentJob: {status: 'running', progress: progress(1)}}}, researchMode: 'search', researchSourceNames: {}});
vm.runInContext(source.slice(fn.start, fn.end), ctx);
assert.match(ctx.researchLiveSteps()[2].label, /查找文献并阅读证据 · 已阅读 3 篇/);
ctx.researchLive.search.agentJob.progress.stage = 'SECRET <script>';
assert.equal(ctx.researchLiveSteps()[2].label, '扩展检索并阅读文献');
ctx.researchLive.search.agentJob.status = 'unknown';
assert.equal(ctx.researchLiveSteps()[2].label, '正在确认原检索任务状态');
console.log('PASS: public progress whitelist, malformed data rejection, sequence deduplication, one submission and GET-only recovery, total/native call counts, natural UI labels.');
