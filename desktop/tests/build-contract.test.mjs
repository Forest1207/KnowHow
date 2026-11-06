import test from 'node:test';
import assert from 'node:assert/strict';
import {cp, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const run = promisify(execFile);
const desktop = fileURLToPath(new URL('..', import.meta.url));
const root = fileURLToPath(new URL('../..', import.meta.url));

async function buildFixture(t) {
  // Nest under desktop so normal Node resolution uses installed dependencies on
  // Windows too, without symlinks, network installs or modifying shared sources.
  const directory = await mkdtemp(join(desktop, '.build-contract-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  for (const path of ['lib', 'ui', 'public', 'drizzle', 'desktop/src', 'desktop/ui', 'desktop/build.mjs']) {
    await cp(join(root, path), join(directory, path), {recursive: true});
  }
  return {
    directory,
    providers: join(directory, 'lib/providers.mjs'),
    output: name => join(directory, 'desktop/build', name),
    build: () => run(process.execPath, [join(directory, 'desktop/build.mjs')], {timeout: 60_000}),
  };
}

async function setSourceLineEndings(directory, eol) {
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    if (entry.name === 'build') continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await setSourceLineEndings(path, eol);
    else if (/\.(?:mjs|js|ts)$/.test(entry.name)) {
      await writeFile(path, (await readFile(path, 'utf8')).replace(/\r\n/g, '\n').replace(/\n/g, eol));
    }
  }
}

test('actual desktop build accepts LF and Windows CRLF checkouts without changing source files', async t => {
  const fixture = await buildFixture(t);
  let lfBundle;
  for (const [name, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
    await t.test(name, async () => {
      await setSourceLineEndings(fixture.directory, eol);
      const source = await readFile(fixture.providers);
      assert.equal(source.includes(Buffer.from('\r\n')), name === 'CRLF');
      const result = await fixture.build();
      assert.match(result.stdout, /Desktop backend and existing UI built/);
      const bundle = await readFile(fixture.output('api.mjs'), 'utf8');
      assert.match(bundle, /return checkDesktopProvider\(baseURL\(base\), fetcher, diagnostics\);/);
      assert.doesNotMatch(bundle, /function resolvePublicFamily\(/);
      assert.match(await readFile(fixture.output('ui/app.js'), 'utf8'), /系统 DNS/);
      assert.deepEqual(await readFile(fixture.providers), source, 'build must not rewrite shared provider source');
      if (name === 'LF') lfBundle = bundle;
      else assert.equal(bundle, lfBundle, 'both checkout formats produce the same API bundle');
    });
  }
});

test('actual desktop build still fails closed on changed, missing or duplicated provider contracts', async t => {
  const fixture = await buildFixture(t);
  const source = (await readFile(fixture.providers, 'utf8')).replace(/\r\n/g, '\n');
  const contract = source.match(/export async function checkPublic\([^]*?\n\}/)?.[0];
  assert.ok(contract, 'upstream checkPublic contract must exist');
  for (const [name, changed] of [
    ['changed behavior', source.replace('error.status === 400', 'error.status === 403')],
    ['missing contract', source.replace(contract, '')],
    ['duplicate contract', `${source}\n${contract}\n`],
  ]) {
    await t.test(name, async () => {
      assert.notEqual(changed, source);
      await writeFile(fixture.providers, changed.replace(/\n/g, '\r\n'));
      await assert.rejects(fixture.build, error => {
        assert.match(error.stderr, /Desktop adapter contract changed: export async function checkPublic/);
        return true;
      });
    });
  }
});
