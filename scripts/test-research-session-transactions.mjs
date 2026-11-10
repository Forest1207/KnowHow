import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createResearchSession, readResearchSession, SESSION_TTL_MS} from '../lib/research-sessions.mjs';
import {dialogueEvidence, groundedAnswer, handleDialogueRequest, runDialogue} from '../lib/research-dialogue.mjs';
import {mergeAgentResult, validatedNativeAnswer} from '../lib/literature-agent.mjs';
import {sqliteD1} from './test-support/sqlite-d1.mjs';

const owner = 'research-owner';
const plan = {question: 'Find protocol papers', field: 'interdisciplinary', blocks: [['protocol']], sources: ['crossref'], queries: {crossref: 'protocol'}};
const input = {confirmed: true, requestId: 'session-request-1', question: 'Explain the protocol', mode: 'chat', expectedProviderId: 'provider', expectedBaseUrl: 'https://model.test', expectedModel: 'test-model'};
const passage = {contextId: 'pqac-aaaaaaaa', section: 'Methods', excerpt: 'The first stage takes 50 iterations.', evidenceLevel: 'fulltext_passages'};
const noModel = () => assert.fail('Unexpected model call');
const noSearch = () => assert.fail('Unexpected search');
function fixture(t) {
  const result = sqliteD1(t);
  result.sql.exec(readFileSync(new URL('../drizzle/0004_research_sessions.sql', import.meta.url), 'utf8'));
  return result;
}
function nativeResult() {
  return mergeAgentResult({plan, candidates: [], sources: [], steps: []}, {
    method: 'paperqa2_agent', papers: [{id: 'p1', title: 'Protocol paper', doi: '10.1234/protocol', date: '2025', source: 'Crossref', authors: ['Author'], abstract: 'Protocol abstract.', relevance: {judged: true, score: .9}, passages: [passage]}],
    steps: [], stats: {nativeModelCalls: 4}, answer: {status: 'success', model: 'test-model', text: 'The first stage takes 50 iterations [[PQA:p1]].', citedPaperIds: ['p1'], citationMentions: [{paperId: 'p1', contextIds: [passage.contextId]}], toolHistory: [['gen_answer'], ['complete']]}
  });
}
function seedPending(sql) {
  const now = Date.now(), id = 'chat-' + input.requestId;
  const conversation = {id, kind: 'conversation', title: input.question, revision: 0, turns: [], latestSessionId: null,
    createdAt: new Date(now - 700000).toISOString(), updatedAt: new Date(now - 700000).toISOString(), expiresAt: new Date(now + SESSION_TTL_MS).toISOString(), temporary: true,
    pending: {requestId: input.requestId, startedAt: now - 700000, question: input.question, fileName: '', process: {
      version: 1, status: 'unknown', modelCalls: [{stage: 'response', status: 'complete', model: 'test-model', attemptCount: 1}],
      search: {plan, status: 'unknown', agentJob: {jobId: 'a'.repeat(64), status: 'unknown'}}
    }}
  };
  sql.prepare('INSERT INTO research_sessions VALUES (?,?,?,?,?)').run(id, owner, JSON.stringify(conversation), now - 700000, now + SESSION_TTL_MS);
  return conversation;
}
async function recover(db, conversation, overrides = {}) {
  const path = '/api/research/conversations/' + conversation.id + '/recover';
  const response = await handleDialogueRequest({db, owner, path,
    request: new Request('https://test.invalid' + path, {method: 'POST', body: JSON.stringify({revision: conversation.revision, requestId: conversation.pending.requestId})}),
    body: request => request.json(), callModel: noModel, runSearch: noSearch,
    recoverSearchJob: async () => ({status: 'completed', result: nativeResult()}), ...overrides});
  return response.json();
}
const rows = sql => sql.prepare('SELECT * FROM research_sessions ORDER BY id').all();

test('failed search removes only its incomplete reservation', async t => {
  const {db, sql} = fixture(t), failure = new Error('search failed');
  await assert.rejects(createResearchSession(db, owner, plan, async () => {throw failure;}), error => error === failure);
  assert.equal(rows(sql).length, 0);
});

