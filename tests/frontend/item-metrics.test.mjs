import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-item-metrics-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/item-metrics.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createItemMetricsController}=await import(pathToFileURL(temp+'/item-metrics.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
function fixture() {
 document.body.innerHTML='<div id="metrics"></div>';const item={id:'a',doi:'10/example',journal:'Journal',issns:['1234-5678']},calls=[];
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{data:{items:[item]}},api:async(path,options)=>{calls.push(JSON.parse(options.body));return {citedBy:0,journalRank:{cas:{tier:1,top:true},jcr:{impactFactor:4.5,year:2025}}}}};
 return {host,item,calls,container:document.querySelector('#metrics'),controller:createItemMetricsController(host)};
}
try {
await test('metrics show zero citations, journal ranking and cache subsequent displays',async()=>{
 const f=fixture();await f.controller.loadItemMetrics(f.item,f.container);await tick();assert.deepEqual([...f.container.querySelectorAll('dd')].map(node=>node.textContent),['1 区 Top','4.5（JCR 2025）','0 次']);await f.controller.loadItemMetrics(f.item,f.container);assert.deepEqual(f.calls,[{itemId:'a'}]);f.controller.disposeMetrics(f.container);
});
await test('concurrent hosts share a request and disposed host is not repainted',async()=>{
 const f=fixture(),task=deferred();let requests=0;f.host.api=()=>{requests++;return task.promise};const second=document.createElement('div');document.body.append(second);const one=f.controller.loadItemMetrics(f.item,f.container),two=f.controller.loadItemMetrics(f.item,second);await tick();assert.equal(requests,1);f.controller.disposeMetrics(f.container);task.resolve({citedBy:3});await Promise.all([one,two]);await tick();assert.equal(f.container.childNodes.length,0);assert.match(second.textContent,/3 次/);f.controller.disposeMetrics(second);
});
await test('failed metrics retain retry without caching the error',async()=>{
 const f=fixture();let tries=0;f.host.api=async()=>{if(!tries++)throw Error('offline');return {}};await f.controller.loadItemMetrics(f.item,f.container);await tick();assert.equal(f.container.querySelector('[role=status]').textContent,'offline');f.container.querySelector('button').click();await tick();assert.equal(tries,2);assert.match(f.container.textContent,/未收录/);f.controller.disposeMetrics(f.container);
});
await test('new sessions do not reuse cache or paint a previous request',async()=>{
 const f=fixture(),task=deferred();f.host.api=()=>task.promise;const pending=f.controller.loadItemMetrics(f.item,f.container);await tick();f.host.session.epoch++;task.resolve({citedBy:99});await pending;await tick();assert.ok(!f.container.textContent.includes('99'));
 let requests=0;f.host.api=async()=>{requests++;return {citedBy:2}};await f.controller.loadItemMetrics(f.item,f.container);await tick();assert.equal(requests,1);assert.match(f.container.textContent,/2 次/);f.controller.disposeMetrics(f.container);
});
await test('journal changes invalidate the cached metrics and late responses reload fresh metadata',async()=>{
 const f=fixture();await f.controller.loadItemMetrics(f.item,f.container);f.item.journal='Changed';await f.controller.loadItemMetrics(f.item,f.container);assert.equal(f.calls.length,2);
 const task=deferred();let requests=0;f.item.doi='10/new';f.host.api=()=>++requests===1?task.promise:Promise.resolve({citedBy:7});const pending=f.controller.loadItemMetrics(f.item,f.container);await tick();f.item.issns=['0000-0000'];task.resolve({citedBy:999});await pending;await tick();assert.equal(requests,2);assert.match(f.container.textContent,/7 次/);assert.ok(!f.container.textContent.includes('999'));f.controller.disposeMetrics(f.container);
});
await test('unsaved records skip requests and can load after persistence',async()=>{
 const f=fixture();f.host.workspace.data.items=[];await f.controller.loadItemMetrics(f.item,f.container);await tick();assert.equal(f.calls.length,0);assert.match(f.container.textContent,/保存条目/);f.host.workspace.data.items=[f.item];f.container.querySelector('button').click();await tick();assert.equal(f.calls.length,1);assert.ok(f.container.querySelector('dl'));f.controller.disposeMetrics(f.container);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
