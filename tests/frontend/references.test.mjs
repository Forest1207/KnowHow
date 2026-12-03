import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {searchTerms,matchesSearchTerms,hiddenSearchTerms,searchHitSnippet} from '../../ui/core/search.mjs';
const temp=await mkdtemp(new URL('../../.frontend-references-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/references.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createReferencesController}=await import(pathToFileURL(temp+'/references.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,40));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
function fixture() {
 document.body.innerHTML='';const calls=[],item={id:'a',doi:'10/a'},references=[{id:'one',title:'Alpha <img src=x>',authors:'Author',year:2024,citedBy:3},{id:'two',title:'Beta',doi:'10/b',citedBy:2}];
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{data:{items:[item]}},referenceCache:new Map(),referenceDetailCache:new Map(),referenceCard:null,el:(tag,cls='',text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node},referenceCacheKey:item=>JSON.stringify([host.session.epoch,item.id,item.doi]),referenceDetailKey:ref=>ref.id,searchTerms,matchesSearchTerms,hiddenSearchTerms,searchHitSnippet,
 api:async()=>{calls.push('fetch');return {references,total:2,source:'test'}},closeReferenceCard:()=>{host.referenceCard=null},openReferenceCard:(ref,row)=>{calls.push(['open',ref.id]);host.referenceCard={ref,row}},referenceInLibrary:ref=>ref.id==='two'?{id:'owned'}:null,revealLibraryItem:id=>calls.push(['reveal',id]),importReferenceToLibrary:async ref=>calls.push(['import',ref.id]),exportReferencesRIS:refs=>calls.push(['export',refs.length])};
 const controller=createReferencesController(host);const mount=(open=true)=>{const node=controller.referencesSection(item,{open});document.body.append(node);return node};return {host,item,references,calls,controller,mount};
}
try {
await test('search preserves field and matching row identity; export retains full references',async()=>{
 const f=fixture(),panel=f.mount();await tick();await tick();const input=panel.querySelector('input'),row=panel.querySelector('.library-reference-item');input.focus();input.value='alpha';input.dispatchEvent(new window.Event('input',{bubbles:true}));await tick();assert.equal(panel.querySelector('input'),input);assert.equal(document.activeElement,input);assert.equal(panel.querySelector('.library-reference-item'),row);assert.equal(panel.querySelectorAll('.library-reference-item').length,1);assert.equal(panel.querySelector('img'),null);assert.equal(panel.querySelector('mark').textContent,'Alpha');panel.querySelector('.library-references-toolbar button').click();assert.deepEqual(f.calls.at(-1),['export',2]);f.controller.dispose();
});
await test('reopening an in-flight reference panel joins request and receives its result',async()=>{
 const f=fixture(),task=deferred();let requests=0;f.host.api=()=>{requests++;return task.promise};const old=f.mount();await tick();old.remove();const panel=f.mount();await tick();assert.equal(requests,1);task.resolve({references:f.references});await tick();assert.equal(old.querySelectorAll('.library-reference-item').length,0);assert.equal(panel.querySelectorAll('.library-reference-item').length,2);f.controller.dispose();
});
await test('failed references retry and saved panel refresh does not refetch cached results',async()=>{
 const f=fixture();let requests=0;f.host.api=async()=>{if(!requests++)throw Error('offline');return {references:f.references}};const panel=f.mount();await tick();assert.match(panel.querySelector('[role=status]').textContent,/offline/);panel.querySelector('.library-references-actions button').click();await tick();assert.equal(requests,2);f.controller.refreshReferences();await tick();assert.equal(requests,2);assert.equal(panel.querySelectorAll('.library-reference-item').length,2);f.controller.dispose();
});
await test('keyboard search and add controls do not accidentally open a reference card',async()=>{
 const f=fixture(),panel=f.mount();await tick();const input=panel.querySelector('input');input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.equal(document.activeElement,panel.querySelector('.library-reference-item'));const add=panel.querySelector('.library-reference-add');add.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.ok(!f.calls.some(call=>Array.isArray(call)&&call[0]==='open'));add.click();assert.deepEqual(f.calls.at(-1),['import','one']);panel.querySelectorAll('.library-reference-add')[1].click();assert.deepEqual(f.calls.at(-1),['reveal','owned']);f.controller.dispose();
});
await test('old account responses cannot populate current references or activate stale rows',async()=>{
 const f=fixture(),task=deferred();f.host.api=()=>task.promise;const panel=f.mount();await tick();f.host.session.epoch++;task.resolve({references:f.references});await tick();assert.equal(panel.querySelectorAll('.library-reference-item').length,0);f.host.api=async()=>({references:f.references});const current=f.mount();await tick();const row=current.querySelector('.library-reference-item');f.host.session.epoch++;row.click();assert.deepEqual(f.calls,[]);f.controller.dispose();
});
await test('changed source identifiers reload the open panel instead of painting old references',async()=>{
 const f=fixture(),task=deferred();let requests=0;f.host.api=()=>++requests===1?task.promise:Promise.resolve({references:[{id:'new',title:'New source'}]});const panel=f.mount();await tick();f.item.doi='10/changed';task.resolve({references:f.references});await tick();await tick();assert.equal(requests,2);assert.match(panel.textContent,/New source/);assert.ok(!panel.textContent.includes('Alpha'));f.controller.dispose();
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