test('an uncertain save acknowledgement never deletes committed research results', async t => {
  const {db, sql} = fixture(t), original = db.prepare.bind(db), failure = new Error('response lost after commit');
  db.prepare = query => ({bind(...values) {
    const statement = original(query).bind(...values), run = statement.run.bind(statement);
    if (query.startsWith('UPDATE research_sessions')) statement.run = async () => {await run(); throw failure;};
    return statement;
  }});
  await assert.rejects(createResearchSession(db, owner, plan, async () => nativeResult()), error => error === failure);
  assert.equal(rows(sql).length, 1);
  const session = await readResearchSession(db, owner, rows(sql)[0].id);
  assert.ok(validatedNativeAnswer(session, dialogueEvidence(session)));
});

test('a reservation that expires during search cannot be returned as a saved result', async t => {
  const {db, sql} = fixture(t);
  await assert.rejects(createResearchSession(db, owner, plan, async () => {
    sql.prepare('UPDATE research_sessions SET expires_at=?').run(Date.now() - 1);
    return nativeResult();
  }), {status: 409, message: '临时检索会话已被移除，未修改资料库'});
  assert.equal(rows(sql).length, 0);
});

test('a removed reservation is not recreated when search completes', async t => {
  const {db, sql} = fixture(t);
  await assert.rejects(createResearchSession(db, owner, plan, async () => {
    sql.exec('DELETE FROM research_sessions'); return nativeResult();
  }), {status: 409});
  assert.equal(rows(sql).length, 0);
});

test('session persistence preserves native citation identity after candidate UUID replacement', async t => {
  const {db} = fixture(t), result = nativeResult(), original = structuredClone(result);
  const saved = await createResearchSession(db, owner, plan, async () => result);
  assert.notEqual(saved.candidates[0].id, result.candidates[0].id);
  assert.deepEqual(result, original);
  const restored = await readResearchSession(db, owner, saved.id);
  const evidence = dialogueEvidence(restored), answer = validatedNativeAnswer(restored, evidence);
  assert.ok(answer);
  assert.equal(evidence.records[0].candidateId, restored.candidates[0].id);
  assert.deepEqual(answer.citationMentions, [{number: 1, contextIds: [passage.contextId]}]);
  await assert.rejects(readResearchSession(db, 'another-owner', saved.id), {status: 404});
});

test('changed bibliographic identity invalidates a native answer before session save', async t => {
  const {db} = fixture(t), result = nativeResult();
  result.candidates[0].doi = '10.1234/different';
  const saved = await createResearchSession(db, owner, plan, async () => result);
  assert.deepEqual(saved.nativeAnswer, {status: 'success', valid: false, error: 'native_session_mismatch'});
});

test('simultaneous first messages with the same requestId dispatch only one model call', async t => {
  const {db, sql} = fixture(t);
  let calls = 0;
  const invoke = () => runDialogue({db, owner, input, callModel: async () => {calls++; return {model: 'test-model', result: 'Hello.'};}, runSearch: noSearch});
  const results = await Promise.allSettled([invoke(), invoke()]);
  assert.equal(calls, 1);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.status, 409);
  assert.equal(rows(sql).length, 1);
  const replay = await runDialogue({db, owner, input, callModel: noModel, runSearch: noSearch});
  assert.equal(replay.turn.id, results.find(r => r.status === 'fulfilled').value.turn.id);
  assert.equal(replay.conversation.turns.length, 1);
});

test('model completion cannot overwrite a concurrent conversation change', async t => {
  const {db, sql} = fixture(t);
  let winner;
  await assert.rejects(runDialogue({db, owner, input, runSearch: noSearch, callModel: async () => {
    winner = JSON.parse(rows(sql)[0].payload); winner.revision++;
    winner.title = 'Concurrent winner';
    sql.prepare('UPDATE research_sessions SET payload=? WHERE id=?').run(JSON.stringify(winner), winner.id);
    return {model: 'test-model', result: 'Hello.'};
  }}), {status: 409});
  assert.deepEqual(JSON.parse(rows(sql)[0].payload), winner);
});

