import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-reference-card-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/reference-card.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window({url:'https://knowhow.test'});globalThis.window=window;globalThis.document=window.document;
const {createReferenceCardController}=await import(pathToFileURL(temp+'/reference-card.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,40));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
function fixture() {
 document.body.innerHTML='<div class="row" tabindex="0"></div><div class="other" tabindex="0"></div>';const calls=[],owned=new Set();
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{busy:false},referenceDetailCache:new Map(),referenceDetailKey:ref=>JSON.stringify([host.session.epoch,ref.id]),el:(tag,cls)=>{const node=document.createElement(tag);node.className=cls;return node},safeURL:url=>/^https?:\/\//.test(url||''),routeToBrowser:(node,url)=>{node.onclick=event=>{event.preventDefault();calls.push(['link',url])}},referenceInLibrary:ref=>owned.has(ref.id)?{id:ref.id}:null,revealLibraryItem:id=>calls.push(['reveal',id]),importReferenceToLibrary:async ref=>{calls.push(['import',ref.id]);owned.add(ref.id)},notify:message=>calls.push(['error',message]),api:async()=>({abstract:'Loaded abstract',authors:'One; Two',citedBy:0})};
 return {host,calls,owned,controller:createReferenceCardController(host),ref:{id:'one',title:'Title <img src=x>',url:'https://example.org'},row:document.querySelector('.row'),other:document.querySelector('.other')};
}
try {
await test('card loads safely, keeps controls while updating and returns focus on Escape',async()=>{
 const f=fixture(),task=deferred();f.host.api=()=>task.promise;f.controller.openReferenceCard(f.ref,f.row,{});await tick();const button=document.querySelector('.reference-card-foot button');button.focus();task.resolve({abstract:'Text <script>x</script>',citedBy:0});await tick();assert.equal(document.querySelector('.reference-card-foot button'),button);assert.equal(document.activeElement,button);assert.equal(document.querySelector('img'),null);assert.equal(document.querySelector('script'),null);assert.match(document.querySelector('.reference-card-cited').textContent,/0 次/);assert.equal(f.row.getAttribute('aria-expanded'),'true');document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(document.querySelector('.reference-card'),null);assert.equal(document.activeElement,f.row);assert.equal(f.row.getAttribute('aria-expanded'),'false');
});
await test('reopened card shares pending detail request and late old card cannot paint new one',async()=>{
 const f=fixture(),task=deferred();let count=0;f.host.api=()=>{count++;return task.promise};f.controller.openReferenceCard(f.ref,f.row,{});await tick();f.controller.closeReferenceCard();f.controller.openReferenceCard(f.ref,f.row,{});await tick();assert.equal(count,1);task.resolve({abstract:'Shared result'});await tick();assert.equal(document.querySelector('.reference-card-abstract').textContent,'Shared result');f.controller.closeReferenceCard();
});
await test('detail error offers retry and never caches failed requests',async()=>{
 const f=fixture();let count=0;f.host.api=async()=>{if(!count++)throw Error('offline');return {abstract:'Recovered'}};f.controller.openReferenceCard(f.ref,f.row,{});await tick();assert.match(document.querySelector('.reference-card-abstract').textContent,/offline/);assert.equal(f.host.referenceDetailCache.size,0);[...document.querySelectorAll('.reference-card button')].find(button=>button.textContent==='重试').click();await tick();assert.equal(count,2);assert.equal(document.querySelector('.reference-card-abstract').textContent,'Recovered');f.controller.closeReferenceCard();
});
await test('old session detail cannot populate cache or activate card actions',async()=>{
 const f=fixture(),task=deferred();f.host.api=()=>task.promise;f.controller.openReferenceCard(f.ref,f.row,{});await tick();f.host.session.epoch++;task.resolve({abstract:'Old session'});await tick();assert.equal(f.host.referenceDetailCache.size,0);assert.ok(!document.querySelector('.reference-card').textContent.includes('Old session'));document.querySelector('.reference-card-foot button').click();assert.deepEqual(f.calls,[]);f.controller.closeReferenceCard();
});
await test('adding once cannot close a replacement card; failures leave retry available',async()=>{
 const f=fixture(),task=deferred();f.host.importReferenceToLibrary=()=>{f.calls.push('import');return task.promise};f.controller.openReferenceCard(f.ref,f.row,{});await tick();const button=document.querySelector('.reference-card-foot button');button.click();button.click();await tick();assert.deepEqual(f.calls,['import']);f.controller.openReferenceCard({id:'two',title:'Other'},f.other,{});await tick();task.resolve();await tick();assert.equal(f.controller.current.ref.id,'two');assert.ok(document.querySelector('.reference-card'));
 f.host.importReferenceToLibrary=async()=>{throw Error('write failed')};document.querySelector('.reference-card-foot button').click();await tick();assert.deepEqual(f.calls.at(-1),['error','write failed']);assert.equal(document.querySelector('.reference-card-foot button').disabled,false);f.controller.closeReferenceCard();
});
await test('owned references navigate, unsafe links stay text, and outside click closes',async()=>{
 const f=fixture();f.ref.url='javascript:alert(1)';f.owned.add('one');f.controller.openReferenceCard(f.ref,f.row,{});await tick();assert.equal(document.querySelector('.reference-card a'),null);document.querySelector('.reference-card-foot button').click();assert.deepEqual(f.calls,[['reveal','one']]);assert.equal(f.controller.current,null);f.controller.openReferenceCard(f.ref,f.row,{});await tick();document.body.dispatchEvent(new window.Event('pointerdown',{bubbles:true}));assert.equal(f.controller.current,null);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
