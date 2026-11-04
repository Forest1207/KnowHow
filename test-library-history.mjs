import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';

// Isolated transaction contracts against the actual application. All HTTP is mocked;
// rendering is excluded so these tests neither need a browser nor contact real data.
class Element {
 constructor(){this.children=[];this.dataset={};this.className='';this.hidden=false;this.textContent=''}
 append(...children){this.children.push(...children)}
 setAttribute(){}
 addEventListener(){}
}
function fixture(){
 const roots=new Map(['homeButton','composer','composerInput','composerAdd','nav','collections','content','breadcrumb','menuToggle','cloudBadge','connection','error','notice','editForm','saveEditor','fields','editor','modalTitle','closeEditor','cancelEditor','addCollection','quickCreate','quickSearch','searchDialog','searchInput','searchResults'].map(id=>[id,new Element()]));
 const document={body:new Element(),createElement:()=>new Element(),querySelector:s=>roots.get(s.slice(1)),querySelectorAll:()=>[],addEventListener(){}};
 const ctx=vm.createContext({window:{},document,console,URL,URLSearchParams,crypto:webcrypto,File:class{},Blob,setTimeout,clearTimeout,localStorage:{getItem:()=>null}});
 vm.runInContext(readFileSync(new URL('./ui/app.js',import.meta.url),'utf8').replace(/init\(\);\s*$/,''),ctx);
 const run=s=>vm.runInContext(s,ctx);
 run(`render=()=>{};sessionUser={id:'alice'};revision=0;state={schemaVersion:2,items:[{id:'a',title:'Alpha',note:'Original',collectionIds:['c','other'],tags:['tag'],attachments:[{id:'pdf',name:'paper.pdf'}],versions:[{id:'v1'}],ai:{status:'success',result:'Review'},aiHistory:[{ai:{result:'Earlier review'}}],provenance:{source:'crossref',doi:'10.test/a'},links:[{url:'https://example.test/paper'}]},{id:'b',title:'Beta',collectionIds:[],attachments:[],links:[]}],collections:[{id:'c',name:'Source'},{id:'d',name:'Destination'},{id:'other',name:'Other'}],topics:[],edges:[],subscriptions:[],runs:[]};
 globalThis.requests=[];globalThis.server=clone(state);globalThis.serverRevision=revision;globalThis.failMode=null;
 globalThis.fetch=async(path,options={})=>{
  const body=options.body?JSON.parse(options.body):null;requests.push({path,method:options.method||'GET',body});
  if(path!=='/api/state')throw Error('Unexpected mocked endpoint: '+path);
  if(options.method==='PUT'){
   if(failMode==='reject')return {ok:false,status:409,json:async()=>({error:'Conflict'})};
   if(body.revision!==serverRevision)return {ok:false,status:409,json:async()=>({error:'Conflict'})};
   server=clone(body.state);serverRevision++;
   if(failMode==='lost-response')throw Error('Lost response after commit');
  }else if(failMode==='readback')throw Error('Readback unavailable');
  return {ok:true,status:200,json:async()=>({state:clone(server),revision:serverRevision})};
 };`);
 return {run,roots,json:s=>JSON.parse(run(`JSON.stringify(${s})`)),writes:()=>run(`requests.filter(x=>x.method==='PUT').length`)};
}
const edit=f=>f.run(`updateLibraryItem('a',x=>{x.note+=' changed'},'Saved')`);

test('successful snapshots bind the saved revision and multiple undo steps rebase safely',async()=>{
 const f=fixture(),original=f.json('state');
 assert.equal(await edit(f),true);assert.equal(f.run('libraryUndoStack[0].afterRevision'),1);
 assert.equal(await edit(f),true);assert.equal(f.run('libraryUndoStack.length'),2);
 assert.equal(await f.run('undoLibraryChange()'),true);assert.equal(f.run('state.items[0].note'),'Original changed');
 assert.equal(f.run('revision'),3);assert.equal(f.run('libraryUndoStack[0].afterRevision'),3);
 assert.equal(await f.run('undoLibraryChange()'),true);assert.deepEqual(f.json('state'),original);
 assert.equal(f.run('libraryUndoStack.length'),0);assert.equal(f.run('revision'),4);
 assert.equal(await f.run('undoLibraryChange()'),false);assert.equal(f.writes(),4);
});

