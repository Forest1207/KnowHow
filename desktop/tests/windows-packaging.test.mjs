import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {literatureRuntimeEnvironment, ISOLATED_PYTHON_ARGS} from '../src/runtime-env.mjs';
import {verifyNativeImports, verifyBridgeStartup, VC_RUNTIME_HELP} from '../scripts/verify-windows-runtime.mjs';
const require = createRequire(import.meta.url);
const {validateWindowsRuntime, desktopDependencyPolicy} = require('../scripts/validate-windows-runtime.cjs');
const spec = require('../scripts/windows-runtime-spec.json');
const policy = desktopDependencyPolicy();

async function runtimeFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'knowhow-runtime-contract-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const directory = join(root, 'runtime'), requirements = join(root, 'requirements.txt');
  await mkdir(join(directory, 'Lib/site-packages'), {recursive: true});
  const text = 'paper-qa==2026.8.12\n';
  await writeFile(requirements, text);
  const manifest = {...spec, requirementsSha256: createHash('sha256').update(text).digest('hex'), constraintsSha256: policy.constraintsSha256};
  await writeFile(join(directory, 'desktop-runtime-constraints.txt'), await readFile(new URL('../scripts/desktop-runtime-constraints.txt', import.meta.url)));
  for (const name of ['python.exe', 'python3.dll', 'python312.dll', 'python312.zip', 'vcruntime140.dll', 'vcruntime140_1.dll']) await writeFile(join(directory, name), 'fixture, not executable');
  await writeFile(join(directory, 'python312._pth'), 'python312.zip\r\n.\r\nLib/site-packages\r\nimport site\r\n');
  await writeFile(join(directory, 'runtime-manifest.json'), '\uFEFF' + JSON.stringify(manifest));
  await writeFile(join(directory, 'installed-packages.json'), '\uFEFF' + JSON.stringify([{name: 'paper-qa', version: '2026.8.12'}, {name: 'PyMuPDF', version: policy.pymupdfVersion}]));
  return {directory, requirements, manifest};
}

test('isolated Python environment retains Windows home paths without credentials or hooks', () => {
  const source = {Path: 'C:\\Windows', SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows', USERPROFILE: 'C:\\Users\\研究者', HOMEDRIVE: 'C:', HOMEPATH: '\\Users\\研究者', HOME: 'ignored by ntpath', TEMP: 'C:\\Temp', TMP: 'C:\\Temp',
    OPENAI_API_KEY: 'secret', AZURE_OPENAI_API_KEY: 'secret', HTTP_PROXY: 'secret', HTTPS_PROXY: 'secret', PYTHONPATH: 'inject', PYTHONSTARTUP: 'inject', PYTHONHOME: 'inject', NODE_OPTIONS: 'inject', CUSTOM_TIKTOKEN_CACHE_DIR: 'inject', PQA_HOME: 'inject'};
  const env = literatureRuntimeEnvironment(source, 'win32');
  assert.equal(env.PATH, source.Path);
  assert.equal(env.SYSTEMROOT, source.SystemRoot);
  for (const key of ['USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP']) assert.equal(env[key], source[key]);
  for (const key of ['OPENAI_API_KEY', 'AZURE_OPENAI_API_KEY', 'HTTP_PROXY', 'HTTPS_PROXY', 'PYTHONPATH', 'PYTHONSTARTUP', 'PYTHONHOME', 'NODE_OPTIONS', 'CUSTOM_TIKTOKEN_CACHE_DIR', 'PQA_HOME']) assert.ok(!(key in env), key);
  assert.equal(env.LITELLM_LOCAL_MODEL_COST_MAP, 'True');
  assert.equal(env.LITAGENT_EMBEDDING, 'sparse');
  assert.equal(literatureRuntimeEnvironment({Path: 'x', HOME: '/home/example'}, 'linux').PATH, undefined);
  assert.deepEqual(ISOLATED_PYTHON_ARGS, ['-I', '-B', '-u']);
});

test('runtime manifest accepts valid BOM/CRLF metadata and rejects stale requirements', async t => {
  const f = await runtimeFixture(t);
  assert.deepEqual(validateWindowsRuntime(f.directory, f.requirements), f.manifest);
  await writeFile(f.requirements, 'paper-qa==different\n');
  assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /requirements are stale/);
});

for (const field of ['architecture', 'pythonVersion', 'source', 'sha256', 'systemPrerequisites']) {
  test(`runtime manifest rejects wrong ${field}`, async t => {
    const f = await runtimeFixture(t);
    await writeFile(join(f.directory, 'runtime-manifest.json'), JSON.stringify({...f.manifest, [field]: 'wrong'}));
    assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), new RegExp(field));
  });
}

test('runtime validator rejects missing binaries, injected import paths and empty inventory', async t => {
  const f = await runtimeFixture(t);
  await writeFile(join(f.directory, 'python312._pth'), 'python312.zip\n.\nC:/untrusted\nimport site\n');
  assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /import paths/);
  await writeFile(join(f.directory, 'python312._pth'), 'python312.zip\n.\nLib/site-packages\nimport site\n');
  await writeFile(join(f.directory, 'installed-packages.json'), '[]');
  assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /inventory/);
  await rm(join(f.directory, 'python.exe'));
  assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /python.exe/);
});