test('simultaneous completed-job recovery commits one turn and one linked result session', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql);
  let reads = 0;
  const results = await Promise.allSettled([0, 1].map(() => recover(db, pending, {recoverSearchJob: async () => {reads++; return {status: 'completed', result: nativeResult()};}})));
  assert.equal(reads, 2);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.status, 409);
  assert.equal(rows(sql).length, 2);
  const saved = JSON.parse(rows(sql).find(r => r.id === pending.id).payload);
  assert.equal(saved.turns.length, 1); assert.equal(saved.pending, undefined);
  assert.equal(saved.turns[0].sessionId, saved.latestSessionId);
  assert.ok(rows(sql).some(r => r.id === saved.latestSessionId));
});

test('failed recovery result persistence rolls back the conversation and leaves it recoverable', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql), original = rows(sql)[0].payload;
  db.failBatchAt = 1;
  await assert.rejects(recover(db, pending), /injected transaction failure/);
  assert.equal(rows(sql).length, 1); assert.equal(rows(sql)[0].payload, original);
  db.failBatchAt = -1;
  const result = await recover(db, pending);
  assert.equal(result.turn.status, 'complete'); assert.equal(rows(sql).length, 2);
});

test('recovery losing the final CAS leaves no orphan result session', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql);
  const change = () => {
    const current = JSON.parse(sql.prepare('SELECT payload FROM research_sessions WHERE id=?').get(pending.id).payload);
    current.title = 'Concurrent update'; current.revision++;
    sql.prepare('UPDATE research_sessions SET payload=? WHERE id=?').run(JSON.stringify(current), pending.id);
  };
  db.beforeBatch = change;
  db.beforeRun = statement => {if (statement.query.startsWith('UPDATE research_sessions') && statement.values[1] === pending.id) change();};
  await assert.rejects(recover(db, pending), {status: 409});
  assert.equal(rows(sql).length, 1);
  assert.equal(JSON.parse(rows(sql)[0].payload).title, 'Concurrent update');
});

test('lost recovery acknowledgement retains the completed pair and retry never queries the job again', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql), failure = new Error('batch acknowledgement lost');
  db.afterBatch = () => {throw failure;};
  await assert.rejects(recover(db, pending), error => error === failure);
  assert.equal(rows(sql).length, 2);
  db.afterBatch = null;
  const retried = await recover(db, pending, {recoverSearchJob: () => assert.fail('Completed job must not be queried again')});
  assert.equal(retried.conversation.turns.length, 1);
  assert.equal(retried.conversation.pending, undefined);
  assert.equal(retried.session.id, retried.conversation.latestSessionId);
  assert.ok(validatedNativeAnswer(retried.session, dialogueEvidence(retried.session)));
});

test('a filled reservation is neither overwritten nor removed by a stale search completion', async t => {
  const {db, sql} = fixture(t), winner = {candidates: [], sources: [], marker: 'already committed'};
  await assert.rejects(createResearchSession(db, owner, plan, async () => {
    sql.prepare('UPDATE research_sessions SET payload=?').run(JSON.stringify(winner));
    return nativeResult();
  }), {status: 409});
  assert.equal(rows(sql).length, 1);
  assert.deepEqual(JSON.parse(rows(sql)[0].payload), winner);
});

test('a still-running original job leaves the exact pending receipt intact', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql), original = rows(sql)[0].payload;
  await assert.rejects(recover(db, pending, {recoverSearchJob: async () => ({status: 'running'})}), {status: 409});
  assert.equal(rows(sql).length, 1); assert.equal(rows(sql)[0].payload, original);
});

test('recovery observes an original worker completion without publishing a duplicate result', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql);
  const result = await recover(db, pending, {recoverSearchJob: async () => {
    const finished = structuredClone(pending); delete finished.pending; finished.revision++;
    finished.turns.push({id: 'original-turn', requestId: input.requestId, status: 'complete', answer: {text: 'Original answer.', citations: []}});
    sql.prepare('UPDATE research_sessions SET payload=? WHERE id=?').run(JSON.stringify(finished), finished.id);
    return {status: 'completed', result: nativeResult()};
  }});
  assert.equal(result.conversation.turns[0].id, 'original-turn');
  assert.equal(result.conversation.pending, undefined); assert.equal(rows(sql).length, 1);
});

