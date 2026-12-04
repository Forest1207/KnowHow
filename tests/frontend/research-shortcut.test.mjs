import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const window=new Window();Object.assign(globalThis,{window,document:window.document});
const temp=await mkdtemp(new URL('../../.frontend-shortcut-',import.meta.url).pathname);
await build({entryPoints:['ui/components/ResearchShortcut.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const {mountResearchShortcut}=await import(pathToFileURL(temp+'/ResearchShortcut.js'));
const tick=()=>new Promise(r=>setImmediate(r));
try{
 await test('compact research entrance uses the existing route and cleans up its subscription',async()=>{
  let snapshot={view:'library'};const subscribers=new Set(),store={getSnapshot:()=>snapshot,subscribe:fn=>{subscribers.add(fn);return ()=>subscribers.delete(fn)}};
  const dispose=mountResearchShortcut(document,store);await tick();assert.equal(document.querySelector('a'),null);
  for(const view of ['notes','map','web','bulletin','journals','wechat']){snapshot={view};subscribers.forEach(fn=>fn());await tick();assert.equal(document.querySelector('a').getAttribute('href'),'#subscriptions');assert.equal(document.querySelectorAll('textarea,input').length,0)}
  snapshot={view:'subscriptions'};subscribers.forEach(fn=>fn());await tick();assert.equal(document.querySelector('a'),null);
  dispose();assert.equal(subscribers.size,0);assert.equal(document.querySelector('.research-shortcut-host'),null);
 });
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
