import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run = promisify(execFile);

// Exercise the actual entry files with a deliberately pending ready promise.
// This is a lifecycle regression test, not native Electron/Windows validation.
function harness(entry, mode) {
  return `
    import assert from 'node:assert/strict';
    import {registerHooks} from 'node:module';
    import {existsSync, rmSync} from 'node:fs';
    import {dirname} from 'node:path';
    let resolveReady, readyCalls = 0, shellPath, exited, quit = false, errorDialog = false;
    const ready = new Promise(resolve => { resolveReady = resolve; });
    const events = new Map();
    const mode = ${JSON.stringify(mode)};
    const actualSetTimeout = globalThis.setTimeout;
    if (mode === 'ready-timeout') globalThis.setTimeout = (callback, ms, ...args) => actualSetTimeout(callback, ms === 15000 ? 25 : ms, ...args);
    const app = {
      requestSingleInstanceLock: () => mode !== 'second-instance',
      whenReady: () => { readyCalls++; return ready; },
      on: (name, callback) => { events.set(name, callback); },
      setPath: (name, value) => {
        assert.equal(readyCalls, 0, 'path setup must precede readiness wait');
        assert.equal(existsSync(value), true, 'setPath requires an existing directory');
        if (name === 'userData') shellPath = value;
      },
      getPath: () => { throw Error('controlled startup failure'); },
      quit: () => { quit = true; },
      exit: code => { exited = code; },
    };
    globalThis.__electronStub = {app, BrowserWindow: class {}, WebContentsView: class {}, session: {}, safeStorage: {},
      dialog: {showErrorBox: () => { errorDialog = true; }}, shell: {}};
    registerHooks({resolve(specifier, context, nextResolve) {
      if (specifier === 'electron') return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('export const {app, BrowserWindow, WebContentsView, session, safeStorage, dialog, shell} = globalThis.__electronStub;')};
      if (/\\/(?:server|window-security|key-vault|browser)\\.mjs$/.test(specifier)) {
        // Deliberate module failure must be caught, not sent to Electron's default
        // blocking uncaught-exception dialog. No user data or real server is used.
        throw Error('controlled application import failure');
      }
      return nextResolve(specifier, context);
    }});
    const unhandled = [];
    process.on('unhandledRejection', error => unhandled.push(error));
    await import(${JSON.stringify(entry)});
    assert.equal(readyCalls, mode === 'second-instance' ? 0 : 1);
    assert.equal(exited, undefined);
    if (mode === 'second-instance') assert.equal(quit, true);
    if (mode === 'production-failure') {
      assert.ok(events.has('before-quit'), 'cleanup must be registered before async startup');
      resolveReady();
      await new Promise(resolve => actualSetTimeout(resolve, 25));
      assert.equal(errorDialog, true);
      assert.equal(quit, true);
      assert.deepEqual(unhandled, []);
    }
    if (mode === 'smoke-failure' || mode === 'ready-timeout') {
      if (mode === 'smoke-failure') resolveReady();
      await new Promise(resolve => actualSetTimeout(resolve, 100));
      assert.equal(exited, 1);
      assert.equal(errorDialog, false, 'CI must fail in text, not display a blocking dialog');
      assert.deepEqual(unhandled, []);
    }
    if (shellPath) rmSync(dirname(shellPath), {recursive: true, force: true});
    console.log('PASS lifecycle fixture');
    process.exit(0);
  `;
}

for (const [name, path, mode] of [
  ['production entry settles before ready and handles import failure', '../src/main.mjs', 'production-failure'],
  ['production second instance does not start a workspace', '../src/main.mjs', 'second-instance'],
  ['smoke entry settles before ready and handles import failure', './electron-smoke.mjs', 'smoke-failure'],
  ['smoke readiness timeout exits with failure and a stage diagnosis', './electron-smoke.mjs', 'ready-timeout'],
]) {
  test(name, async () => {
    const {stdout, stderr} = await run(process.execPath, ['--input-type=module', '--eval', harness(new URL(path, import.meta.url).href, mode)], {timeout: 5000});
    assert.match(stdout, /PASS lifecycle fixture/);
    if (mode === 'smoke-failure') assert.match(stderr, /FAIL application imports: controlled application import failure/);
    if (mode === 'ready-timeout') assert.match(stderr, /FAIL app ready: app ready timed out/);
  });
}
