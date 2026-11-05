import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {openLocalStorage} from '../src/storage.mjs';
const migrations = resolve(import.meta.dirname, '../../drizzle');
test('SQLite D1 adapter preserves atomic batch, CAS counts, persistence and safe object keys', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'knowhow-storage-'));
  let store = openLocalStorage(directory, migrations);
  try {
    const db = store.DB;
    await db.prepare('INSERT INTO workspaces VALUES(?,?,?,?)').bind('local-device', '{}', 0, 'today').run();
    assert.equal((await db.prepare('UPDATE workspaces SET revision=revision+1 WHERE owner=? AND revision=?').bind('local-device', 0).run()).meta.changes, 1);
    assert.equal((await db.prepare('UPDATE workspaces SET revision=revision+1 WHERE owner=? AND revision=?').bind('local-device', 0).run()).meta.changes, 0);
    await assert.rejects(db.batch([
      db.prepare('UPDATE workspaces SET payload=?').bind('changed'),
      db.prepare('INSERT INTO workspaces VALUES(?,?,?,?)').bind('local-device', '{}', 0, 'today'),
    ]));
    assert.equal((await db.prepare('SELECT payload FROM workspaces').first()).payload, '{}');
    await store.BUCKET.put('../../escape', Buffer.from('local attachment'));
    assert.equal(Buffer.from(await (await store.BUCKET.get('../../escape')).arrayBuffer()).toString(), 'local attachment');
    assert.equal(readdirSync(join(directory, 'attachments')).length, 1);
    store.close(); store = openLocalStorage(directory, migrations);
    assert.equal(await store.DB.prepare('SELECT revision FROM workspaces').first('revision'), 1);
    assert.equal((await store.BUCKET.head('../../escape')).size, 16);
    await store.BUCKET.delete('../../escape'); assert.equal(await store.BUCKET.get('../../escape'), null);
    assert.ok(readFileSync(join(directory, 'knowhow.sqlite')).length > 0);
  } finally { store.close(); rmSync(directory, {recursive: true, force: true}); }
});
