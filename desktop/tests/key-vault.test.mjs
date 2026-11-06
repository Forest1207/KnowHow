import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKeyVault} from '../src/key-vault.mjs';

// A deterministic-interface encrypted mock, not a test of Windows DPAPI.
function storage() {
  const secret = randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString(value) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', secret, iv);
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    },
    decryptString(bytes) {
      const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    }
  };
}
function setup(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'knowhow-vault-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const safeStorage = storage();
  const path = join(directory, 'provider-key.os-protected');
  const original = Buffer.from('old OS ciphertext: cannot decrypt here\x00\xff', 'latin1');
  if (options.existing !== false) writeFileSync(path, original, {mode: 0o600});
  // Use the real filesystem's platform by default; Windows has no POSIX mode bits.
  const vault = createKeyVault({directory, safeStorage, confirmRecovery: async () => true, ...options});
  return {directory, safeStorage, path, original, vault};
}

test('decrypt mismatch disables model keys without throwing or changing files', t => {
  const {vault, path, original, directory} = setup(t);
  assert.deepEqual(vault.load(), {key: '', status: 'recovery_required'});
  assert.deepEqual(vault.getState(), {status: 'recovery_required'});
  assert.deepEqual(readFileSync(path), original);
  assert.deepEqual(readdirSync(directory), ['provider-key.os-protected']);
});

test('invalid decrypted format also preserves the original', t => {
  const {vault, safeStorage, path} = setup(t);
  const invalid = safeStorage.encryptString('not a root key');
  writeFileSync(path, invalid);
  assert.deepEqual(vault.load(), {key: '', status: 'recovery_required'});
  assert.deepEqual(readFileSync(path), invalid);
});

test('cancellation neither prepares nor backs up or replaces', async t => {
  const {vault, path, original, directory} = setup(t, {confirmRecovery: async () => false});
  vault.load();
  let prepared = false;
  assert.deepEqual(await vault.recover({prepare: () => { prepared = true; }}), {recovered: false, reason: 'cancelled'});
  assert.equal(prepared, false);
  assert.deepEqual(readFileSync(path), original);
  assert.equal(readdirSync(directory).length, 1);
});

test('successful recovery backs up exact ciphertext before prepare and stores no plaintext key', async t => {
  const {vault, path, original, directory, safeStorage} = setup(t);
  vault.load();
  const backups = join(directory, 'key-recovery-backups');
  let prepared = 0;
  const result = await vault.recover({prepare: async () => {
    prepared++;
    assert.deepEqual(readFileSync(path), original);
    const files = readdirSync(backups);
    assert.equal(files.length, 1);
    assert.deepEqual(readFileSync(join(backups, files[0])), original);
  }});
  assert.equal(result.recovered, true);
  assert.equal(prepared, 1);
  assert.match(result.key, /^[a-f0-9]{64}$/);
  const saved = readFileSync(path);
  assert.equal(saved.includes(Buffer.from(result.key)), false);
  assert.equal(safeStorage.decryptString(saved), result.key);
  assert.deepEqual(vault.load(), {key: result.key, status: 'available'});
  assert.deepEqual(await vault.recover({prepare: () => assert.fail('must not prepare again')}), {recovered: false, reason: 'failed'});
  assert.equal(readdirSync(backups).length, 1);
  if (process.platform !== 'win32') {
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(statSync(backups).mode & 0o777, 0o700);
    assert.equal(statSync(join(backups, readdirSync(backups)[0])).mode & 0o777, 0o600);
  }
});

test('failed prepare retains both original and backup, allowing retry', async t => {
  const {vault, path, original, directory} = setup(t);
  vault.load();
  assert.deepEqual(await vault.recover({prepare: async () => { throw Error('SQLite unavailable'); }}), {recovered: false, reason: 'failed'});
  assert.deepEqual(readFileSync(path), original);
  const backups = join(directory, 'key-recovery-backups');
  assert.deepEqual(readFileSync(join(backups, readdirSync(backups)[0])), original);
  assert.equal(vault.getState().status, 'recovery_required');
  assert.equal((await vault.recover({prepare: async () => {}})).recovered, true);
  assert.equal(readdirSync(backups).length, 2);
});

test('unavailable or missing safeStorage never writes a key', async t => {
  for (const safeStorage of [undefined, {}, {...storage(), isEncryptionAvailable: () => false}]) {
    const {vault, directory} = setup(t, {existing: false, safeStorage});
    assert.deepEqual(vault.load(), {key: '', status: 'unavailable'});
    assert.equal((await vault.recover({prepare: () => assert.fail()})).recovered, false);
    assert.deepEqual(readdirSync(directory), []);
  }
});

test('Linux basic_text or missing backend detection never writes a key', async t => {
  for (const safeStorage of [{...storage(), getSelectedStorageBackend: () => 'basic_text'}, {...storage(), getSelectedStorageBackend: undefined}]) {
    const {vault, directory} = setup(t, {existing: false, safeStorage, platform: 'linux'});
    assert.deepEqual(vault.load(), {key: '', status: 'unavailable'});
    assert.equal((await vault.recover({prepare: () => assert.fail()})).recovered, false);
    assert.deepEqual(readdirSync(directory), []);
  }
});

