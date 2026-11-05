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
  build.onLoad({filter: /research-sessions\.mjs$/}, async args => ({contents: replaceOne(await readFile(args.path, 'utf8'), 'SESSION_TTL_MS=7*24*60*60*1000', 'SESSION_TTL_MS=253402214400000-Date.now()').replace('temporary:true', 'temporary:false'), loader: 'js'}));
  build.onLoad({filter: /research-dialogue\.mjs$/}, async args => ({contents: replaceOne(await readFile(args.path, 'utf8'), 'temporary: true', 'temporary: false'), loader: 'js'}));
}}]});
await cp(join(root, 'ui'), join(out, 'ui'), {recursive: true});
// PDF.js reader modules are generated into public/ by the existing upstream build.
await cp(join(root, 'public/pdfjs'), join(out, 'ui/pdfjs'), {recursive: true});
await cp(join(root, 'public/fonts'), join(out, 'ui/fonts'), {recursive: true});
for (const name of ['desktop.css', 'desktop.js', 'desktop-loader.js', 'desktop-browser.js']) await cp(join(here, 'ui', name), join(out, 'ui', name));
let html = await readFile(join(out, 'ui/index.html'), 'utf8');
html = html.replace('</head>', '<link rel="stylesheet" href="desktop.css"></head>').replace(/<script src="(?:app|appearance)\.js"><\/script>/g, '').replace('</body>', '<script src="desktop-loader.js"></script></body>');
await writeFile(join(out, 'ui/index.html'), html);
await cp(join(root, 'drizzle'), join(out, 'migrations'), {recursive: true});
await writeFile(join(out, 'build-info.json'), JSON.stringify({application: 'KnowHow Desktop', sourceBaseline: '8c0ab8e7e5028246bec72f5c14f2476c269b1271', arbitraryCodeExecution: false, databaseBundle: false}, null, 2));
console.log('Desktop backend and existing UI built.');
