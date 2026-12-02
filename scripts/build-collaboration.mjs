import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
await mkdir('.tmp/collaboration',{recursive:true});
await build({entryPoints:['collab/server.mjs'],outfile:'.tmp/collaboration/function.mjs',bundle:true,platform:'neutral',format:'esm',target:'es2022',minify:false,external:['bun']});
console.log('Built .tmp/collaboration/function.mjs');
