import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-conflict-review-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/conflict-review.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createConflictReview}=await import(pathToFileURL(temp+'/conflict-review.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
async function ready(f){for(let i=0;i<100;i++){if(f.panel.querySelector('h3'))return;await tick()}assert.fail('Conflict review did not render')}
function fixture(missing=false) {
 document.body.innerHTML='<section id="review"></section>';const panel=document.querySelector('#review'),calls=[];
 const draft={item:{id:'a',title:'Local <img src=x>',tags:['one']},generation:1,changed:new Set(['title','tags']),review:true,error:'conflict'};
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{busy:false,data:{items:missing?[]:[{id:'a',title:'Remote',tags:['two']}]}},route:{view:'library',selected:'a'},libraryDrafts:new Map([['a',draft]]),clone:structuredClone,libraryDraftStatus:id=>calls.push(['status',id]),saveLibraryDraft:(id,expected)=>{calls.push(['save',id,expected]);return Promise.resolve(true)},renderLibraryResults:()=>calls.push(['render'])};
 return {host,draft,panel,calls,review:createConflictReview(host,draft,panel)};
}
try {
await test('conflict panel labels and escapes snapshot values',async()=>{
 const f=fixture();await ready(f);assert.deepEqual([...f.panel.querySelectorAll('dt')].map(node=>node.textContent),['标题','标签']);assert.equal(f.panel.querySelector('img'),null);assert.ok(f.panel.textContent.includes('Local <img src=x>'));assert.ok(f.panel.textContent.includes('Remote'));f.review.dispose();
});
await test('accept local rebases only the shown remote snapshot and submits once',async()=>{
 const f=fixture();await ready(f);const expected=structuredClone(f.host.workspace.data.items[0]),button=f.panel.querySelector('button');button.click();button.click();assert.deepEqual(f.draft.base,expected);assert.equal(f.draft.review,false);assert.equal(f.draft.error,'');assert.deepEqual(f.calls.map(call=>call[0]),['save','render']);assert.equal(f.calls[0][2],f.draft);f.review.dispose();
});
await test('accept cloud removes only the reviewed draft and renders current data',async()=>{
 const f=fixture();await ready(f);f.panel.querySelectorAll('button')[1].click();assert.equal(f.host.libraryDrafts.has('a'),false);assert.deepEqual(f.calls,[['render']]);f.review.dispose();
});
await test('updated remote or local values require another review before either choice',async()=>{
 for(const change of ['remote','local','generation','fields','removed'])for(const index of [0,1]) {
  const f=fixture();await ready(f);if(change==='remote')f.host.workspace.data.items[0].title='New remote';if(change==='local')f.draft.item.title='New local';if(change==='generation')f.draft.generation++;if(change==='fields')f.draft.changed.add('authors');if(change==='removed')f.host.workspace.data.items=[];
  f.panel.querySelectorAll('button')[index].click();assert.equal(f.host.libraryDrafts.get('a'),f.draft);assert.equal(f.draft.review,true);assert.deepEqual(f.calls,[['status','a']]);assert.match(f.draft.error,/重新核对/);f.review.dispose();
 }
});
await test('old account, detached, busy and replacement panels cannot choose a version',async()=>{
 for(const change of ['session','detached','busy','draft','selected']) {
  const f=fixture();await ready(f);const buttons=[...f.panel.querySelectorAll('button')];if(change==='session')f.host.session.epoch++;if(change==='detached')f.panel.remove();if(change==='busy')f.host.workspace.busy=true;if(change==='draft')f.host.libraryDrafts.set('a',{...f.draft});if(change==='selected')f.host.route.selected='b';for(const button of buttons)button.click();assert.deepEqual(f.calls,[]);assert.equal(f.draft.review,true);f.review.dispose();
 }
});
await test('missing cloud record explains recovery and offers no discard action',async()=>{
 const f=fixture(true);await ready(f);assert.equal(f.panel.querySelector('button'),null);assert.match(f.panel.textContent,/云端已没有/);f.review.dispose();assert.equal(f.panel.childNodes.length,0);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
