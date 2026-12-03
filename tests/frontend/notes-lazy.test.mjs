import {test} from 'node:test';import assert from 'node:assert/strict';
import {createNoteEditorLoader} from '../../ui/features/notes/lazy-editor.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function fixture(importer){const calls=[],runtime={session:{user:{id:'u'},epoch:1,expired:false},route:{view:'library'},noteDraft:null,notify:message=>calls.push(message)};return {runtime,calls,loader:createNoteEditorLoader(runtime,importer)}}
test('ordinary startup and navigation do not load the note engine without a draft',async()=>{
 let loads=0;const f=fixture(async()=>{loads++;return {createEditorController:()=>({})}});
 globalThis.sessionStorage={getItem:()=>null};assert.equal(f.loader.peek(),null);assert.equal(await f.loader.flush(),true);await f.loader.restore();assert.equal(loads,0);
 for(const value of ['broken','{}','{"base":{"id":"x"}}']){globalThis.sessionStorage={getItem:()=>value};await f.loader.restore()}assert.equal(loads,0);
});
test('parallel note loads share one engine and subsequent loads reuse it',async()=>{
 const wait=deferred();let loads=0,creates=0;const f=fixture(()=>{loads++;return wait.promise});const first=f.loader.load(),second=f.loader.load();assert.equal(first,second);wait.resolve({createEditorController:()=>{creates++;return {flushNote:()=>false}}});assert.equal(await first,await second);assert.equal(await f.loader.load(),f.loader.peek());assert.equal(loads,1);assert.equal(creates,1);assert.equal(await f.loader.flush(),false);
});
test('failed imports remain retryable and report only current actions',async()=>{
 let loads=0;const f=fixture(async()=>{if(++loads===1)throw Error('offline');return {createEditorController:()=>({newNote:()=>true})}});assert.equal(await f.loader.run('newNote'),false);assert.deepEqual(f.calls,['offline']);assert.equal(await f.loader.run('newNote'),true);assert.equal(loads,2);
});
test('late note entry cannot navigate after page or account changes',async()=>{
 for(const change of [r=>r.route.view='map',r=>r.session.epoch++,r=>r.session.expired=true]){
  const wait=deferred();let opened=0;const f=fixture(()=>wait.promise),result=f.loader.run('switchNote','n');change(f.runtime);wait.resolve({createEditorController:()=>({switchNote:()=>{opened++;return true}})});assert.equal(await result,false);assert.equal(opened,0);assert.deepEqual(f.calls,[]);
 }
});
test('only latest navigation intent runs while the note engine loads',async()=>{
 const wait=deferred(),opened=[];const f=fixture(()=>wait.promise),first=f.loader.run('switchNote','one'),second=f.loader.run('switchNote','two');wait.resolve({createEditorController:()=>({switchNote:id=>{opened.push(id);return true}})});assert.equal(await first,false);assert.equal(await second,true);assert.deepEqual(opened,['two']);
});
test('valid saved drafts load recovery once and stale accounts cannot restore',async()=>{
 globalThis.sessionStorage={getItem:key=>key==='knowhow-note-draft:u'?JSON.stringify({base:{id:'n'},body:'Draft'}):null};
 const wait=deferred();let restored=0;const f=fixture(()=>wait.promise),pending=f.loader.restore();f.runtime.session.epoch++;wait.resolve({createEditorController:()=>({restoreNoteDraft:()=>restored++})});await pending;assert.equal(restored,0);await f.loader.restore();assert.equal(restored,1);
});
