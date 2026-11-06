// Read-only checks. Never installs a system prerequisite or calls a model.
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawn, execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {literatureRuntimeEnvironment, ISOLATED_PYTHON_ARGS} from '../src/runtime-env.mjs';
import validator from './validate-windows-runtime.cjs';

const exec = promisify(execFile);
export const VC_RUNTIME_HELP = 'https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist';
const IMPORT_CHECK = `
import sys, json
from importlib.metadata import version, distribution, PackageNotFoundError
if version('pymupdf') != sys.argv[2]:
    print(json.dumps({'error': 'desktop_dependency_policy_failed'}))
    sys.exit(79)
for name in json.loads(sys.argv[3]):
    try:
        distribution(name)
    except PackageNotFoundError:
        continue
    print(json.dumps({'error': 'desktop_dependency_policy_failed'}))
    sys.exit(79)
if sys.platform == 'win32':
    import ctypes
    try:
        ctypes.WinDLL('MSVCP140.dll')
    except OSError:
        print(json.dumps({'error': 'missing_vc_runtime_x64'}))
        sys.exit(78)
sys.path.insert(0, sys.argv[1])
import httpx, paperqa, lmi, aviary, pymupdf
from langgraph.graph import StateGraph
from biomni.model.retriever import ToolRetriever
from app import main
print('Native literature imports OK')
`;

export async function verifyNativeImports({python, serviceDir, run = exec}) {
  const policy = validator.desktopDependencyPolicy();
  try {
    await run(python, [...ISOLATED_PYTHON_ARGS, '-c', IMPORT_CHECK, serviceDir, policy.pymupdfVersion, JSON.stringify(policy.forbiddenDistributions)], {
      env: literatureRuntimeEnvironment(), timeout: 60000, maxBuffer: 65536, windowsHide: true,
    });
  } catch (error) {
    if (error.code === 79 && String(error.stdout).includes('desktop_dependency_policy_failed')) {
      throw new Error(`Desktop dependency policy failed: require PyMuPDF ${policy.pymupdfVersion} without ONNX/layout distributions. Prepare the runtime using the desktop constraints file.`, {cause: error});
    }
    if (error.code === 78 && String(error.stdout).includes('missing_vc_runtime_x64')) {
      throw new Error(`Microsoft Visual C++ v14 x64 runtime is missing or cannot load (MSVCP140.dll). Native engine verification failed. Review ${VC_RUNTIME_HELP}; this check does not install it.`, {cause: error});
    }
    throw new Error('Isolated native imports failed. Check the installed Windows x64 VC++ runtime and the prepared dependency versions; no complete native engine has been verified.', {cause: error});
  }
}

export async function verifyBridgeStartup({python, bridge, serviceDir, timeoutMs = 60000, spawnProcess = spawn}) {
  const child = spawnProcess(python, [...ISOLATED_PYTHON_ARGS, bridge, serviceDir], {
    env: literatureRuntimeEnvironment(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
  });
  let timer;
  try {
    await new Promise((ready, reject) => {
      let data = '', settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error); else ready();
      };
      timer = setTimeout(() => finish(new Error('Native bridge did not start before the timeout')), timeoutMs);
      child.once('error', finish);
      child.once('exit', code => finish(new Error(`Native bridge exited before ready: ${code}`)));
      child.stdout.on('data', chunk => {
        data += chunk.toString();
        if (Buffer.byteLength(data) > 65536) return finish(new Error('Unexpected bridge startup output'));
        const newline = data.indexOf('\n');
        if (newline < 0) return;
        try { assert.equal(JSON.parse(data.slice(0, newline)).type, 'ready'); finish(); }
        catch { finish(new Error('Invalid native bridge startup response')); }
      });
    });
  } finally {
    clearTimeout(timer);
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      // Also reap the process on malformed output, timeout and failed imports.
      await new Promise(resolveClosed => {
        const stop = setTimeout(() => { child.kill('SIGKILL'); resolveClosed(); }, 2000);
        child.once('exit', () => { clearTimeout(stop); resolveClosed(); });
        child.kill();
      });
    }
  }
}

export async function verifyWindowsRuntime({runtimeDir, bridge, serviceDir}) {
  const python = resolve(runtimeDir, 'python.exe');
  for (const path of [python, bridge, resolve(serviceDir, 'app/main.py'), resolve(serviceDir, 'biomni/model/retriever.py')]) await access(path);
  await verifyNativeImports({python, serviceDir});
  await verifyBridgeStartup({python, bridge, serviceDir});
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  if (!process.argv[2]) throw new Error('Pass the prepared Windows runtime directory.');
  await verifyWindowsRuntime({
    runtimeDir: resolve(process.argv[2]),
    serviceDir: resolve(process.argv[3] || resolve(desktop, '../services/literature-agent')),
    bridge: resolve(desktop, 'python/bridge.py'),
  });
  console.log('Isolated native imports and bridge startup verified on this machine. The Windows VC++ prerequisite is not bundled or installed by this check.');
}
