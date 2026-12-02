import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as geometry from '../lib/canvas-geometry.mjs';
import {groundedAnswer,dialogueEvidence} from '../lib/research-dialogue.mjs';
const source=fs.readFileSync(new URL('../ui/app.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('let canvasGeometryQueue='),source.indexOf('\nfunction canvasChildren('));
const initial=()=>({topics:[{id:'node',canvasX:0,canvasY:0}],canvasGroups:[]});
function harness(){
 const storage=new Map(),timers=[],requests=[],messages=[];
 const c={canvasGeometryModel:geometry,canvasGeometryCapability:{supported:true,owner:'owner',epoch:1},sessionUser:{id:'owner'},sessionEpoch:1,sessionExpired:false,state:initial(),revision:1,busy:false,canvasRuntime:null,libraryUndoStack:[],libraryRedoStack:[],clone:structuredClone,AbortSignal,confirm:()=>true,notify:m=>messages.push(m),lock:v=>{c.busy=v},workspaceResponseCanAdvance:r=>r.revision>=c.revision,setTimeout:f=>{timers.push(f);return f},clearTimeout:f=>{const i=timers.indexOf(f);if(i>=0)timers.splice(i,1)},sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)}};
 let cloud=initial(),rev=1,failure=null;
 c.api=async(path,options)=>{requests.push(path);if(path==='/api/state')return {state:structuredClone(cloud),revision:rev};if(failure)throw failure;const patch=geometry.applyGeometry(cloud,JSON.parse(options.body).edits),previousRevision=rev;cloud=patch.state;if(patch.changed)rev++;return {state:structuredClone(cloud),revision:rev,previousRevision,changed:patch.changed}};
 vm.createContext(c);vm.runInContext(code,c);
 return {c,storage,timers,requests,messages,cloud:()=>cloud,setCloud:x=>{cloud=x;rev++},fail:e=>failure=e,stage:x=>{const next=initial();next.topics[0].canvasX=x;c.stageCanvasGeometry(next)}};
}
assert.throws(()=>groundedAnswer({text:'A fabricated finding [99].'},dialogueEvidence(null),{action:'chat'}),/未提供/);
assert.equal(groundedAnswer({text:'普通解释。'},dialogueEvidence(null),{action:'chat'}).text,'普通解释。');
const evidence=dialogueEvidence({id:'session',candidates:[{id:'paper',title:'Paper',abstract:'A result',source:'PubMed'}]});
assert.equal(groundedAnswer({text:'A result [1].'},evidence).citations.length,1);
assert.throws(()=>groundedAnswer({text:'A result [2].'},evidence),/未提供/);
console.log('PASS citation: empty evidence rejected, plain chat and valid references accepted');
{
 const h=harness();h.stage(100);const other=initial();other.topics[0].canvasX=200;h.setCloud(other);await h.c.flushCanvasGeometry();
 assert.equal(h.cloud().topics[0].canvasX,200);assert.equal(h.c.canvasGeometryStatus().conflict,true);assert.equal(h.requests.length,1);assert.equal(h.timers.length,0);
 assert.throws(()=>h.stage(300),/先处理/);
 await h.c.resolveCanvasGeometry('cloud');assert.equal(h.c.state.topics[0].canvasX,200);assert.equal(h.c.canvasGeometryStatus().pending,false);
 console.log('PASS conflict pauses without overwriting; cloud choice clears local pending edits');
}
{
 const h=harness();h.stage(100);const other=initial();other.topics[0].canvasX=200;h.setCloud(other);await h.c.flushCanvasGeometry();
 const persisted=[...h.storage.values()][0];assert.equal(JSON.parse(persisted).conflict,true);
 vm.runInContext('canvasGeometryEpoch=-1',h.c);h.c.canvasGeometryRecover();assert.equal(h.timers.length,0);assert.equal(h.c.canvasGeometryStatus().conflict,true);
 h.c.confirm=()=>false;await h.c.resolveCanvasGeometry('local');assert.equal(h.cloud().topics[0].canvasX,200);
 h.c.confirm=()=>true;await h.c.resolveCanvasGeometry('local');await h.c.flushCanvasGeometry();assert.equal(h.cloud().topics[0].canvasX,100);assert.equal(h.c.canvasGeometryStatus().pending,false);
 console.log('PASS conflict survives reload; only confirmed local choice overwrites position');
}
{
 const h=harness();h.stage(100);h.fail(Object.assign(Error('write failed'),{status:500}));await h.c.flushCanvasGeometry();assert.ok(h.c.canvasGeometryStatus().error);assert.equal(h.messages.length,1);assert.equal(h.timers.length,0);
 h.fail(null);await h.c.resolveCanvasGeometry('retry');await h.c.flushCanvasGeometry();assert.equal(h.cloud().topics[0].canvasX,100);assert.equal(h.c.canvasGeometryStatus().pending,false);assert.equal(h.c.canvasGeometryStatus().error,'');
 console.log('PASS failed save shows error and explicit retry succeeds');
}
{
 const h=harness();h.stage(100);const committed=initial();committed.topics[0].canvasX=100;h.setCloud(committed);h.fail(Error('timeout'));await h.c.flushCanvasGeometry();h.fail(null);await h.c.resolveCanvasGeometry('retry');await h.c.flushCanvasGeometry();assert.equal(h.c.canvasGeometryStatus().pending,false);assert.equal(h.cloud().topics[0].canvasX,100);
 console.log('PASS retry after lost acknowledgement is idempotent');
}
