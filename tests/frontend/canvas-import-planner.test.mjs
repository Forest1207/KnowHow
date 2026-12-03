import {test} from 'node:test';import assert from 'node:assert/strict';
import {createKnowHowCanvasImportPlanner} from '../../ui/features/canvas/import-planner.mjs';
const options={allocationPrefix:'import',allocationSeed:'seed',expectedRevision:3,additionalReservedIds:[]};
const state=()=>({schemaVersion:2,topics:[],edges:[],items:[{id:'paper',title:'Preserved'}],notes:[]});
const node=(id,text='Exact\r\nMarkdown')=>({id,type:'text',x:0,y:0,width:200,height:100,text});
const plan=(source,base=state(),settings=options)=>createKnowHowCanvasImportPlanner().planImport(typeof source==='string'?source:JSON.stringify(source),base,'',settings);
test('canvas planner preserves exact text and geometry without mutating the workspace',()=>{
 const base=state(),before=structuredClone(base);Object.freeze(base.topics);Object.freeze(base.edges);Object.freeze(base);const result=plan({nodes:[node('a')],edges:[]},base);assert.equal(result.ok,true);assert.deepEqual(base,before);assert.equal(result.candidate.topics[0].note,'Exact\r\nMarkdown');assert.equal(result.candidate.topics[0].canvasW,200);assert.deepEqual(result.candidate.items,base.items);assert.equal(result.expectedRevision,3);
});
test('canvas planner deterministically remaps collisions and links to the remapped IDs',()=>{
 const base=state();base.topics.push({id:'a'});const source={nodes:[node('a'),node('b')],edges:[{id:'edge',fromNode:'a',toNode:'b'}]},settings={...options,additionalReservedIds:['b']};const first=plan(source,base,settings),second=plan(source,base,settings);assert.equal(first.ok,true);assert.deepEqual(first,second);const [a,b]=first.added.topics;assert.notEqual(a.id,'a');assert.notEqual(b.id,'b');assert.equal(first.added.edges[0].from,a.id);assert.equal(first.added.edges[0].to,b.id);assert.equal(first.candidate.topics[0].id,'a');
});
test('canvas planner retains the difference between absent and empty source labels',()=>{
 const result=plan({nodes:[node('a'),node('b')],edges:[{id:'one',fromNode:'a',toNode:'b'},{id:'two',fromNode:'b',toNode:'a',label:''}]});assert.equal(result.ok,true);assert.equal(Object.hasOwn(result.added.edges[0],'canvasLabel'),false);assert.equal(result.added.edges[1].canvasLabel,'');
});
test('invalid JSON and unsupported source fields block the whole import',()=>{
 for(const source of ['{"nodes":[],"nodes":[],"edges":[]}',{nodes:[{...node('a'),unsupported:true}],edges:[]},{nodes:[{...node('a'),x:0.5}],edges:[]},{nodes:[node('a')],edges:[{id:'e',fromNode:'a',toNode:'missing'}]}]){
  const result=plan(source);assert.equal(result.ok,false);assert.ok(result.blockerCount>0);assert.equal(result.candidate,null);
 }
});
test('empty canvas plans do not add records and invalid revisions cannot produce a candidate',()=>{
 const result=plan({nodes:[],edges:[]});assert.equal(result.ok,true);assert.equal(result.hasAdditions,false);const invalid=plan({nodes:[node('a')],edges:[]},state(),{...options,expectedRevision:-1});assert.equal(invalid.ok,false);assert.equal(invalid.candidate,null);
});
