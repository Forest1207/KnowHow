import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReferenceActions, findReference, referencesRIS} from '../../ui/features/library/reference-actions.js';
const reference = {title:'Paper',doi:'10.123/ABC'};
function fixture() {
  const shown = [], messages = [], writes = [];
  const runtime = {session:{user:{id:'owner'},epoch:1},workspace:{data:{items:[],collections:[{id:'folder'}]}},route:{collection:'folder'},
    uid:()=> 'new',clone:structuredClone,libraryNavigationKey:()=> 'original',revealLibraryItem:id=>shown.push(id),notify:message=>messages.push(message),
    mutate:async next=>{writes.push(next);runtime.workspace.data=next;return true}};
  return {runtime, shown, messages, writes, actions:createReferenceActions(runtime)};
}
test('reference identity normalizes DOI and prefers live entries over trash',()=>{
  const trash={id:'trash',doi:'doi:10.123/abc',deletedAt:'today'},live={id:'live',doi:'https://doi.org/10.123/ABC'};
  assert.equal(findReference([trash,live],reference,{includeDeleted:true}),live);
  assert.equal(findReference([trash],reference),undefined);
  assert.equal(findReference([trash],reference,{includeDeleted:true}),trash);
  assert.equal(findReference([{pmid:'123'}],{pmid:' 123 '} )?.pmid,'123');
  assert.equal(findReference([{title:' PAPER '}],{title:'paper'})?.title,' PAPER ');
  assert.equal(findReference([{title:''}],{title:''}),undefined);
});
test('import merges nonempty detail and uses an existing collection',async()=>{
  const f=fixture();assert.equal(await f.actions.importReferenceToLibrary(reference,{title:'',abstract:'Summary'}),true);
  const item=f.writes[0].items[0];assert.equal(item.title,'Paper');assert.equal(item.abstract,'Summary');assert.equal(item.doi,'10.123/abc');assert.deepEqual(item.collectionIds,['folder']);assert.deepEqual(f.shown,['new']);
});
test('trash duplicate is revealed with a recovery message without another write',async()=>{
  const f=fixture();f.runtime.workspace.data.items=[{...reference,id:'trash',deletedAt:'today'}];
  await f.actions.importReferenceToLibrary(reference);assert.equal(f.writes.length,0);assert.deepEqual(f.shown,['trash']);assert.match(f.messages[0],/回收站/);
});
test('pending imports deduplicate and completion does not steal navigation',async()=>{
  const f=fixture();let resolve;f.runtime.mutate=()=>new Promise(done=>resolve=done);
  const pending=f.actions.importReferenceToLibrary(reference);assert.equal(await f.actions.importReferenceToLibrary(reference),false);
  f.runtime.libraryNavigationKey=()=> 'another page';resolve(true);assert.equal(await pending,true);assert.deepEqual(f.shown,[]);
});
test('old sessions and failed saves do not navigate, and retry remains available',async()=>{
  const f=fixture();let resolve;f.runtime.mutate=()=>new Promise(done=>resolve=done);
  const pending=f.actions.importReferenceToLibrary(reference);f.runtime.session.epoch++;resolve(true);assert.equal(await pending,false);assert.deepEqual(f.shown,[]);
  f.runtime.mutate=async()=>false;assert.equal(await f.actions.importReferenceToLibrary(reference),false);
  f.runtime.mutate=async()=>true;assert.equal(await f.actions.importReferenceToLibrary(reference),true);
});
test('missing URL cannot import and stale collections are not persisted',async()=>{
  const f=fixture();assert.equal(await f.actions.importReferenceToLibrary({title:'No link'}),false);assert.equal(f.writes.length,0);
  f.runtime.route.collection='removed';await f.actions.importReferenceToLibrary(reference);assert.deepEqual(f.writes[0].items[0].collectionIds,[]);
});
test('RIS preserves author conventions and prevents metadata from injecting record lines',()=>{
  const output=referencesRIS([{id:'crossref-1',title:'Title\nER  - \nTY  - BOOK',authors:'Smith, A.; Doe, B.',year:2026,doi:'10.123/abc'}]);
  assert.match(output,/AU  - Smith, A.\r\nAU  - Doe, B./);assert.equal(output.split('\r\n').filter(line=>line.startsWith('TY  - ')).length,1);assert.match(output,/PY  - 2026/);assert.equal(referencesRIS([]),'');
});
