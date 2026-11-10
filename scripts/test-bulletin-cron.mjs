import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sqliteD1} from './test-support/sqlite-d1.mjs';
import {emptyState} from '../lib/pkm.mjs';
import {beginWorkspaceOperation, endWorkspaceOperation} from '../lib/workspace-operations.mjs';
import {readWorkspace, writeWorkspace} from '../lib/workspace-store.mjs';
import {runBulletinCron} from '../lib/bulletin-cron.mjs';

const owner = 'alice';
const articleResponse = () => Response.json({message: {items: [{DOI: '10.1234/example', title: ['Example paper'], type: 'journal-article', published: {'date-parts': [[2026, 11, 10]]}}]}});
const outstanding = sql => sql.prepare('SELECT count(*) AS n FROM workspace_operations').get().n;
async function fixture(t) {
  const {db, sql} = sqliteD1(t), operation = await beginWorkspaceOperation(db, owner);
  const current = await writeWorkspace(db, owner, {...emptyState(), autoBulletin: {enabled: true, field: 'cns', days: 30, feeds: []}}, 0, operation);
  await endWorkspaceOperation(db, operation);
  return {db, sql, current};
}

test('bulletin saves under an active operation and always releases it', async t => {
  const {db, sql} = await fixture(t);
  const summary = await runBulletinCron(db, {fetchImpl: async () => {
    assert.equal(outstanding(sql), 1);
    return articleResponse();
  }});
  assert.deepEqual({owners: summary.owners, updated: summary.updated, added: summary.added, skipped: summary.skipped}, {owners: 1, updated: 1, added: 1, skipped: 0});
  assert.equal((await readWorkspace(db, owner)).revision, 2);
  assert.equal(outstanding(sql), 0);
});

test('blocked owners are skipped without fetching or changing workspace', async t => {
  const {db, sql, current} = await fixture(t);
  sql.exec('UPDATE workspace_guards SET blocked=1');
  const summary = await runBulletinCron(db, {fetchImpl: async () => { assert.fail('blocked owner fetched'); }});
  assert.equal(summary.updated, 0);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.details[0].conflict, true);
  assert.deepEqual(await readWorkspace(db, owner), current);
  assert.equal(outstanding(sql), 0);
});

for (const change of ['epoch', 'end']) {
  test(`operation ${change} during bulletin fetch prevents save`, async t => {
    const {db, sql, current} = await fixture(t);
    let changed = false;
    const summary = await runBulletinCron(db, {fetchImpl: async () => {
      if (!changed) {
        changed = true;
        sql.exec(change === 'epoch' ? 'UPDATE workspace_guards SET epoch=epoch+1' : 'DELETE FROM workspace_operations');
      }
      return articleResponse();
    }});
    assert.equal(summary.updated, 0);
    assert.equal(summary.details[0].conflict, true);
    assert.deepEqual(await readWorkspace(db, owner), current);
    assert.equal(outstanding(sql), 0);
  });
}

test('concurrent bulletins commit only one copy of fetched articles', async t => {
  const {db, sql} = await fixture(t);
  const summaries = await Promise.all([runBulletinCron(db, {fetchImpl: articleResponse}), runBulletinCron(db, {fetchImpl: articleResponse})]);
  assert.equal(summaries.reduce((sum, summary) => sum + summary.updated, 0), 1);
  assert.equal(summaries.reduce((sum, summary) => sum + summary.added, 0), 1);
  const saved = await readWorkspace(db, owner);
  assert.equal(saved.state.items.length, 1);
  assert.equal(saved.revision, 2);
  assert.equal(outstanding(sql), 0);
});

test('foreground write during bulletin fetch wins without being overwritten', async t => {
  const {db, sql, current} = await fixture(t);
  let foreground;
  const summary = await runBulletinCron(db, {fetchImpl: async () => {
    if (!foreground) {
      const operation = await beginWorkspaceOperation(db, owner);
      foreground = await writeWorkspace(db, owner, {...current.state, items: [{id: 'manual', title: 'Manual entry'}]}, current.revision, operation);
      await endWorkspaceOperation(db, operation);
    }
    return articleResponse();
  }});
  assert.equal(summary.updated, 0);
  assert.equal(summary.details[0].conflict, true);
  assert.deepEqual(await readWorkspace(db, owner), foreground);
  assert.equal(outstanding(sql), 0);
});

test('bulletin rereads workspace after acquiring operation, never reviving a stale owner-list snapshot', async t => {
  const {db, sql} = await fixture(t);
  const fresh = emptyState();
  db.beforeRun = statement => {
    if (statement.query.startsWith('INSERT INTO workspace_operations')) {
      sql.exec('UPDATE workspace_guards SET epoch=epoch+1');
      sql.prepare('UPDATE workspaces SET payload=?,revision=1').run(JSON.stringify(fresh));
    }
  };
  const summary = await runBulletinCron(db, {fetchImpl: async () => { assert.fail('stale configuration fetched'); }});
  assert.equal(summary.updated, 0);
  assert.deepEqual(await readWorkspace(db, owner), {state: fresh, revision: 1});
  assert.equal(outstanding(sql), 0);
});

test('database write failure still releases bulletin operation', async t => {
  const {db, sql, current} = await fixture(t);
  db.beforeRun = statement => { if (statement.query.includes('INSERT INTO workspaces')) throw new Error('database unavailable'); };
  await assert.rejects(runBulletinCron(db, {fetchImpl: articleResponse}), /database unavailable/);
  assert.equal(outstanding(sql), 0);
  assert.deepEqual(await readWorkspace(db, owner), current);
});

test('disabled and malformed workspaces leave no operation behind', async t => {
  const {db, sql} = await fixture(t);
  sql.exec("UPDATE workspaces SET payload='invalid json'");
  const summary = await runBulletinCron(db);
  assert.equal(summary.skipped, 1);
  assert.equal(outstanding(sql), 0);
});
