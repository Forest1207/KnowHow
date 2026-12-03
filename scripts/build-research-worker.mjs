import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
await mkdir('.tmp/research-worker',{recursive:true});
await build({entryPoints:['research-worker/server.mjs'],outfile:'.tmp/research-worker/function.mjs',bundle:true,platform:'neutral',format:'esm',target:'es2022',external:['bun']});
console.log('Built .tmp/research-worker/function.mjs');
