import assert from 'node:assert/strict';
import test from 'node:test';
import {sqliteD1} from './test-support/sqlite-d1.mjs';
import {beginWorkspaceOperation, assertWorkspaceOperation, endWorkspaceOperation} from '../lib/workspace-operations.mjs';

const stale = {status: 409, code: 'workspace_purging', message: '资料版本已变化，本次旧操作未保存'};

test('workspace operation remains valid only for its live owner/id/epoch tuple', async t => {
  const {db} = sqliteD1(t);
  const alice = await beginWorkspaceOperation(db, 'alice');
  const bob = await beginWorkspaceOperation(db, 'bob');
  await assertWorkspaceOperation(db, alice);
  await assertWorkspaceOperation(db, bob);
  await assert.rejects(assertWorkspaceOperation(db, {...alice, id: 'missing'}), stale);
  await assert.rejects(assertWorkspaceOperation(db, {...alice, owner: 'bob'}), stale);
  await assert.rejects(assertWorkspaceOperation(db, {...alice, epoch: alice.epoch + 1}), stale);
  await endWorkspaceOperation(db, alice);
  await assert.rejects(assertWorkspaceOperation(db, alice), stale);
  await assertWorkspaceOperation(db, bob);
});

for (const [label, statement] of [
  ['blocked workspace', "UPDATE workspace_guards SET blocked=1 WHERE owner='alice'"],
  ['advanced workspace epoch', "UPDATE workspace_guards SET epoch=epoch+1 WHERE owner='alice'"],
  ['removed workspace guard', "DELETE FROM workspace_guards WHERE owner='alice'"],
  ['ended operation', "DELETE FROM workspace_operations WHERE owner='alice'"],
  ['changed operation owner', "UPDATE workspace_operations SET owner='other' WHERE owner='alice'"],
  ['changed operation epoch', "UPDATE workspace_operations SET epoch=epoch+1 WHERE owner='alice'"],
]) {
  test(`in-flight work rejects ${label} before starting another side effect`, async t => {
    const {db, sql} = sqliteD1(t);
    const operation = await beginWorkspaceOperation(db, 'alice');
    sql.exec(statement);
    let effects = 0;
    await assert.rejects((async () => {await assertWorkspaceOperation(db, operation); effects++;})(), stale);
    assert.equal(effects, 0);
  });
}

test('missing operation keeps the existing error contract', async t => {
  const {db} = sqliteD1(t);
  await assert.rejects(assertWorkspaceOperation(db, null), {status: 409, message: '写入缺少操作上下文'});
});
