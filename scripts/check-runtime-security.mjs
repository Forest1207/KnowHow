// Run after the production build. Revisit this reviewed route-only assumption
// before adding React pages/server actions or changing the RSC bundler.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('../dist/server/',import.meta.url);
const entry=readFileSync(new URL('index.js',root),'utf8');
for(const marker of ['handleProgressiveActionRequest:', 'async handleProgressiveActionRequest', 'handleServerActionRequest:', 'async handleServerActionRequest', 'loadServerAction:', 'decodeAction(', 'decodeReply('])assert.ok(!entry.includes(marker),`New server-action entry requires security review: ${marker}`);
const files=readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.js'));
let patchedRuntime=false;
for(const file of files){const source=readFileSync(new URL(file,root),'utf8');assert.ok(!source.includes('19.2.6'),`Old React runtime found in ${file}`);patchedRuntime ||= source.includes('19.2.8');}
assert.ok(patchedRuntime,'Expected reviewed React 19.2.8 runtime in production output; review version/build changes');
console.log('Runtime check passed: reviewed React 19.2.8 output, no old 19.2.6 marker or configured server-action decoder entry');
