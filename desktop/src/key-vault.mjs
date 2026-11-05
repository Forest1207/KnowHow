import {randomBytes, randomUUID} from 'node:crypto';
import {closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const validKey = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);

// Directory fsync is not supported by all Electron/Windows filesystems.
function syncDirectory(directory) {
  let fd;
  try { fd = openSync(directory, 'r'); fsyncSync(fd); }
  catch (error) { if (!['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM', 'EACCES', 'EBADF'].includes(error.code)) throw error; }
  finally { if (fd !== undefined) closeSync(fd); }
}
function writePrivate(path, bytes) {
  const fd = openSync(path, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); }
  finally { closeSync(fd); }
}
function readProtected(path) {
  // Never follow a symlink when opening or recovering the root key.
  if (!lstatSync(path).isFile()) throw Error('Invalid protected-key file');
  return readFileSync(path);
}

/** OS-backed root key only. Unavailable keys must not prevent local-data access. */
export function createKeyVault({directory, safeStorage, confirmRecovery, platform = process.platform}) {
  const path = join(directory, 'provider-key.os-protected');
  let status = 'unavailable', key = '', pending = false;
  function available() {
    try {
      return Boolean(safeStorage?.isEncryptionAvailable?.()) &&
        typeof safeStorage.encryptString === 'function' && typeof safeStorage.decryptString === 'function' &&
        !(platform === 'linux' && (typeof safeStorage.getSelectedStorageBackend !== 'function' || safeStorage.getSelectedStorageBackend() === 'basic_text'));
    } catch { return false; }
  }
  function load() {
    if (pending) return {key: '', status};
    key = '';
    if (!available()) { status = 'unavailable'; return {key, status}; }
    let bytes;
    try { bytes = readProtected(path); }
    catch (error) {
      if (error.code !== 'ENOENT') { status = 'recovery_required'; return {key, status}; }
      try {
        mkdirSync(directory, {recursive: true, mode: 0o700});
        const fresh = randomBytes(32).toString('hex');
        writePrivate(path, safeStorage.encryptString(fresh));
        syncDirectory(directory);
        key = fresh; status = 'available';
      } catch { status = 'unavailable'; }
      return {key, status};
    }
    try {
      const decrypted = safeStorage.decryptString(bytes);
      if (!validKey(decrypted)) throw Error('Invalid protected-key format');
      key = decrypted; status = 'available';
    } catch { status = 'recovery_required'; }
    return {key, status};
  }
  async function recover({prepare} = {}) {
    if (pending || status !== 'recovery_required') return {recovered: false, reason: 'failed'};
    if (!available()) { key = ''; status = 'unavailable'; return {recovered: false, reason: 'unavailable'}; }
    pending = true;
    let temporary;
    try {
      // Recovery replaces the active root key: backup and preparation are mandatory.
      if (typeof confirmRecovery !== 'function' || typeof prepare !== 'function') return {recovered: false, reason: 'failed'};
      if (await confirmRecovery() !== true) return {recovered: false, reason: 'cancelled'};
      if (!available()) { status = 'unavailable'; return {recovered: false, reason: 'unavailable'}; }
      const original = readProtected(path);
      const backups = join(directory, 'key-recovery-backups');
      try { mkdirSync(backups, {mode: 0o700}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const info = lstatSync(backups);
      if (!info.isDirectory() || (platform !== 'win32' && (info.mode & 0o077))) throw Error('Recovery backup directory is not private');
      writePrivate(join(backups, `provider-key-${randomUUID()}.os-protected`), original);
      syncDirectory(backups);
      syncDirectory(directory);
      await prepare();
      if (!available()) { status = 'unavailable'; return {recovered: false, reason: 'unavailable'}; }
      // Do not replace a key that changed while the user/SQLite operation was pending.
      if (!readProtected(path).equals(original)) throw Error('Protected key changed during recovery');
      const fresh = randomBytes(32).toString('hex');
      const protectedBytes = safeStorage.encryptString(fresh);
      temporary = join(directory, `.provider-key-${randomUUID()}.tmp`);
      writePrivate(temporary, protectedBytes);
      renameSync(temporary, path);
      temporary = undefined;
      // Commit the in-memory state at the same point as the atomic file replacement.
      key = fresh; status = 'available';
      syncDirectory(directory);
      return {recovered: true, key};
    } catch {
      key = '';
      status = available() ? 'recovery_required' : 'unavailable';
      return {recovered: false, reason: 'failed'};
    } finally {
      if (temporary) { try { unlinkSync(temporary); } catch { /* Encrypted-only temp may remain; never remove backups. */ } }
      pending = false;
    }
  }
  return {load, getState: () => ({status}), recover};
}
