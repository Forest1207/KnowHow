import {build} from 'esbuild';
import {readFile, mkdir, cp, writeFile, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, resolve, join} from 'node:path';
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '..'), out = join(here, 'build');
await rm(out, {recursive: true, force: true});
await mkdir(out, {recursive: true});
// Fail closed when upstream contracts change; do not silently patch arbitrary code.
const replaceOne = (source, old, replacement) => { if (source.split(old).length !== 2) throw Error('Desktop adapter contract changed: ' + old.slice(0, 60)); return source.replace(old, replacement); };
await build({entryPoints: [join(root, 'lib/api.ts')], outfile: join(out, 'api.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['node:*'], plugins: [{name: 'desktop-platform', setup(build) {
  build.onResolve({filter: /^cloudflare:workers$/}, () => ({path: 'desktop-environment', namespace: 'desktop'}));
  build.onLoad({filter: /.*/, namespace: 'desktop'}, () => ({contents: 'export const env = globalThis.__knowhowDesktopEnvironment;', loader: 'js'}));
  build.onResolve({filter: /^\.\/auth$/}, args => args.importer === join(root, 'lib/api.ts') ? {path: join(here, 'src/local-auth.mjs')} : null);
  build.onLoad({filter: /[\\/]lib[\\/]api\.ts$/}, async args => ({contents: replaceOne(await readFile(args.path, 'utf8'), 'capabilities:{cloud:true,', 'capabilities:{cloud:false,local:true,'), loader: 'ts'}));
  build.onLoad({filter: /[\\/]lib[\\/]providers\.mjs$/}, async args => {
    // Windows checkouts may use CRLF; template literals use LF. Normalize only
    // line endings in this in-memory copy, retaining the exact-one contract check.
    const source = (await readFile(args.path, 'utf8')).replace(/\r\n/g, '\n');
    const old = `export async function checkPublic(base, fetcher = fetch, diagnostics) {
  const host = new URL(baseURL(base)).hostname;
  const results = await Promise.allSettled(['A', 'AAAA'].map(type => resolvePublicFamily(host, type, fetcher, diagnostics)));
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw errors.find(error => error.status === 400) || errors[0];
  if (!results.some(result => result.value)) fail('API 地址没有可用的公网解析');
}`;
    return {contents: `import {checkDesktopProvider} from ${JSON.stringify(join(here, 'src/provider-network.mjs'))};\n` + replaceOne(source, old, `export async function checkPublic(base, fetcher = fetch, diagnostics) { return checkDesktopProvider(baseURL(base), fetcher, diagnostics); }`), loader: 'js'};
  });
  build.onLoad({filter: /research-sessions\.mjs$/}, async args => ({contents: replaceOne(await readFile(args.path, 'utf8'), 'SESSION_TTL_MS=7*24*60*60*1000', 'SESSION_TTL_MS=253402214400000-Date.now()').replace('temporary:true', 'temporary:false'), loader: 'js'}));
  build.onLoad({filter: /research-dialogue\.mjs$/}, async args => ({contents: replaceOne(await readFile(args.path, 'utf8'), 'temporary: true', 'temporary: false'), loader: 'js'}));
}}]});
await build({entryPoints: [join(here, 'src/fulltext.mjs')], outfile: join(out, 'fulltext.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['node:*']});
await cp(join(root, 'ui'), join(out, 'ui'), {recursive: true});
let appScript = await readFile(join(out, 'ui/app.js'), 'utf8');
appScript = replaceOne(appScript, "a.resolver==='cloudflare'?'Cloudflare':a.resolver==='google'?'Google':'未知解析器'", "a.resolver==='system'?'系统 DNS':a.resolver==='cloudflare'?'Cloudflare':a.resolver==='google'?'Google':'未知解析器'");
appScript = replaceOne(appScript, "a.family==='A'?'A':a.family==='AAAA'?'AAAA':'?'", "a.family==='A/AAAA'?'IPv4/IPv6':a.family==='A'?'A':a.family==='AAAA'?'AAAA':'?'");
appScript = replaceOne(appScript, "no_address:'此地址族没有记录'", "no_address:'此地址族没有记录',dns_unavailable:'系统 DNS 解析不可用，请检查网络或系统 DNS 设置'");
await writeFile(join(out, 'ui/app.js'), appScript);
// PDF.js reader modules are generated into public/ by the existing upstream build.
await cp(join(root, 'public/pdfjs'), join(out, 'ui/pdfjs'), {recursive: true});
await cp(join(root, 'public/fonts'), join(out, 'ui/fonts'), {recursive: true});
for (const name of ['desktop.css', 'desktop.js', 'desktop-loader.js', 'desktop-browser.js', 'desktop-browser.css', 'desktop-fulltext.js']) await cp(join(here, 'ui', name), join(out, 'ui', name));
let html = await readFile(join(out, 'ui/index.html'), 'utf8');
html = html.replace('</head>', '<link rel="stylesheet" href="desktop.css"><link rel="stylesheet" href="desktop-browser.css"></head>').replace(/<script src="(?:app|appearance)\.js"><\/script>/g, '').replace('</body>', '<script src="desktop-loader.js"></script></body>');
await writeFile(join(out, 'ui/index.html'), html);
await cp(join(root, 'drizzle'), join(out, 'migrations'), {recursive: true});
await writeFile(join(out, 'build-info.json'), JSON.stringify({application: 'KnowHow Desktop', sourceBaseline: '8c0ab8e7e5028246bec72f5c14f2476c269b1271', arbitraryCodeExecution: false, databaseBundle: false}, null, 2));
console.log('Desktop backend and existing UI built.');
