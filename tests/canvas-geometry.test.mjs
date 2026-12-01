import test from 'node:test';
import assert from 'node:assert/strict';
import {applyGeometry,combineGeometry,geometryDiff} from '../lib/canvas-geometry.mjs';
const create=()=>({topics:[{id:'a',parentId:'file',title:'A',canvasX:30,canvasY:30},{id:'b',parentId:'file',title:'B',canvasX:200,canvasY:50}],canvasGroups:[{id:'g',parentId:'file',x:0,y:10,w:300,h:200}],items:[{id:'p',title:'Preserve'}],edges:[]});
const edit=(s,updates)=>({...s,topics:s.topics.map(t=>({...t,...updates[t.id]}))});
const conflict=e=>e.status===409&&e.code==='canvas_geometry_conflict';
test('successive drag while first write is in-flight, then switch canvas and return',()=>{
 const confirmed=create(), first=geometryDiff(confirmed,edit(confirmed,{a:{canvasX:80}}));
 const local=applyGeometry(confirmed,first,{preview:true}).state;
 const second=geometryDiff(local,edit(local,{a:{canvasX:110},b:{canvasY:95}}));
 assert.equal(confirmed.topics[0].canvasX,30);
 assert.deepEqual(applyGeometry(local,second,{preview:true}).state.topics.map(t=>[t.canvasX,t.canvasY]),[[110,30],[200,95]]);
 const ack=applyGeometry(confirmed,first).state;
 assert.deepEqual(applyGeometry(ack,second).state.topics.map(t=>[t.canvasX,t.canvasY]),[[110,30],[200,95]]);
});
test('coalesces rapid updates without dropping the earliest field precondition',()=>{
 const original=create(), x=edit(original,{a:{canvasX:50}}), xy=edit(x,{a:{canvasX:65,canvasY:75}});
 const coalesced=combineGeometry(geometryDiff(original,x),geometryDiff(x,xy));
 assert.deepEqual(coalesced[0].before,{canvasX:30,canvasY:30});
 assert.deepEqual(coalesced[0].after,{canvasX:65,canvasY:75});
 assert.deepEqual(applyGeometry(original,coalesced).state,xy);
});
test('network timeout after commit can be retried exactly without second write',()=>{
 const original=create(), patch=geometryDiff(original,edit(original,{a:{canvasX:73}}));
 const confirmed=applyGeometry(original,patch).state;
 const same=applyGeometry(confirmed,patch);
 assert.equal(same.changed,false);assert.equal(same.state,confirmed);
 const later=geometryDiff(confirmed,edit(confirmed,{a:{canvasX:118}}));
 assert.equal(applyGeometry(confirmed,later).state.topics[0].canvasX,118);
});
test('remote unrelated changes survive coincident geometry write',()=>{
 const original=create(), patch=geometryDiff(original,edit(original,{a:{canvasX:73}}));
 const remote=edit(original,{a:{title:'New title'},b:{canvasX:400}});
 remote.items=[{id:'new',title:'Different paper'}];
 const written=applyGeometry(remote,patch).state;
 assert.equal(written.topics[0].title,'New title');assert.equal(written.topics[1].canvasX,400);
 assert.deepEqual(written.items,remote.items);
});
test('conflicts are atomic, including missing, duplicate and reparented nodes',()=>{
 const original=create();
 const patch=geometryDiff(original,edit(original,{a:{canvasX:60},b:{canvasY:80}}));
 for(const remote of [edit(original,{b:{canvasY:90}}),edit(original,{b:{parentId:'another'}}),{...original,topics:original.topics.slice(0,1)},{...original,topics:[...original.topics,original.topics[1]]}]){
  assert.throws(()=>applyGeometry(remote,patch),conflict);assert.equal(remote.topics[0].canvasX,30);
 }
});
test('geometry whitelist rejects writes to content and invalid source/group sizes',()=>{
 const original=create(), make=(id,table,before,after)=>({id,table,parentId:'file',before,after});
 assert.throws(()=>applyGeometry(original,[make('a','topics',{title:'A'},{title:'will not change'})]));
 assert.throws(()=>applyGeometry(original,[make('a','topics',{canvasW:null},{canvasW:641})]));
 assert.throws(()=>applyGeometry(original,[make('g','canvasGroups',{w:300},{w:119})]));
 assert.throws(()=>applyGeometry(original,[make('a','__proto__',{canvasX:30},{canvasX:40})]));
 const moved=applyGeometry(original,[make('g','canvasGroups',{x:0},{x:20}),make('a','topics',{canvasX:30},{canvasX:50})]).state;
 assert.equal(moved.canvasGroups[0].x,20);assert.equal(moved.topics[0].canvasX,50);
});
test('legacy fractional input allowed as precondition but newly stored coordinates are integer',()=>{
 const original=edit(create(),{a:{canvasX:30.5}}), next=edit(original,{a:{canvasX:41}});
 assert.deepEqual(applyGeometry(original,geometryDiff(original,next)).state,next);
 assert.throws(()=>applyGeometry(original,geometryDiff(original,edit(original,{a:{canvasX:40.5}}))));
});

test('production catch-all route exposes the geometry PATCH method',async()=>{
 const {readFile}=await import('node:fs/promises');
 const route=await readFile(new URL('../app/api/[...path]/route.ts',import.meta.url),'utf8');
 assert.match(route,/export\s+const\s+PATCH\s*=\s*handle\b/);
});
