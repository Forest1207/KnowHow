import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { readWorkspace, writeWorkspace } from '../lib/workspace-store.mjs';
import { beginWorkspaceOperation, endWorkspaceOperation } from '../lib/workspace-operations.mjs';
import { emptyState } from '../lib/pkm.mjs';

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  for (const path of ['0000_lame_annihilus.sql', '0005_workspace_purge.sql']) {
    sql.exec(readFileSync(new URL(`../drizzle/${path}`, import.meta.url), 'utf8'));
  }
  const db = {
    beforeWrite: null,
    prepare(query) {
      return { bind(...values) {
        return {
          async first() { return sql.prepare(query).get(...values) ?? null; },
          async run() {
            if (/INSERT INTO workspaces/.test(query) && db.beforeWrite) {
              const hook = db.beforeWrite;
              db.beforeWrite = null;
              await hook();
            }
            const result = sql.prepare(query).run(...values);
            return { meta: { changes: Number(result.changes) } };
          },
        };
      } };
    },
  };
  return { db, sql };
}
const conflict = { message: '资料库已在其他页面更新，请刷新后重试，未覆盖任何云端数据', status: 409 };
const stale = { message: '资料版本已变化，本次旧操作未保存', status: 409, code: 'workspace_purging' };
const state = label => ({ ...emptyState(), items: [{ id: label }] });

test('empty reads are fresh and side-effect free; first write is revision one', async t => {
  const { db, sql } = fixture(t);
  const first = await readWorkspace(db, 'alice');
  assert.deepEqual(first, { state: emptyState(), revision: 0 });
  first.state.items.push({ id: 'local' });
  assert.deepEqual(await readWorkspace(db, 'alice'), { state: emptyState(), revision: 0 });
  assert.equal(sql.prepare('SELECT count(*) AS n FROM workspaces').get().n, 0);
  const operation = await beginWorkspaceOperation(db, 'alice');
  const saved = await writeWorkspace(db, 'alice', state('one'), 0, operation);
  assert.deepEqual(saved, { state: state('one'), revision: 1 });
  assert.deepEqual(await readWorkspace(db, 'alice'), saved);
});

test('revision conflicts preserve payload and missing rows', async t => {
  const { db, sql } = fixture(t);
  const operation = await beginWorkspaceOperation(db, 'alice');
  await assert.rejects(writeWorkspace(db, 'alice', state('bad'), 3, operation), conflict);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM workspaces').get().n, 0);
  await writeWorkspace(db, 'alice', state('one'), 0, operation);
  await assert.rejects(writeWorkspace(db, 'alice', state('bad'), 0, operation), conflict);
  assert.deepEqual(await readWorkspace(db, 'alice'), { state: state('one'), revision: 1 });
  assert.deepEqual(await writeWorkspace(db, 'alice', state('two'), 1, operation), { state: state('two'), revision: 2 });
});

test('two live writers share a revision: exactly one succeeds, loser may retry fresh', async t => {
  const { db } = fixture(t);
  const one = await beginWorkspaceOperation(db, 'alice');
  const two = await beginWorkspaceOperation(db, 'alice');
  for (const revision of [0, 1]) {
    const results = await Promise.allSettled([
      writeWorkspace(db, 'alice', state('one'), revision, one),
      writeWorkspace(db, 'alice', state('two'), revision, two),
    ]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(results.find(r => r.status === 'rejected').reason.message, conflict.message);
    assert.equal((await readWorkspace(db, 'alice')).revision, revision + 1);
  }
  assert.equal((await writeWorkspace(db, 'alice', state('retry'), 2, two)).revision, 3);
});

test('operations cannot authorize another owner and owners have independent revisions', async t => {
  const { db } = fixture(t);
  const alice = await beginWorkspaceOperation(db, 'alice');
  const bob = await beginWorkspaceOperation(db, 'bob');
  await assert.rejects(writeWorkspace(db, 'bob', state('bad'), 0, alice), stale);
  await assert.rejects(writeWorkspace(db, 'bob', state('bad'), 0, { ...alice, owner: 'bob' }), stale);
  await writeWorkspace(db, 'alice', state('alice'), 0, alice);
  await writeWorkspace(db, 'bob', state('bob'), 0, bob);
  assert.deepEqual(await readWorkspace(db, 'alice'), { state: state('alice'), revision: 1 });
  assert.deepEqual(await readWorkspace(db, 'bob'), { state: state('bob'), revision: 1 });
});

test('missing, nonexistent, ended and stale operations are rejected', async t => {
  const { db, sql } = fixture(t);
  const operation = await beginWorkspaceOperation(db, 'alice');
  await assert.rejects(writeWorkspace(db, 'alice', state('bad'), 0, null), { message: '写入缺少操作上下文', status: 409 });
  await assert.rejects(writeWorkspace(db, 'alice', state('bad'), 0, { ...operation, id: 'missing' }), stale);
  await assert.rejects(writeWorkspace(db, 'alice', state('bad'), 0, { ...operation, epoch: -1 }), stale);
  await endWorkspaceOperation(db, operation);
  await assert.rejects(writeWorkspace(db, 'alice', state('bad'), 0, operation), stale);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM workspaces').get().n, 0);
});

for (const [label, mutate] of [
  ['blocked guard', sql => sql.exec("UPDATE workspace_guards SET blocked=1 WHERE owner='alice'")],
  ['advanced epoch', sql => sql.exec("UPDATE workspace_guards SET epoch=epoch+1 WHERE owner='alice'")],
  ['missing guard', sql => sql.exec("DELETE FROM workspace_guards WHERE owner='alice'")],
  ['ended operation', sql => sql.exec("DELETE FROM workspace_operations WHERE owner='alice'")],
  ['changed operation epoch', sql => sql.exec("UPDATE workspace_operations SET epoch=epoch+1 WHERE owner='alice'")],
]) {
  for (const exists of [false, true]) {
    test(`${label} between precheck and ${exists ? 'update' : 'insert'} cannot write`, async t => {
      const { db, sql } = fixture(t);
      const operation = await beginWorkspaceOperation(db, 'alice');
      if (exists) await writeWorkspace(db, 'alice', state('original'), 0, operation);
      const before = sql.prepare('SELECT * FROM workspaces').all();
      db.beforeWrite = () => mutate(sql);
      await assert.rejects(writeWorkspace(db, 'alice', state('bad'), exists ? 1 : 0, operation), stale);
      assert.deepEqual(sql.prepare('SELECT * FROM workspaces').all(), before);
    });
  }
}

test('competing write between precheck and write is a CAS conflict', async t => {
  const { db } = fixture(t);
  const one = await beginWorkspaceOperation(db, 'alice');
  const two = await beginWorkspaceOperation(db, 'alice');
  db.beforeWrite = () => writeWorkspace(db, 'alice', state('winner'), 0, two);
  await assert.rejects(writeWorkspace(db, 'alice', state('loser'), 0, one), conflict);
  assert.deepEqual(await readWorkspace(db, 'alice'), { state: state('winner'), revision: 1 });
});
