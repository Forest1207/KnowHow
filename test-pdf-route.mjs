import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {isolatedWorkspaceGate} from './test-support/legacy-api-gate.mjs';
import {emptyState,validate,mergeCrossref} from './lib/pkm.mjs';
import {reconcileManualItem,aiInput,inputFingerprint,reviewPrompt,saveReview,invalidateAI} from './lib/ai-result.mjs';
import {prepareAnalysis,publicPreparation} from './lib/ai-attachments.mjs';
import {discoveryState,stageCandidates} from './lib/discovery.mjs';
import {admitCandidates,dismissCandidates} from './lib/library-admission.mjs';

let source=await readFile(new URL('./lib/api.ts',import.meta.url),'utf8');
source=isolatedWorkspaceGate+source.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
const factory=new Function('env','emptyState','validate','mergeCrossref','fetch','secureStorage','authRoutes','identity','resolveMember','strictOrigin','reconcileManualItem','aiInput','inputFingerprint','reviewPrompt','saveReview','invalidateAI','prepareAnalysis','publicPreparation','runCrossrefSearch','validateCrossrefCheckpoint','sharedCrossrefFetch','discoveryState','stageCandidates','admitCandidates','dismissCandidates','crossrefRetrievalKey','identifyPdf',stripTypeScriptTypes(source)+'\nreturn handle;');

const paper={id:'paper',title:'Untitled',authors:'',date:'',type:'文献',doi:'',url:'',abstract:'',note:'',tags:[],collectionIds:[],links:[],versions:[],attachments:[{id:'pdf1',name:'paper.pdf',size:4,mime:'application/octet-stream',createdAt:'2026-01-01T00:00:00.000Z'}],ai:{status:'not_connected'},aiHistory:[]};
const table=new Map([['pdf1',{id:'pdf1',owner:'alice',item_id:'paper',object_key:'alice/pdf1',name:'paper.pdf',size:4,mime:'application/octet-stream',created_at:'2026-01-01T00:00:00.000Z'}]]);
const state={...emptyState(),items:[paper]};
let calls=0,identified=null;

function fixture(){
 const DB={prepare(sql){return {bind(...args){return {
  async first(){if(sql.startsWith('SELECT payload'))return {payload:JSON.stringify(state),revision:1};if(sql.startsWith('SELECT * FROM attachments')){const a=table.get(args[0]);return a&&a.owner===args[1]&&a.item_id===args[2]?structuredClone(a):null}throw Error(sql)},
  async run(){throw Error(sql)},
 }}}}};
 const BUCKET={async get(){return {async arrayBuffer(){return new Uint8Array([37,80,68,70]).buffer}}}};
 const identifyPdf=async({bytes})=>{calls++;identified=bytes;return {hints:{doi:'10.1234/abc',title:'Known'},candidates:[{title:'Found work',doi:'10.1234/abc'}]}};
 const handle=factory({DB,BUCKET},emptyState,validate,mergeCrossref,globalThis.fetch,()=>true,async()=>null,async(_e,r)=>({provider:'chatgpt',subject:r.headers.get('oai-authenticated-user-id')}),async(_e,r)=>({id:r.headers.get('oai-authenticated-user-id'),role:'owner'}),()=>{},reconcileManualItem,aiInput,inputFingerprint,reviewPrompt,saveReview,invalidateAI,prepareAnalysis,publicPreparation,async()=>{},()=>{},async()=>{},discoveryState,stageCandidates,admitCandidates,dismissCandidates,()=>'',identifyPdf);
 return (path,body,headers={})=>{const h=new Headers({'content-type':'application/json',origin:'https://example.test','oai-authenticated-user-id':'alice',...headers});return handle(new Request('https://example.test'+path,{method:'POST',headers:h,body:JSON.stringify(body)}))};
}

test('PDF identify route returns Crossref candidates for an owned PDF attachment',async()=>{
 calls=0;const call=fixture();const r=await call('/api/attachments/pdf1/identify',{itemId:'paper'});
 assert.equal(r.status,200);const data=await r.json();
 assert.equal(data.itemId,'paper');assert.equal(data.attachmentId,'pdf1');assert.equal(data.hints.doi,'10.1234/abc');
 assert.deepEqual(data.candidates,[{title:'Found work',doi:'10.1234/abc'}]);
 assert.equal(calls,1);assert.equal(identified.byteLength,4);
});

test('PDF identify route rejects foreign items, missing attachments and non-PDF files',async()=>{
 calls=0;const call=fixture();
 let r=await call('/api/attachments/pdf1/identify',{itemId:'other'});assert.equal(r.status,404);
 r=await call('/api/attachments/missing/identify',{itemId:'paper'});assert.equal(r.status,404);
 table.set('pdf1',{...table.get('pdf1'),name:'paper.png'});
 r=await call('/api/attachments/pdf1/identify',{itemId:'paper'});assert.equal(r.status,400);assert.match((await r.json()).error,/仅支持 PDF/);
 assert.equal(calls,0);
 table.set('pdf1',{...table.get('pdf1'),name:'paper.pdf'});
});