test('native import check uses production isolation and reports missing VC++ without installing', async () => {
  await verifyNativeImports({python: 'python.exe', serviceDir: 'service', run: async (python, args, options) => {
    assert.equal(python, 'python.exe');
    assert.deepEqual(args.slice(0, 4), ['-I', '-B', '-u', '-c']);
    assert.match(args[4], /WinDLL\('MSVCP140\.dll'\)/);
    assert.equal(args[5], 'service');
    assert.equal(args[6], policy.pymupdfVersion);
    assert.deepEqual(JSON.parse(args[7]), policy.forbiddenDistributions);
    assert.equal(options.env.LITELLM_LOCAL_MODEL_COST_MAP, 'True');
    assert.equal(options.env.LITAGENT_EMBEDDING, 'sparse');
  }});
  await assert.rejects(verifyNativeImports({python: 'unused', serviceDir: 'service', run: async () => {
    throw Object.assign(new Error('fixture'), {code: 78, stdout: '{"error":"missing_vc_runtime_x64"}'});
  }}), error => error.message.includes('MSVCP140.dll') && error.message.includes(VC_RUNTIME_HELP) && error.message.includes('does not install'));
  await assert.rejects(verifyNativeImports({python: 'unused', serviceDir: 'service', run: async () => { throw new Error('fixture'); }}), /no complete native engine has been verified/);
  await assert.rejects(verifyNativeImports({python: 'unused', serviceDir: 'service', run: async () => {
    throw Object.assign(new Error('fixture'), {code: 79, stdout: '{"error":"desktop_dependency_policy_failed"}'});
  }}), /without ONNX\/layout/);
});

test('runtime validator rejects changed desktop constraints, PyMuPDF versions and implicit layout stack', async t => {
  const f = await runtimeFixture(t);
  const inventory = join(f.directory, 'installed-packages.json');
  await writeFile(inventory, JSON.stringify([{name: 'pymupdf', version: '2.1'}]));
  assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /validated desktop PyMuPDF/);
  for (const name of ['onnxruntime', 'onnxruntime_gpu', 'pymupdf_layout', 'pymupdf4llm']) {
    await writeFile(inventory, JSON.stringify([{name: 'pymupdf', version: policy.pymupdfVersion}, {name, version: '2.1'}]));
    assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /ONNX\/layout/);
  }
  await writeFile(join(f.directory, 'desktop-runtime-constraints.txt'), 'pymupdf==2.1\n');
  assert.throws(() => validateWindowsRuntime(f.directory, f.requirements), /constraints are stale/);
});

function fakeChild(action) {
  const child = new EventEmitter();
  Object.assign(child, {pid: 123, exitCode: null, signalCode: null, stdout: new EventEmitter(), kills: 0});
  child.kill = signal => { child.kills++; child.signalCode = signal || 'SIGTERM'; queueMicrotask(() => child.emit('exit', null)); return true; };
  queueMicrotask(() => action(child));
  return child;
}

for (const [name, action, error] of [
  ['ready', c => c.stdout.emit('data', Buffer.from('{"type":"ready"}\n')), null],
  ['malformed', c => c.stdout.emit('data', Buffer.from('bad\n')), /Invalid native bridge/],
  ['oversized', c => c.stdout.emit('data', Buffer.alloc(65537, 65)), /Unexpected bridge/],
  ['early exit', c => { c.exitCode = 1; c.emit('exit', 1); }, /exited before ready/],
  ['spawn failure', c => { c.pid = undefined; c.emit('error', new Error('spawn fixture')); }, /spawn fixture/],
  ['timeout', () => {}, /timeout/],
]) {
  test(`bridge verification handles ${name} and reaps the child`, async () => {
    let child;
    const check = verifyBridgeStartup({python: 'python.exe', bridge: 'bridge.py', serviceDir: 'service', timeoutMs: 10, spawnProcess: (python, args, options) => {
      assert.equal(python, 'python.exe');
      assert.deepEqual(args, ['-I', '-B', '-u', 'bridge.py', 'service']);
      assert.equal(options.env.LITAGENT_EMBEDDING, 'sparse');
      child = fakeChild(action);
      return child;
    }});
    if (error) await assert.rejects(check, error); else await check;
    if (child.pid && child.exitCode === null) assert.ok(child.kills > 0);
  });
}

test('PowerShell staging contract preserves destination until verification and retains rollback backup', async () => {
  // Source contract only; executing PowerShell rollback still requires Windows.
  const source = await readFile(new URL('../scripts/prepare-windows-runtime.ps1', import.meta.url), 'utf8');
  assert.ok(source.indexOf('verify-windows-runtime.mjs') < source.indexOf('[IO.Directory]::Move($Destination, $Backup)'));
  assert.ok(source.indexOf('validate-windows-runtime.cjs') < source.indexOf('[IO.Directory]::Move($Destination, $Backup)'));
  assert.match(source, /\[IO\.Directory\]::Move\(\$Stage, \$Destination\)/);
  assert.match(source, /\[IO\.Directory\]::Move\(\$Backup, \$Destination\)/);
  assert.doesNotMatch(source, /Remove-Item[^\n]*\$Destination/);
  assert.match(source, /--only-binary=:all:/);
  assert.match(source, /-r \$Requirements -c \$Constraints/);
  assert.match(source, /constraintsSha256=/);
});