test('upload-like state and revision adoption invalidates an earlier metadata undo',async()=>{
 const f=fixture();await edit(f);
 f.run(`server.items[0].attachments.push({id:'new-file',name:'new.pdf'});serverRevision++;state=clone(server);revision=serverRevision`);
 const current=f.json('state');assert.equal(await f.run('undoLibraryChange()'),false);
 assert.deepEqual(f.json('state'),current);assert.equal(f.writes(),1);assert.equal(f.run('libraryUndoStack.length'),0);
});

test('a new edit drops stale history and undo retains a separately adopted upload',async()=>{
 const f=fixture();await edit(f);
 f.run(`server.items[0].attachments.push({id:'new-file'});serverRevision++;state=clone(server);revision=serverRevision`);
 const adopted=f.json('state');assert.equal(await edit(f),true);assert.equal(f.run('libraryUndoStack.length'),1);
 assert.equal(await f.run('undoLibraryChange()'),true);assert.deepEqual(f.json('state'),adopted);
 assert.equal(await f.run('undoLibraryChange()'),false);
});

test('undo never submits a snapshot from another account',async()=>{
 const f=fixture();await edit(f);f.run(`sessionUser={id:'bob'}`);
 const current=f.json('state');assert.equal(await f.run('undoLibraryChange()'),false);
 assert.equal(f.writes(),1);assert.deepEqual(f.json('state'),current);assert.equal(f.run('libraryUndoStack.length'),0);
});

test('uncertain normal saves and uncertain inverse saves retire all undo history',async()=>{
 for(const operation of ['edit','undo'])for(const failure of ['readback','lost-response']){
  const f=fixture();await edit(f);await edit(f);const current=f.json('state');f.run(`failMode=${JSON.stringify(failure)}`);
  assert.equal(await (operation==='edit'?edit(f):f.run('undoLibraryChange()')),false);
  assert.deepEqual(f.json('state'),current);assert.equal(f.run('libraryUndoStack.length'),0);
  assert.match(f.roots.get('error').textContent,/结果尚未核实.*刷新/);assert.doesNotMatch(f.roots.get('error').textContent,/没有保存|未保存/);
  assert.equal(f.run('libraryUndoBusy'),false);assert.equal(f.run('busy'),false);
 }
});

test('cut alone records intent without any write, trashing, or undo entry',()=>{
 const f=fixture(),original=f.json('state');f.run(`selected='a';collection='c'`);
 assert.equal(f.run('copyLibrarySelection(true)'),true);assert.deepEqual(f.json('state'),original);
 assert.equal(f.writes(),0);assert.equal(f.run('requests.length'),0);assert.equal(f.run('libraryUndoStack.length'),0);
});

test('cut paste moves the original latest item and preserves all unrelated memberships and metadata',async()=>{
 const f=fixture();f.run(`selected='a';collection='c';copyLibrarySelection(true);
 server.items[0].note='Latest note';server.items[0].attachments.push({id:'new-pdf'});server.items[0].aiHistory.push({ai:{result:'Latest history'}});serverRevision++;state=clone(server);revision=serverRevision;collection='d'`);
 const expected=f.json('state.items[0]');expected.collectionIds=['other','d'];
 assert.equal(await f.run('pasteLibraryClipboard()'),true);assert.deepEqual(f.json(`state.items.find(x=>x.id==='a')`),expected);
 assert.equal(f.run('state.items.length'),2);assert.equal(f.run('libraryClipboard'),null);
 assert.equal(await f.run('pasteLibraryClipboard()'),false);assert.equal(f.writes(),1);assert.equal(f.run('state.items.length'),2);
});

test('cut paste to root removes only the original source collection',async()=>{
 const f=fixture();f.run(`selected='a';collection='c';copyLibrarySelection(true);collection='all'`);
 assert.equal(await f.run('pasteLibraryClipboard()'),true);assert.deepEqual(f.json('state.items[0].collectionIds'),['other']);
 assert.equal(f.run('state.items[0].id'),'a');assert.equal(f.run('state.items[0].attachments[0].id'),'pdf');
});

