import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

export function sqliteD1(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  for (const migration of ['0000_lame_annihilus.sql', '0005_workspace_purge.sql']) {
    sql.exec(readFileSync(new URL(`../../drizzle/${migration}`, import.meta.url), 'utf8'));
  }
  const execute = statement => {
    const result = sql.prepare(statement.query).run(...statement.values);
    return {meta: {changes: Number(result.changes)}};
  };
  const db = {
    beforeBatch: null, afterBatch: null, beforeRun: null, beforeFirst: null, failBatchAt: -1,
    prepare(query) {
      return {bind(...values) {
        const statement = {
          query, values,
          async first() {
            await db.beforeFirst?.(statement);
            return sql.prepare(query).get(...values) ?? null;
          },
          async all() { return {results: sql.prepare(query).all(...values)}; },
          async run() { await db.beforeRun?.(statement); return execute(statement); },
        };
        return statement;
      }};
    },
    async batch(statements) {
      if (db.beforeBatch) {
        const hook = db.beforeBatch; db.beforeBatch = null;
        await hook();
      }
      let results;
      sql.exec('BEGIN');
      try {
        results = statements.map((statement, index) => {
          if (index === db.failBatchAt) throw new Error('injected transaction failure');
          return execute(statement);
        });
        sql.exec('COMMIT');
      } catch (error) { sql.exec('ROLLBACK'); throw error; }
      await db.afterBatch?.();
      return results;
    },
  };
  return {db, sql};
}

export function mockBucket() {
  const objects = new Map(), deleted = [];
  const bucket = {
    objects, deleted, afterPut: null, deleteError: null,
    async put(key, bytes) {
      objects.set(key, new Uint8Array(bytes));
      await bucket.afterPut?.(key);
    },
    async delete(key) {
      if (bucket.deleteError) throw bucket.deleteError;
      deleted.push(key); objects.delete(key);
    },
  };
  return bucket;
}