test('Windows mocked storage supports creation and recovery without a Linux backend API', async t => {
  for (const existing of [false, true]) {
    const safeStorage = {...storage(), getSelectedStorageBackend: undefined};
    const {vault, path, original, directory} = setup(t, {existing, safeStorage, platform: 'win32'});
    let result = vault.load();
    if (existing) {
      assert.deepEqual(result, {key: '', status: 'recovery_required'});
      let prepared = 0;
      const recovered = await vault.recover({prepare: async () => {
        prepared++;
        const backups = join(directory, 'key-recovery-backups');
        const files = readdirSync(backups);
        assert.equal(files.length, 1);
        assert.deepEqual(readFileSync(join(backups, files[0])), original);
        assert.deepEqual(readFileSync(path), original);
      }});
      assert.equal(recovered.recovered, true);
      assert.equal(prepared, 1);
      result = {key: recovered.key, status: 'available'};
    }
    assert.equal(result.status, 'available');
    assert.match(result.key, /^[a-f0-9]{64}$/);
    const saved = readFileSync(path);
    assert.equal(saved.includes(Buffer.from(result.key)), false);
    assert.equal(safeStorage.decryptString(saved), result.key);
    assert.deepEqual(vault.load(), result);
  }
});

test('first creation is private, encrypted, and stable on reload', t => {
  const {vault, path, safeStorage} = setup(t, {existing: false});
  const result = vault.load();
  assert.equal(result.status, 'available');
  assert.match(result.key, /^[a-f0-9]{64}$/);
  assert.equal(safeStorage.decryptString(readFileSync(path)), result.key);
  assert.equal(readFileSync(path).includes(Buffer.from(result.key)), false);
  assert.deepEqual(vault.load(), result);
});

test('concurrent recovery is single-flight, including dialog and prepare', async t => {
  let confirm, confirmations = 0;
  const {vault} = setup(t, {confirmRecovery: () => { confirmations++; return new Promise(resolve => { confirm = resolve; }); }});
  vault.load();
  const first = vault.recover({prepare: async () => {}});
  assert.deepEqual(await vault.recover({prepare: async () => {}}), {recovered: false, reason: 'failed'});
  assert.equal(confirmations, 1);
  assert.deepEqual(vault.load(), {key: '', status: 'recovery_required'});
  confirm(true);
  assert.equal((await first).recovered, true);
});

test('OS encryption becoming unavailable during confirmation preserves original', async t => {
  const {vault, path, original, safeStorage} = setup(t, {confirmRecovery: async () => { safeStorage.isEncryptionAvailable = () => false; return true; }});
  vault.load();
  assert.deepEqual(await vault.recover({prepare: () => assert.fail()}), {recovered: false, reason: 'unavailable'});
  assert.deepEqual(readFileSync(path), original);
});

test('missing prepare and thrown confirmation fail closed', async t => {
  const {vault, path, original} = setup(t, {confirmRecovery: async () => { throw Error('Dialog failed'); }});
  vault.load();
  assert.deepEqual(await vault.recover(), {recovered: false, reason: 'failed'});
  assert.deepEqual(await vault.recover({prepare: async () => {}}), {recovered: false, reason: 'failed'});
  assert.deepEqual(readFileSync(path), original);
});

test('a file changed during prepare is not overwritten', async t => {
  const {vault, path} = setup(t);
  vault.load();
  const newer = Buffer.from('another instance changed the protected key');
  assert.equal((await vault.recover({prepare: async () => writeFileSync(path, newer)})).recovered, false);
  assert.deepEqual(readFileSync(path), newer);
});

test('encryption failure after prepare leaves original and backup intact', async t => {
  const {vault, safeStorage, path, original, directory} = setup(t);
  vault.load();
  safeStorage.encryptString = () => { throw Error('OS store locked'); };
  let prepared = 0;
  assert.deepEqual(await vault.recover({prepare: async () => { prepared++; }}), {recovered: false, reason: 'failed'});
  assert.equal(prepared, 1);
  assert.deepEqual(readFileSync(path), original);
  assert.deepEqual(readdirSync(directory).sort(), ['key-recovery-backups', 'provider-key.os-protected']);
  assert.equal(vault.getState().status, 'recovery_required');
});

test('first-use encryption failure never writes plaintext or creates a key file', t => {
  const {vault, safeStorage, directory} = setup(t, {existing: false});
  safeStorage.encryptString = () => { throw Error('OS store locked'); };
  assert.deepEqual(vault.load(), {key: '', status: 'unavailable'});
  assert.deepEqual(readdirSync(directory), []);
});

test('OS becoming unavailable after prepare does not replace old ciphertext', async t => {
  const {vault, safeStorage, path, original, directory} = setup(t);
  vault.load();
  const result = await vault.recover({prepare: async () => { safeStorage.isEncryptionAvailable = () => false; }});
  assert.deepEqual(result, {recovered: false, reason: 'unavailable'});
  assert.deepEqual(readFileSync(path), original);
  assert.equal(readdirSync(join(directory, 'key-recovery-backups')).length, 1);
});