test('cut from root to a collection preserves existing memberships without duplicates',async()=>{
 const f=fixture();f.run(`selected='a';collection='all';copyLibrarySelection(true);collection='other'`);
 await f.run('pasteLibraryClipboard()');assert.deepEqual(f.json('state.items[0].collectionIds'),['c','other']);
 assert.equal(f.run('state.items.length'),2);
});

test('failed paste retains clipboard and original state and a retry moves exactly once',async()=>{
 const f=fixture();f.run(`selected='a';collection='c';copyLibrarySelection(true);collection='d';failMode='reject'`);
 const original=f.json('state'),clipboard=f.json('libraryClipboard');
 assert.equal(await f.run('pasteLibraryClipboard()'),false);assert.deepEqual(f.json('state'),original);assert.deepEqual(f.json('libraryClipboard'),clipboard);
 f.run(`failMode=null`);assert.equal(await f.run('pasteLibraryClipboard()'),true);
 assert.equal(f.run('state.items.length'),2);assert.equal(f.run('libraryClipboard'),null);
 assert.equal(await f.run('pasteLibraryClipboard()'),false);assert.equal(f.writes(),2);
});

test('paste into trash and cross-account paste cannot write or change the original state',async()=>{
 for(const cut of [false,true])for(const change of [`collection=TRASH`,`sessionUser={id:'bob'};collection='d'`]){
  const f=fixture();f.run(`selected='a';collection='c';copyLibrarySelection(${cut});${change}`);
  const original=f.json('state');assert.equal(await f.run('pasteLibraryClipboard()'),false);
  assert.deepEqual(f.json('state'),original);assert.equal(f.writes(),0);
 }
});

test('cut paste rejects a source item removed or trashed after cut',async()=>{
 for(const change of [`state.items=state.items.filter(x=>x.id!=='a')`,`state.items[0].deletedAt='2026-11-04T00:00:00Z'`]){
  const f=fixture();f.run(`selected='a';collection='c';copyLibrarySelection(true);${change};collection='d'`);
  const original=f.json('state');assert.equal(await f.run('pasteLibraryClipboard()'),false);
  assert.deepEqual(f.json('state'),original);assert.equal(f.writes(),0);
 }
});

test('copy remains a repeatable metadata-only duplicate with new ID and no moved attachments',async()=>{
 const f=fixture(),original=f.json('state.items[0]');f.run(`selected='a';collection='c';copyLibrarySelection(false);collection='d'`);
 assert.equal(await f.run('pasteLibraryClipboard()'),true);
 const copied=f.json('state.items[0]');assert.notEqual(copied.id,'a');assert.equal(copied.title,'Alpha 副本');
 assert.deepEqual(copied.attachments,[]);assert.deepEqual(copied.versions,[]);assert.deepEqual(copied.collectionIds,['d']);
 assert.deepEqual(copied.ai,{status:'not_connected'});assert.equal(copied.provenance.source,'manual');
 assert.deepEqual(f.json(`state.items.find(x=>x.id==='a')`),original);assert.notEqual(f.run('libraryClipboard'),null);
 assert.equal(await f.run('pasteLibraryClipboard()'),true);assert.equal(f.run('state.items.length'),4);
 assert.equal(f.run('new Set(state.items.map(x=>x.id)).size'),4);
});

test('account changes during a save or its readback never adopt a late response',async()=>{
 for(const when of ['PUT','GET']){
  const f=fixture();await edit(f);const original=f.json('state');
  f.run(`globalThis.originalFetch=fetch;fetch=async(path,options={})=>{const response=await originalFetch(path,options);if((options.method||'GET')===${JSON.stringify(when)})sessionUser={id:'bob'};return response}`);
  assert.equal(await edit(f),false);assert.deepEqual(f.json('state'),original);
  assert.equal(f.run('libraryUndoStack.length'),0);assert.equal(f.run('busy'),false);
 }
});

test('a new account edit cannot leave the previous account history below its own snapshot',async()=>{
 const f=fixture();await edit(f);f.run(`sessionUser={id:'bob'}`);const current=f.json('state');
 assert.equal(await edit(f),true);assert.equal(f.run('libraryUndoStack.length'),1);
 assert.equal(await f.run('undoLibraryChange()'),true);assert.deepEqual(f.json('state'),current);
 assert.equal(await f.run('undoLibraryChange()'),false);
});