test('recovery cannot publish a result after the conversation expires at commit', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql);
  db.beforeBatch = () => sql.prepare('UPDATE research_sessions SET expires_at=? WHERE id=?').run(Date.now() - 1, pending.id);
  await assert.rejects(recover(db, pending), {status: 409});
  assert.equal(rows(sql).length, 1);
  assert.ok(JSON.parse(rows(sql)[0].payload).pending);
});

test('terminal job failure completes the receipt without creating a research session', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql);
  const result = await recover(db, pending, {recoverSearchJob: async () => ({status: 'failed'})});
  assert.equal(result.turn.status, 'error'); assert.equal(result.turn.process.recovered, true);
  assert.equal(result.conversation.pending, undefined); assert.equal(result.session, null);
  assert.equal(rows(sql).length, 1);
  await recover(db, pending, {recoverSearchJob: noSearch});
  assert.equal(rows(sql).length, 1);
});

const storedConversation = (sql, id) => JSON.parse(sql.prepare('SELECT payload FROM research_sessions WHERE id=?').get(id).payload);
async function readConversation(db, id) {
  const path = '/api/research/conversations/' + id;
  const response = await handleDialogueRequest({db, owner, path, request: new Request('https://test.invalid' + path),
    body: request => request.json(), callModel: noModel, runSearch: noSearch, recoverSearchJob: noSearch});
  return response.json();
}
function assertSourceFollowUps(answer) {
  assert.ok(answer.followUps.length > 0 && answer.followUps.length <= 3, 'Completed source-backed answers need useful follow-ups');
  assert.equal(new Set(answer.followUps).size, answer.followUps.length);
  assert.ok(answer.followUps.every(question => typeof question === 'string' && question.length <= 180 && /Protocol|Methods|protocol|iterations/.test(question)));
}

test('follow-ups are saved on a native first answer without extra model or search calls', async t => {
  const {db, sql} = fixture(t), native = nativeResult(), original = structuredClone(native);
  let modelCalls = 0, searches = 0;
  const result = await runDialogue({db, owner, input: {...input, question: plan.question, mode: 'search'},
    callModel: async () => {
      modelCalls++;
      return {model: 'test-model', toolCalls: [{id: 'search-protocol', type: 'function', function: {name: 'search_publications', arguments: JSON.stringify({question: plan.question, field: 'interdisciplinary', concepts: [{name: 'protocol', source: 'protocol', terms: ['protocol']}]})}}]};
    },
    runSearch: async () => {searches++; return native;}
  });
  assert.equal(result.turn.status, 'complete'); assert.equal(modelCalls, 1); assert.equal(searches, 1);
  assert.equal(result.turn.answer.text, native.nativeAnswer.text);
  assert.deepEqual(result.turn.answer.citationMentions, native.nativeAnswer.citationMentions);
  assert.deepEqual(native, original);
  assertSourceFollowUps(result.turn.answer);
  assert.deepEqual(storedConversation(sql, result.conversation.id).turns[0].answer.followUps, result.turn.answer.followUps);
  const replay = await runDialogue({db, owner, input: {...input, question: plan.question, mode: 'search'}, callModel: noModel, runSearch: noSearch});
  assert.deepEqual(replay.turn.answer, result.turn.answer);
  assert.equal(modelCalls, 1); assert.equal(searches, 1);
});

test('follow-ups are saved during native recovery without synthesis or search replay', async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql), native = nativeResult();
  let reads = 0;
  const result = await recover(db, pending, {recoverSearchJob: async () => {reads++; return {status: 'completed', result: native};}});
  assert.equal(reads, 1); assert.equal(result.turn.status, 'complete');
  assert.equal(result.turn.answer.text, native.nativeAnswer.text);
  assert.deepEqual(result.turn.answer.citationMentions, native.nativeAnswer.citationMentions);
  assertSourceFollowUps(result.turn.answer);
  assert.deepEqual(storedConversation(sql, pending.id).turns[0].answer.followUps, result.turn.answer.followUps);
  const replay = await recover(db, pending, {recoverSearchJob: noSearch});
  assert.deepEqual(replay.conversation.turns[0].answer, result.turn.answer);
  assert.equal(reads, 1);
});

