import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {Log, LogLevel, Miniflare} from 'miniflare';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const origin = 'http://127.0.0.1:8787';
export const members = {
  alice: {id: 'local-api-alice', subject: 'local-api-subject-alice', role: 'owner', active: 1},
  bob: {id: 'local-api-bob', subject: 'local-api-subject-bob', role: 'member', active: 1},
  inactive: {id: 'local-api-inactive', subject: 'local-api-subject-inactive', role: 'member', active: 0},
};

// Bundle the real route and auth modules unchanged. Only the framework's method
// dispatch is represented here; no test-only identity path exists in app code.
const worker = build({
  stdin: {
    contents: `import * as route from './app/api/[...path]/route.ts';
      export default {fetch(request) {
        const handler = route[request.method];
        return handler ? handler(request) : new Response(null, {status: 405});
      }};`,
    resolveDir: root, sourcefile: 'api-integration-worker.ts', loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022',
  conditions: ['workerd', 'worker', 'browser'], external: ['cloudflare:workers', 'node:*'],
  logLevel: 'silent',
}).then(result => result.outputFiles[0].text);

export async function createAPI(t) {
  const outbound = [];
  const runtime = new Miniflare({
    modules: [{type: 'ESModule', path: 'api-integration-worker.mjs', contents: await worker}],
    compatibilityDate: '2026-05-15', compatibilityFlags: ['nodejs_compat'],
    d1Databases: ['DB'], r2Buckets: ['BUCKET'],
    // No persist paths or deployment bindings: each test owns fresh local data.
    d1Persist: false, r2Persist: false, cf: false, port: 0,
    log: new Log(LogLevel.NONE),
    outboundService(request) {
      outbound.push(request.url);
      return new Response('External network is unavailable in API integration tests', {status: 599});
    },
  });
  t.after(async () => {
    try { assert.deepEqual(outbound, [], 'integration tests must never invoke external services'); }
    finally { await runtime.dispose(); }
  });
  const db = await runtime.getD1Database('DB');
  const bucket = await runtime.getR2Bucket('BUCKET');
  const migrations = new URL('../../drizzle/', import.meta.url);
  for (const name of (await readdir(migrations)).filter(value => value.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(name, migrations), 'utf8');
    await db.batch(sql.split('--> statement-breakpoint').filter(value => value.trim()).map(value => db.prepare(value)));
  }
  for (const member of Object.values(members)) {
    await db.batch([
      db.prepare('INSERT INTO members(id,role,active,created_at) VALUES(?,?,?,?)')
        .bind(member.id, member.role, member.active, Date.now()),
      db.prepare('INSERT INTO identities(id,member_id,provider,subject,email) VALUES(?,?,?,?,?)')
        .bind(`chatgpt:${member.subject}`, member.id, 'chatgpt', member.subject, `${member.id}@example.test`),
    ]);
  }
  function request(path, {as = 'alice', method = 'GET', json, body, headers = {}, ...options} = {}) {
    const h = new Headers(headers);
    if (as) {
      const member = members[as];
      h.set('oai-authenticated-user-id', member?.subject || as);
      h.set('oai-authenticated-user-email', `${member?.id || as}@example.test`);
    }
    if (!['GET', 'HEAD'].includes(method) && !h.has('origin')) h.set('origin', origin);
    if (json !== undefined) { h.set('content-type', 'application/json'); body = JSON.stringify(json); }
    return runtime.dispatchFetch(`${origin}${path}`, {method, headers: h, body, ...options});
  }
  async function json(path, options, status = 200) {
    const response = await request(path, options);
    const data = await response.json();
    assert.equal(response.status, status, `${options?.method || 'GET'} ${path}: ${JSON.stringify(data)}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    return data;
  }
  async function idle() {
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM workspace_operations').first()).n, 0,
      'every completed API request releases its workspace operation');
  }
  async function seedWorkspace(as, state, revision = 1) {
    // Fixture setup only, used for server-generated discovery/provenance data.
    await db.prepare('INSERT INTO workspaces(owner,payload,revision,updated_at) VALUES(?,?,?,?)')
      .bind(members[as].id, JSON.stringify(state), revision, new Date().toISOString()).run();
  }
  return {request, json, db, bucket, idle, seedWorkspace};
}

export const item = id => ({
  id, title: id, type: 'article', authors: '', date: '', doi: '', url: '',
  abstract: '', note: '', tags: [], collectionIds: [], links: [], attachments: [], versions: [],
});

export function pdfFixture() {
  const text = 'Synthetic local PDF text';
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let source = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(source.length);
    source += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = source.length;
  source += `xref\n0 6\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  source += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return {bytes: new TextEncoder().encode(source), text};
}
