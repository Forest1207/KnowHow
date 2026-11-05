import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, existsSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {randomBytes, createCipheriv, createDecipheriv} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startLocalServer} from '../src/server.mjs';
import {createKeyVault} from '../src/key-vault.mjs';
import {decrypt} from '../../lib/providers.mjs';
const nativeFetch = globalThis.fetch;
function storageForOS() {
  const key = randomBytes(32);
  return {isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'test_keyring',
    encryptString(value) { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([cipher.update(value), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), body]); },
    decryptString(value) { const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12)); cipher.setAuthTag(value.subarray(12, 28)); return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString(); },
  };
}
test('unreadable OS key leaves library usable; confirmed recovery backs up ciphertext and requires individual reentry', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'knowhow-recovery-')), buildDir = resolve(import.meta.dirname, '../build');
  const firstVault = createKeyVault({directory, safeStorage: storageForOS(), confirmRecovery: async () => false});
  const initial = firstVault.load(), oldFile = readFileSync(join(directory, 'provider-key.os-protected'));
  const firstSecret = 'old-api-key-no-plain-backup', secondSecret = 'second-old-api-key', replacement = 'new-api-key-entered-by-user';
  let server = await startLocalServer({dataDir: directory, buildDir, encryptionKey: initial.key, keyStorage: firstVault, fetchImpl: async () => { throw Error('no network'); }});
  async function call(path, data, method = data === undefined ? 'GET' : 'POST') {
    const response = await nativeFetch(server.origin + path, {method, headers: {'x-knowhow-desktop': server.token, origin: server.origin, 'content-type': 'application/json'}, ...(data === undefined ? {} : {body: JSON.stringify(data)})});
    return {status: response.status, data: await response.json().catch(() => null)};
  }
  try {
    const config = {name: 'Saved provider', model: 'model', protocol: 'openai', baseUrl: 'https://api.example.com/v1'};
    const first = await call('/api/providers', {...config, apiKey: firstSecret});
    const id = first.data.providers[0].id;
    await call('/api/providers', {...config, name: 'Other provider', apiKey: secondSecret});
    await call('/api/providers/activate', {id});
    const state = (await call('/api/state')).data;
    state.state.notes = [{id: 'retained-note', body: 'Local data must survive key recovery.', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()}];
    await call('/api/state', {state: state.state, revision: state.revision}, 'PUT');
    await server.close();
    let consent = false;
    const nextVault = createKeyVault({directory, safeStorage: storageForOS(), confirmRecovery: async () => consent});
    assert.deepEqual(nextVault.load(), {key: '', status: 'recovery_required'});
    server = await startLocalServer({dataDir: directory, buildDir, encryptionKey: '', keyStorage: nextVault, fetchImpl: async () => { throw Error('no network'); }});
    assert.equal((await call('/api/state')).data.state.notes[0].id, 'retained-note');
    assert.equal((await call('/api/desktop/status')).data.keyStorageStatus, 'recovery_required');
    assert.ok((await call('/api/providers')).data.providers.every(p => p.hasKey === false));
    assert.equal((await call('/api/providers/test', {id})).status, 409);
    assert.equal((await call('/api/desktop/key-recovery', {confirmed: true})).data.reason, 'cancelled');
    assert.deepEqual(readFileSync(join(directory, 'provider-key.os-protected')), oldFile);
    assert.equal(existsSync(join(directory, 'key-recovery-backups')), false);
    consent = true;
    const recovery = await call('/api/desktop/key-recovery', {confirmed: true});
    assert.deepEqual(recovery.data, {recovered: true, providersNeedingKeys: 2});
    assert.equal(JSON.stringify(recovery.data).includes('key'), false);
    const backupFiles = readdirSync(join(directory, 'key-recovery-backups'));
    const backupKey = backupFiles.find(name => name.endsWith('.os-protected'));
    assert.deepEqual(readFileSync(join(directory, 'key-recovery-backups', backupKey)), oldFile);
    const encryptedBackup = readFileSync(join(directory, 'key-recovery-backups', backupFiles.find(name => name.endsWith('.json'))), 'utf8');
    assert.equal(JSON.parse(encryptedBackup).encryptedProviders.length, 2);
    assert.ok(!encryptedBackup.includes(firstSecret) && !encryptedBackup.includes(secondSecret));
    assert.equal((await call('/api/desktop/status')).data.secureKeyStorage, true);
    assert.equal((await call('/api/providers', {...config, id})).status, 409);
    assert.equal((await call('/api/providers/test', {id})).status, 409);
    assert.ok((await call('/api/providers')).data.providers.every(p => p.hasKey === false));
    const updated = await call('/api/providers', {...config, id, apiKey: replacement});
    assert.equal(updated.status, 200); assert.equal(updated.data.providers.find(p => p.id === id).hasKey, true);
    assert.equal((await call('/api/desktop/status')).data.providersNeedingKeys, 1);
    assert.equal((await call('/api/state')).data.state.notes[0].id, 'retained-note');
    await server.close();
    const restored = nextVault.load(); assert.equal(restored.status, 'available');
    const db = new DatabaseSync(join(directory, 'knowhow.sqlite'));
    const saved = db.prepare('SELECT encrypted_key FROM ai_providers WHERE id=?').get(id); db.close();
    assert.equal(await decrypt({PKM_PROVIDER_ENCRYPTION_KEY: restored.key}, 'local-device', id, saved.encrypted_key), replacement);
    server = await startLocalServer({dataDir: directory, buildDir, encryptionKey: restored.key, keyStorage: nextVault, fetchImpl: async () => { throw Error('no network'); }});
    assert.equal((await call('/api/desktop/status')).data.providersNeedingKeys, 1);
    assert.equal((await call('/api/state')).data.state.notes[0].id, 'retained-note');
  } finally { await server.close(); rmSync(directory, {recursive: true, force: true}); }
});