test('ordinary model follow-ups retain useful wording and deduplicate equivalent questions', async t => {
  const {db, sql} = fixture(t);
  const questions = ['Which protocol conditions affect the number of iterations?', 'Which protocol conditions affect the number of iterations？', 'Can you explain the protocol stopping criteria?'];
  const text = 'The protocol uses 50 iterations in its first stage.';
  let calls = 0;
  const result = await runDialogue({db, owner, input, callModel: async () => {
    calls++; return {model: 'test-model', result: text + '\n<followups>' + JSON.stringify(questions) + '</followups>'};
  }, runSearch: noSearch});
  assert.equal(calls, 1); assert.equal(result.turn.answer.text, text);
  assert.deepEqual(result.turn.answer.followUps, [questions[0], questions[2]]);
  assert.deepEqual(storedConversation(sql, result.conversation.id).turns[0].answer.followUps, result.turn.answer.followUps);
  const projected = await readConversation(db, result.conversation.id);
  assert.deepEqual(projected.conversation.turns[0].answer, result.turn.answer);
  assert.equal(calls, 1);
});

test('old conversation GET projects follow-ups only on its latest completed turn without a DB write', async t => {
  const {db, sql} = fixture(t), native = nativeResult();
  const session = await createResearchSession(db, owner, plan, async () => native);
  const conversation = seedPending(sql); delete conversation.pending; conversation.revision = 2; conversation.latestSessionId = session.id;
  const answer = groundedAnswer({text: native.nativeAnswer.text, citationMentions: native.nativeAnswer.citationMentions}, dialogueEvidence(session));
  conversation.turns = [
    {id: 'legacy-older-turn', requestId: 'legacy-older-request', question: 'What does the protocol report?', action: 'answer', status: 'complete', answer: structuredClone(answer)},
    {id: 'legacy-latest-turn', requestId: 'legacy-latest-request', question: 'Explain the protocol methods', action: 'answer', status: 'complete', answer: structuredClone(answer)}
  ];
  const original = JSON.stringify(conversation);
  sql.prepare('UPDATE research_sessions SET payload=? WHERE id=?').run(original, conversation.id);
  const result = await readConversation(db, conversation.id);
  assert.deepEqual(result.conversation.turns[0], conversation.turns[0]);
  assertSourceFollowUps(result.conversation.turns[1].answer);
  assert.equal(result.conversation.turns[1].answer.text, answer.text);
  assert.deepEqual(result.conversation.turns[1].answer.citationMentions, answer.citationMentions);
  assert.deepEqual(result.conversation.turns[1].answer.citations, answer.citations);
  assert.equal(sql.prepare('SELECT payload FROM research_sessions WHERE id=?').get(conversation.id).payload, original);
  assert.deepEqual(await readConversation(db, conversation.id), result);
});

for (const status of ['failed', 'cancelled']) test(`${status} recovery does not offer follow-ups or dispatch new work`, async t => {
  const {db, sql} = fixture(t), pending = seedPending(sql);
  let reads = 0;
  const result = await recover(db, pending, {recoverSearchJob: async () => {reads++; return {status};}});
  assert.equal(result.turn.status, 'error'); assert.deepEqual(result.turn.answer.followUps, []);
  assert.equal(reads, 1); assert.equal(rows(sql).length, 1);
  const original = rows(sql)[0].payload;
  assert.deepEqual((await readConversation(db, pending.id)).conversation.turns[0].answer.followUps, []);
  assert.equal(rows(sql)[0].payload, original);
});

test('ordinary model failure is not supplemented with follow-ups', async t => {
  const {db, sql} = fixture(t);
  let calls = 0;
  const result = await runDialogue({db, owner, input, callModel: async () => {calls++; throw new Error('model unavailable');}, runSearch: noSearch});
  assert.equal(calls, 1); assert.equal(result.turn.status, 'error');
  assert.deepEqual(result.turn.answer.followUps, []);
  assert.deepEqual(storedConversation(sql, result.conversation.id).turns[0].answer.followUps, []);
  assert.deepEqual((await readConversation(db, result.conversation.id)).conversation.turns[0].answer.followUps, []);
});
