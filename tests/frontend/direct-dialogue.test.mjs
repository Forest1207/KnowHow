import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {buildProjectContext} from '../../lib/research-projects.mjs';
import {runDialogue} from '../../lib/research-dialogue.mjs';
import {persistentCreate} from '../../lib/research-store.mjs';

const migration = readFileSync(new URL('../../drizzle/0009_research_dialogue.sql', import.meta.url), 'utf8');
const paper = '[第 1 页]\n' + 'study material '.repeat(1000) + '\n[第 17 页]\nValidation AUC was 0.846.';
const fileId = 'chatfile-direct';
const owner = 'reader';

// Exercise actual D1 statements and version checks on an isolated SQLite connection.
function database(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(migration);
  return {
    prepare(source) {
      const statement = sql.prepare(source);
      return {bind: (...args) => ({
        first: () => statement.get(...args) ?? null,
        all: () => ({results: statement.all(...args)}),
        run: () => ({meta: statement.run(...args)})
      })};
    },
    batch(queries) {
      sql.exec('BEGIN');
      try {
        const results = queries.map(query => query.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

async function fixture(t, {fileOwner = owner, fileConversation = 'chat-alpha', projectBinding = null} = {}) {
  const db = database(t);
  const now = new Date().toISOString();
  const {conversation} = await persistentCreate(db, owner, {
    id: 'chat-alpha', kind: 'conversation', title: 'Methods', turns: [], projectBinding,
    revision: 0, latestSessionId: null, createdAt: now, updatedAt: now
  });
  const pages = [{page: 17, excerpt: 'Validation AUC was 0.846.', contextId: 'pqac-p17'}];
  db.prepare(`INSERT INTO research_chat_files(id,owner,conversation_id,name,mime,object_key,text,pages,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`)
    .bind(fileId, fileOwner, fileConversation, 'results.pdf', 'application/pdf', 'test-object', paper,
      JSON.stringify(pages), Date.now()).run();
  const calls = [];
  let revision = conversation.revision;
  async function ask(question, answer, extra = {}) {
    const input = {
      requestId: crypto.randomUUID(), confirmed: true, mode: 'auto', answerStyle: 'auto',
      expectedProviderId: 'p', expectedModel: 'demo', expectedBaseUrl: 'https://example.org',
      conversationId: conversation.id, revision, question, projectBinding, ...extra
    };
    const result = await runDialogue({
      db, owner, input,
      projectContextResolver:async binding=>buildProjectContext({
        topics:[{id:'t1', title:'星系研究', question:'星系如何演化？'}]
      },binding).text,
      callModel: async (messages, _input, options) => {
        calls.push({messages, options});
        return {model: 'demo', result: answer};
      },
      runSearch: () => assert.fail('Unexpected literature search'),
      runWeb: () => assert.fail('Unexpected web search')
    });
    revision = result.conversation.revision;
    return result.turn;
  }
  return {ask, calls};
}

function assertDirect({messages, options = {}}, question) {
  assert.ok(messages.every(m => ['user', 'assistant'].includes(m.role)));
  assert.equal(options.tools?.length ?? 0, 0);
  assert.equal(options.toolChoice, undefined);
  assert.deepEqual(messages.at(-1), {role: 'user', content: question});
}

test('ordinary auto chat passes just the user question and leaves bracketed numbers alone', async t => {
  const {ask, calls} = await fixture(t);
  const question = '为什么数组从 0 开始？';
  const answer = '偏移量从 0 开始，最后一项是 values[99]。';
  const turn = await ask(question, answer);
  assert.equal(calls.length, 1);
  assertDirect(calls[0], question);
  assert.equal(calls[0].messages.length, 1);
  assert.equal(turn.status, 'complete');
  assert.equal(turn.answer.text, answer);
  assert.deepEqual(turn.answer.citations, []);
  assert.deepEqual(turn.answer.followUps, []);
});

test('stored paper reaches a short follow-up once, together with the actual prior exchange', async t => {
  const {ask, calls} = await fixture(t);
  const question = '这篇论文用什么评价模型？', answer = '文中报告了 AUC，参见原文 [99]。';
  const first = await ask(question, answer, {attachmentId: fileId});
  assert.equal(first.status, 'complete');
  assert.equal(first.answer.text, answer);
  assert.deepEqual(first.answer.followUps, []);
  assertDirect(calls[0], question);
  const follow = 'AUC是什么？';
  const second = await ask(follow, '这里是 ROC 曲线下面积。');
  assert.equal(second.status, 'complete');
  assert.deepEqual(second.answer.followUps, []);
  assert.equal(calls.length, 2);
  assertDirect(calls[1], follow);
  for (const {messages} of calls) {
    const content = messages.map(m => m.content).join('\n');
    assert.ok(content.includes(paper), 'must not discard the paper after 12,000 characters');
    assert.equal(content.split('Validation AUC was 0.846.').length, 2, 'pass the paper exactly once');
  }
  assert.deepEqual(calls[1].messages.slice(-3), [
    {role: 'user', content: question},
    {role: 'assistant', content: answer},
    {role: 'user', content: follow}
  ]);
});

test('legacy context-only paper survives a follow-up without a stored attachment ID', async t => {
  const {ask, calls} = await fixture(t);
  const first = await ask('文中第 17 页报告了什么？', '验证集 AUC 是 0.846。', {fileName: 'old.pdf', context: paper});
  assert.equal(first.status, 'complete');
  assertDirect(calls[0], '文中第 17 页报告了什么？');
  const next = await ask('这个指标是什么？', '它衡量模型对两类样本的区分能力。');
  assert.equal(next.status, 'complete');
  assert.equal(calls.length, 2);
  for (const {messages} of calls) assert.ok(messages.some(m => m.role === 'user' && m.content.includes(paper)));
  assertDirect(calls[1], '这个指标是什么？');
});

for (const [key, binding] of [['owner', {fileOwner: 'someone-else'}], ['conversation', {fileConversation: 'chat-beta'}]]) {
  test('rejects a paper belonging to another ' + key + ' before dispatch', async t => {
    const {ask, calls} = await fixture(t, binding);
    await assert.rejects(ask('解释这篇论文。', 'Unexpected answer', {attachmentId: fileId}), {status: 404});
    assert.equal(calls.length, 0);
  });
}

test('a failed turn does not become a user message and an empty file-only turn does not auto-submit',async t=>{
  const {ask,calls}=await fixture(t);
  await assert.rejects(ask(' ','no',{context:paper}),{status:400});
  assert.equal(calls.length,0);
  const failed=await ask('第一次失败了。','');
  assert.equal(failed.status,'error');
  const next=await ask('继续','好。');
  assert.equal(next.status,'complete');
  assert.deepEqual(calls[1].messages,[{role:'user',content:'继续'}]);
});

test('linked project chat supplies only project fields and the raw question',async t=>{
  const {ask,calls}=await fixture(t,{projectBinding:{id:'t1',questionId:'core'}});
  const question='这个问题该如何理解？';
  const reply=await ask(question,'可以从质量和形态开始。');
  assert.equal(reply.status,'complete');
  assertDirect(calls[0],question);
  assert.equal(calls[0].messages.length,2);
  assert.deepEqual(calls[0].messages[0].content.trim().split('\n').map(line=>JSON.parse(line)),[
    {研究项目:'星系研究'}, {问题:'星系如何演化？',状态:'研究中',类型:'question'}
  ]);
});
