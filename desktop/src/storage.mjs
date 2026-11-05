import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, chmodSync, existsSync, openSync, closeSync, fsyncSync} from 'node:fs';
import {join} from 'node:path';

const digest = value => createHash('sha256').update(value).digest('hex');
export function openLocalStorage(directory, migrations) {
  mkdirSync(directory, {recursive: true, mode: 0o700});
  const sqlite = new DatabaseSync(join(directory, 'knowhow.sqlite'));
  if (process.platform !== 'win32') chmodSync(join(directory, 'knowhow.sqlite'), 0o600);
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  sqlite.exec('CREATE TABLE IF NOT EXISTS desktop_migrations(name TEXT PRIMARY KEY, sha256 TEXT NOT NULL);');
  sqlite.exec('CREATE TABLE IF NOT EXISTS desktop_preferences(key TEXT PRIMARY KEY, value TEXT NOT NULL);');
  sqlite.exec('CREATE TABLE IF NOT EXISTS desktop_provider_key_resets(id TEXT PRIMARY KEY, owner TEXT NOT NULL, marked_at TEXT NOT NULL);');
  for (const name of readdirSync(migrations).filter(x => /^\d+_.+\.sql$/.test(x)).sort()) {
    const sql = readFileSync(join(migrations, name), 'utf8'), hash = digest(sql);
    const old = sqlite.prepare('SELECT sha256 FROM desktop_migrations WHERE name=?').get(name);
    if (old) { if (old.sha256 !== hash) throw Error('Local migration checksum changed'); continue; }
    sqlite.exec('BEGIN IMMEDIATE');
    try { sqlite.exec(sql); sqlite.prepare('INSERT INTO desktop_migrations VALUES (?,?)').run(name, hash); sqlite.exec('COMMIT'); }
    catch (error) { sqlite.exec('ROLLBACK'); sqlite.close(); throw error; }
  }
  // Old in-flight operations are no longer running after a process restart.
  // Never clear purge locks or resubmit a potentially billed request.
  sqlite.exec('DELETE FROM workspace_operations');
  class Statement {
    constructor(sql, values = []) { this.sql = sql; this.values = values; }
    bind(...values) { return new Statement(this.sql, values); }
    execute() {
      const statement = sqlite.prepare(this.sql), before = Number(sqlite.prepare('SELECT total_changes() AS n').get().n);
      const results = statement.columns().length ? statement.all(...this.values) : (statement.run(...this.values), []);
      const changes = Number(sqlite.prepare('SELECT total_changes() AS n').get().n) - before;
      return {success: true, results: results.map(row => ({...row})), meta: {changes}};
    }
    async all() { return this.execute(); }
    async run() { return this.execute(); }
    async first(column) { const row = this.execute().results[0]; return row ? (column ? row[column] : row) : null; }
  }
  const DB = {
    prepare: sql => new Statement(sql),
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try { const results = statements.map(s => s.execute()); sqlite.exec('COMMIT'); return results; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
  const objects = join(directory, 'attachments');
  mkdirSync(objects, {recursive: true, mode: 0o700});
  const objectPath = key => { if (typeof key !== 'string' || !key || key.length > 1000) throw Error('Invalid object key'); return join(objects, digest(key)); };
  const BUCKET = {
    async put(key, input) {
      const bytes = Buffer.from(input), target = objectPath(key), temp = join(objects, randomUUID() + '.tmp');
      if (bytes.length > 20 * 1024 * 1024) throw Error('Attachment exceeds local limit');
      writeFileSync(temp, bytes, {mode: 0o600, flag: 'wx'});
      try { renameSync(temp, target); } catch (error) { unlinkSync(temp); throw error; }
    },
    async get(key) {
      const path = objectPath(key); if (!existsSync(path)) return null;
      const bytes = readFileSync(path);
      return {size: bytes.length, body: bytes, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)};
    },
    async delete(key) { for (const k of Array.isArray(key) ? key : [key]) { try { unlinkSync(objectPath(k)); } catch (error) { if (error.code !== 'ENOENT') throw error; } } },
    async head(key) { const object = await this.get(key); return object ? {size: object.size} : null; },
  };
  async function prepareKeyRecovery() {
    // Existing ciphertext is retained in both the live row and a private backup.
    // Reset markers prevent it being advertised or used as a working credential.
    const rows = (await DB.prepare('SELECT * FROM ai_providers WHERE owner=?').bind('local-device').all()).results;
    const backups = join(directory, 'key-recovery-backups');
    mkdirSync(backups, {recursive: true, mode: 0o700});
    const fd = openSync(join(backups, 'provider-configs-' + randomUUID() + '.json'), 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify({version: 1, encryptedProviders: rows}, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
    await DB.batch(rows.map(row => DB.prepare('INSERT INTO desktop_provider_key_resets VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET marked_at=excluded.marked_at').bind(row.id, row.owner, new Date().toISOString())));
    return rows.length;
  }
  return {DB, BUCKET, prepareKeyRecovery, close: () => sqlite.close()};
}
