import { emptyState } from './pkm.mjs';

const fail = (message, extra = {}) => {
  throw Object.assign(new Error(message), { status: 409, ...extra });
};
const staleOperation = () => fail('资料版本已变化，本次旧操作未保存', { code: 'workspace_purging' });

// Both the operation lease and its guard must still belong to this owner.
// This precheck gives useful errors; the write repeats all checks atomically.
async function assertWritable(db, owner, operation) {
  if (!operation) fail('写入缺少操作上下文');
  if (operation.owner !== owner) staleOperation();
  const active = await db.prepare(`
    SELECT o.id FROM workspace_operations o
    JOIN workspace_guards g ON g.owner=o.owner AND g.epoch=o.epoch
    WHERE o.id=? AND o.owner=? AND o.epoch=? AND g.blocked=0
  `).bind(operation.id, owner, operation.epoch).first();
  if (!active) staleOperation();
}

export async function readWorkspace(db, owner) {
  const row = await db.prepare('SELECT payload,revision FROM workspaces WHERE owner=?').bind(owner).first();
  return row ? { state: JSON.parse(row.payload), revision: row.revision } : { state: emptyState(), revision: 0 };
}

function prepareWrite(db, owner, state, revision, operation, condition = {sql: '1', args: []}) {
  const now = new Date().toISOString();
  // INSERT ... SELECT + UPSERT is one statement: a purge, ended operation,
  // epoch change, or competing writer cannot slip between validation and save.
  // A missing workspace represents revision zero, never any later revision.
  return db.prepare(`
    INSERT INTO workspaces(owner,payload,revision,updated_at)
    SELECT ?,?,1,? FROM workspace_operations o
    JOIN workspace_guards g ON g.owner=o.owner AND g.epoch=o.epoch
    WHERE o.id=? AND o.owner=? AND o.epoch=? AND g.blocked=0
      AND (?=0 OR EXISTS (SELECT 1 FROM workspaces WHERE owner=? AND revision=?))
      AND (${condition.sql})
    ON CONFLICT(owner) DO UPDATE SET
      payload=excluded.payload, revision=workspaces.revision+1, updated_at=excluded.updated_at
    WHERE workspaces.revision=?
  `).bind(owner, JSON.stringify(state), now, operation.id, owner, operation.epoch,
    revision, owner, revision, ...condition.args, revision);
}

async function savedWorkspace(db, owner, state, revision, operation, result) {
  if (result.meta.changes !== 1) {
    await assertWritable(db, owner, operation);
    fail('资料库已在其他页面更新，请刷新后重试，未覆盖任何云端数据');
  }
  return { state, revision: revision + 1 };
}

export async function writeWorkspace(db, owner, state, revision, operation) {
  await assertWritable(db, owner, operation);
  const result = await prepareWrite(db, owner, state, revision, operation).run();
  return savedWorkspace(db, owner, state, revision, operation, result);
}

// D1 executes a batch in a transaction. The single dependent mutation must use
// changes()=1 to run only when the preceding workspace CAS succeeded. Its row
// prerequisites belong in condition, so a failed metadata statement rolls back
// the workspace, and a lost CAS never changes metadata.
export async function writeWorkspaceWithMutation(db, owner, state, revision, operation, {condition, mutation}) {
  await assertWritable(db, owner, operation);
  const [result] = await db.batch([
    prepareWrite(db, owner, state, revision, operation, condition),
    mutation,
  ]);
  return savedWorkspace(db, owner, state, revision, operation, result);
}
