import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {emptyState,validate,createLinkedAttachment} from './lib/pkm.mjs';
import * as collectionOps from './lib/collection-operations.mjs';
import {invalidateAI,reconcileManualItem} from './lib/ai-result.mjs';
import {discoveryState} from './lib/discovery.mjs';

// Isolate route dispatch with in-memory owner-scoped D1/R2 doubles. No browser,
// production bindings, filesystem attachment paths, or external requests run.
// Real persisted operation leases are covered by test-workspace-operations.mjs.
const source=(await readFile(new URL('./lib/api.ts',import.meta.url),'utf8'))
 .replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
const authSource=await readFile(new URL('./lib/auth.ts',import.meta.url),'utf8');
const originSource=authSource.match(/^export function strictOrigin.*$/m)?.[0];
assert.ok(originSource,'load the actual production Origin guard');
const strictOrigin=new Function('fail',stripTypeScriptTypes(originSource.replace('export ',''))+'\nreturn strictOrigin;')((message,status)=>{throw Object.assign(new Error(message),{status})});
const at='2026-01-01T00:00:00.000Z';
const uploaded=(id='pdf')=>({id,name:'owned.pdf',size:4,mime:'application/octet-stream',createdAt:at});
const item=(id,collectionIds=[])=>({id,title:id,type:'文献',authors:'A. Author',date:'2026',doi:'',url:'',abstract:'Original abstract',note:'Keep my notes',tags:['keep'],collectionIds,links:[],versions:[],attachments:[],ai:{status:'not_connected'},aiHistory:[]});
const seed=()=>({...emptyState(),collections:[{id:'root',name:'Root'},{id:'child',name:'Child',parentId:'root'},{id:'outside',name:'Outside'}],items:[{...item('exclusive',['child']),attachments:[uploaded()]},{...item('shared',['root','outside']),attachments:[uploaded('shared-pdf')]},item('unfiled')]});
const failure=(message='Synthetic storage failure',status)=>Object.assign(new Error(message),status?{status}:{});

function fixture(options={}){
 const states=new Map([['alice',{state:seed(),revision:7}],['alice2',{state:{...emptyState(),collections:[{id:'foreign-collection',name:'Private'}],items:[item('foreign-item',['foreign-collection'])]},revision:7}],['a/b',{state:seed(),revision:7}]]);
 if(options.state)states.set('alice',{state:structuredClone(options.state),revision:7});
 const attachments=new Map(),objects=new Map(),trace={sql:[],put:[],get:[],delete:[],lookup:[],identify:[],leases:[],released:[],asserts:0};
 for(const [owner,{state}] of states)for(const record of state.items)for(const attachment of record.attachments){
  const row={id:attachment.id,owner,item_id:record.id,object_key:encodeURIComponent(owner)+'/'+attachment.id,name:attachment.name,size:attachment.size,mime:attachment.mime,created_at:attachment.createdAt};
  attachments.set(owner+':'+row.id,row);objects.set(row.object_key,new Uint8Array([37,80,68,70]));
 }
 const DB={prepare(sql){return {bind(...args){return {
  async first(){trace.sql.push({sql,args,mode:'first'});
   if(sql.startsWith('SELECT payload')){const value=states.get(args[0]);return value?{payload:JSON.stringify(value.state),revision:value.revision}:null}
   if(sql.startsWith('SELECT * FROM attachments')){const row=attachments.get(args[1]+':'+args[0]);return row&&(args.length===2||row.item_id===args[2])?structuredClone(row):null}
   throw Error('Unexpected SQL: '+sql);
  },
  async run(){trace.sql.push({sql,args,mode:'run'});
   if(sql.startsWith('INSERT OR IGNORE INTO workspaces')){if(!states.has(args[0]))states.set(args[0],{state:JSON.parse(args[1]),revision:0});return {meta:{changes:1}}}
   if(sql.startsWith('UPDATE workspaces SET payload=')){
    if(options.onWrite)await options.onWrite({states,attachments,objects,trace,args});
    const current=states.get(args[2]);if(!current||current.revision!==args[3])return {meta:{changes:0}};
    states.set(args[2],{state:JSON.parse(args[0]),revision:current.revision+1});return {meta:{changes:1}};
   }
   if(sql.startsWith('INSERT INTO attachments')){
    if(options.onInsert)await options.onInsert({states,attachments,objects,trace,args});
    const [id,owner,item_id,object_key,name,size,mime,created_at]=args;
    attachments.set(owner+':'+id,{id,owner,item_id,object_key,name,size,mime,created_at});return {meta:{changes:1}};
   }
   if(sql.startsWith('UPDATE attachments SET item_id=? WHERE id=? AND owner=? AND item_id=?')){if(options.onMove)await options.onMove({states,attachments,objects,trace,args});const row=attachments.get(args[2]+':'+args[1]);if(!row||row.item_id!==args[3])return {meta:{changes:0}};row.item_id=args[0];return {meta:{changes:1}}}
   if(sql.startsWith('DELETE FROM attachments WHERE id=? AND owner=?'))return {meta:{changes:Number(attachments.delete(args[1]+':'+args[0]))}};
   throw Error('Unexpected SQL: '+sql);
  },
 }}}}};
 const BUCKET={
  async put(key,buffer,metadata){trace.put.push({key,metadata});if(options.onPut)await options.onPut({states,attachments,objects,trace,key});objects.set(key,new Uint8Array(buffer));},
  async get(key){trace.get.push(key);const bytes=objects.get(key);return bytes?{body:bytes,async arrayBuffer(){return bytes.slice().buffer}}:null},
  async delete(key){trace.delete.push(key);if(options.onDelete)await options.onDelete({states,attachments,objects,trace,key});objects.delete(key)},
 };
 const deps={
  env:{DB,BUCKET},emptyState,validate,createLinkedAttachment,collectionOps,invalidateAI,reconcileManualItem,discoveryState,strictOrigin,
  console:{error(){}},fetch:async()=>{throw Error('External fetch must not run in route tests')},
  authRoutes:async()=>null,
  resolveMember:async(_env,request)=>{const id=request.headers.get('x-test-owner');return states.has(id)?{id,role:'owner'}:null},
  identity:async(_env,request)=>request.headers.get('x-test-owner')==='uninvited'?{subject:'uninvited'}:null,
  beginWorkspaceOperation:async(_db,owner)=>{const operation={id:crypto.randomUUID(),owner,epoch:0};trace.leases.push(operation);return operation},
  assertWorkspaceOperation:async(_db,operation)=>{trace.asserts++;assert.ok(operation);if(options.onAssert)await options.onAssert({states,attachments,objects,trace,operation})},
  endWorkspaceOperation:async(_db,operation)=>{trace.released.push(operation)},
  lookupIdentifier:async(db,identifier)=>{assert.equal(db,DB);trace.lookup.push(identifier);return options.lookup?await options.lookup(identifier):{kind:'doi',identifier,candidates:[{source:'Crossref',title:'Lookup result',doi:identifier}]};},
  identifyPdf:async({db,bytes})=>{assert.equal(db,DB);trace.identify.push(bytes);return {hints:{doi:'10.1234/example'},candidates:[{title:'Owned PDF'}]}},
 };
 const handle=new Function(...Object.keys(deps),stripTypeScriptTypes(source)+'\nreturn handle;')(...Object.values(deps));
 const call=(path,body,settings={})=>{
  const headers=new Headers({'content-type':settings.raw?'application/octet-stream':'application/json',origin:'https://example.test','x-test-owner':settings.owner??'alice',...settings.headers});
  if(settings.noOrigin)headers.delete('origin');
  return handle(new Request('https://example.test'+path,{method:settings.method||'POST',headers,...(body===undefined?{}:{body:settings.raw?body:JSON.stringify(body)})}));
 };
 const snapshot=()=>structuredClone({states:[...states],attachments:[...attachments],objects:[...objects]});
 return {call,states,attachments,objects,trace,snapshot};
}
const actions=[
 ['/api/identifiers/lookup',{identifier:'10.1234/example'}],
 ['/api/collections/operate',{command:'rename',id:'root',name:'Changed',revision:7}],
 ['/api/attachment-links',{itemId:'exclusive',url:'https://example.org/file',name:'A link',revision:7}],
 ['/api/files',new Uint8Array([1,2,3]),{raw:true,headers:{'x-filename':'standalone.pdf'}}],
 ['/api/attachments/move',{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'unfiled',revision:7}],
];

test('all new routes require authenticated membership before storage, lookup or upload',async()=>{
 for(const owner of ['stranger','uninvited'])for(const [path,body,settings] of actions){
  const f=fixture(),before=f.snapshot(),response=await f.call(path,body,{...settings,owner});
  assert.equal(response.status,owner==='stranger'?401:403,path);
  assert.deepEqual(f.snapshot(),before);assert.equal(f.trace.leases.length,0);assert.equal(f.trace.lookup.length,0);assert.equal(f.trace.put.length,0);
 }
});

test('account switches and invalid Origin are rejected before new-route side effects',async()=>{
 for(const [path,body,settings] of actions)for(const guard of [{headers:{'x-pkm-user':'alice2'}},{headers:{origin:'https://attacker.test'}},{headers:{'sec-fetch-site':'cross-site'}},{noOrigin:true}]){
  const f=fixture(),before=f.snapshot(),response=await f.call(path,body,{...settings,...guard,headers:{...settings?.headers,...guard.headers}});
  assert.equal(response.status,guard.headers?.['x-pkm-user']?409:403,path);
  assert.deepEqual(f.snapshot(),before);assert.equal(f.trace.leases.length,0);assert.equal(f.trace.lookup.length,0);assert.equal(f.trace.put.length,0);
 }
});

test('new routes do not perform their operations through GET',async()=>{
 const f=fixture(),before=f.snapshot();
 for(const [path] of actions)assert.equal((await f.call(path,undefined,{method:'GET'})).status,404,path);
 assert.deepEqual(f.snapshot(),before);assert.equal(f.trace.leases.length,0);assert.equal(f.trace.lookup.length,0);
});

test('identifier lookup returns candidates without importing or changing the workspace',async()=>{
 const f=fixture(),before=f.snapshot(),response=await f.call('/api/identifiers/lookup',{identifier:'10.1234/example',owner:'alice2'});
 assert.equal(response.status,200);assert.deepEqual((await response.json()).candidates,[{source:'Crossref',title:'Lookup result',doi:'10.1234/example'}]);
 assert.deepEqual(f.trace.lookup,['10.1234/example']);assert.deepEqual(f.snapshot(),before);assert.equal(f.trace.leases[0].owner,'alice');assert.deepEqual(f.trace.released,f.trace.leases);
 assert.equal(f.trace.sql.length,0);assert.equal(f.trace.asserts,1);
});

test('identifier lookup rejects oversized/malformed requests and propagates safe source failures',async()=>{
 const f=fixture({lookup:()=>{throw failure('Invalid identifier',400)}}),before=f.snapshot();
 assert.equal((await f.call('/api/identifiers/lookup',{identifier:'x'.repeat(2100)})).status,413);
 assert.equal(f.trace.lookup.length,0);
 assert.equal((await f.call('/api/identifiers/lookup','not an object')).status,400);
 assert.equal(f.trace.lookup.length,0);
 const response=await f.call('/api/identifiers/lookup',{identifier:'bad'});assert.equal(response.status,400);assert.equal((await response.json()).error,'Invalid identifier');
 assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('identifier lookup discards results if the owner operation was invalidated',async()=>{
 const f=fixture({onAssert:()=>{throw failure('Operation invalidated',409)}}),before=f.snapshot();
 const response=await f.call('/api/identifiers/lookup',{identifier:'10.1234/example'});
 assert.equal(response.status,409);assert.equal(f.trace.lookup.length,1);assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('collection create, rename, move and copy preserve item and attachment identity',async()=>{
 const f=fixture(),other=structuredClone(f.states.get('alice2')),originalItems=structuredClone(f.states.get('alice').state.items);
 let response=await f.call('/api/collections/operate',{command:'create',name:'New child',parentId:'outside',revision:7});assert.equal(response.status,200);
 let result=await response.json();const created=result.state.collections.find(c=>c.name==='New child');assert.equal(created.parentId,'outside');assert.equal(result.revision,8);
 response=await f.call('/api/collections/operate',{command:'rename',id:created.id,name:'Renamed',revision:8});assert.equal(response.status,200);
 response=await f.call('/api/collections/operate',{command:'move',id:created.id,parentId:null,revision:9});assert.equal(response.status,200);
 response=await f.call('/api/collections/operate',{command:'copy',id:'root',parentId:'outside',name:'Root copy',revision:10});assert.equal(response.status,200);
 result=await response.json();const copy=result.state.collections.find(c=>c.name==='Root copy'),childCopy=result.state.collections.find(c=>c.parentId===copy.id);
 assert.equal(copy.parentId,'outside');assert.notEqual(childCopy.id,'child');assert.equal(result.state.items.length,originalItems.length);
 for(const record of result.state.items){const original=originalItems.find(i=>i.id===record.id);assert.deepEqual(record.attachments,original.attachments);assert.deepEqual(record.versions,original.versions);assert.equal(record.note,original.note)}
 assert.ok(result.state.items.find(i=>i.id==='exclusive').collectionIds.includes(childCopy.id));assert.deepEqual(f.states.get('alice2'),other);
 assert.equal(f.trace.put.length,0);assert.equal(f.trace.delete.length,0);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('collection operations reject stale revisions, invalid hierarchy and foreign IDs atomically',async()=>{
 const f=fixture(),before=f.snapshot();
 for(const body of [
  {command:'rename',id:'root',name:'Stale',revision:6},
  {command:'rename',id:'root',name:'Missing revision'},
  {command:'rename',id:'root',name:'String revision',revision:'7'},
  {command:'move',id:'root',parentId:'child',revision:7},
  {command:'move',id:'root',parentId:'foreign-collection',revision:7},
  {command:'rename',id:'foreign-collection',name:'Cannot cross owners',revision:7,owner:'alice2'},
  {command:'create',name:' ',revision:7},
  {command:'unsupported',revision:7},
 ]){
  const response=await f.call('/api/collections/operate',body);assert.ok([400,404,409].includes(response.status));assert.deepEqual(f.snapshot(),before);
 }
 assert.deepEqual(f.trace.released,f.trace.leases);assert.equal(f.trace.sql.filter(q=>q.mode==='run').length,0);
});

test('collection delete needs explicit confirmation and plain delete keeps all records/files',async()=>{
 const f=fixture(),before=f.snapshot(),original=f.states.get('alice').state;
 for(const command of ['delete','deleteItems'])for(const confirmed of [undefined,false,'true',1]){
  assert.equal((await f.call('/api/collections/operate',{command,id:'root',revision:7,confirmed})).status,400);assert.deepEqual(f.snapshot(),before);
 }
 const response=await f.call('/api/collections/operate',{command:'delete',id:'root',revision:7,confirmed:true});assert.equal(response.status,200);
 const {state,revision}=await response.json();assert.equal(revision,8);assert.deepEqual(state.collections,[{id:'outside',name:'Outside'}]);
 assert.deepEqual(state.items.map(i=>i.id),original.items.map(i=>i.id));assert.deepEqual(state.items.find(i=>i.id==='exclusive').collectionIds,[]);assert.deepEqual(state.items.find(i=>i.id==='shared').collectionIds,['outside']);
 assert.deepEqual([...f.attachments],before.attachments);assert.deepEqual([...f.objects],before.objects);assert.equal(f.trace.delete.length,0);
});

test('delete-with-items removes only exclusive subtree records and retains shared item files',async()=>{
 const f=fixture(),other=structuredClone(f.states.get('alice2')),shared=structuredClone(f.states.get('alice').state.items.find(i=>i.id==='shared'));
 const response=await f.call('/api/collections/operate',{command:'deleteItems',id:'root',revision:7,confirmed:true});assert.equal(response.status,200);
 const {state}=await response.json();assert.deepEqual(state.items.map(i=>i.id),['shared','unfiled']);assert.deepEqual(state.items[0],{...shared,collectionIds:['outside']});
 assert.ok(f.attachments.has('alice:shared-pdf'));assert.ok(f.objects.has('alice/shared-pdf'));assert.deepEqual(f.states.get('alice2'),other);assert.equal(f.trace.delete.length,0);
});

test('collection CAS race refuses to overwrite a newer workspace',async()=>{
 const f=fixture({onWrite:({states})=>{const latest=structuredClone(states.get('alice'));latest.revision=8;latest.state.items[0].title='Concurrent edit';states.set('alice',latest)}});
 const response=await f.call('/api/collections/operate',{command:'rename',id:'root',name:'Stale rename',revision:7});assert.equal(response.status,409);
 assert.equal(f.states.get('alice').revision,8);assert.equal(f.states.get('alice').state.collections[0].name,'Root');assert.equal(f.states.get('alice').state.items[0].title,'Concurrent edit');assert.deepEqual(f.trace.released,f.trace.leases);
});

test('linked attachments remain URL metadata, keep uploaded PDFs, and never fetch bytes',async()=>{
 const f=fixture(),before=structuredClone(f.states.get('alice').state.items[0]);
 const response=await f.call('/api/attachment-links',{itemId:'exclusive',url:'https://EXAMPLE.org/document.pdf',name:' Remote PDF ',revision:7,owner:'alice2'});assert.equal(response.status,200);
 const {state,attachment,revision}=await response.json();assert.equal(revision,8);assert.equal(attachment.kind,'link');assert.equal(attachment.url,'https://example.org/document.pdf');assert.equal(attachment.name,'Remote PDF');
 assert.deepEqual(Object.keys(attachment).sort(),['createdAt','id','kind','name','url']);assert.deepEqual(state.items[0].attachments,[...before.attachments,attachment]);assert.equal(state.items[0].note,before.note);assert.deepEqual(state.items[0].versions,before.versions);
 assert.equal(f.trace.get.length,0);assert.equal(f.trace.put.length,0);assert.equal(f.trace.lookup.length,0);assert.equal(f.trace.identify.length,0);
 assert.equal((await f.call('/api/attachments/'+attachment.id,undefined,{method:'GET'})).status,404);
 assert.equal((await f.call('/api/attachments/'+attachment.id+'/identify',{itemId:'exclusive'})).status,404);
});

test('linked attachment API rejects local paths, executable protocols, credentials and malformed URLs',async()=>{
 const f=fixture(),before=f.snapshot();
 for(const url of ['file:///tmp/private.pdf','/tmp/private.pdf','C:\\Users\\person\\private.pdf','\\\\server\\private.pdf','smb://server/file','javascript:alert(1)','data:application/pdf;base64,AA==','ftp://example.org/file','https://user:password@example.org/file','https://@example.org/file','https://example.org/has space','https://example.org/has\\slash','https://example.org/\nfile','https://','']){
  const response=await f.call('/api/attachment-links',{itemId:'exclusive',url,name:'Invalid',revision:7});assert.equal(response.status,400,url);assert.deepEqual(f.snapshot(),before);
 }
 assert.equal(f.trace.put.length,0);assert.equal(f.trace.get.length,0);
});

test('linked attachment API enforces owner and revision and invalidates existing AI results',async()=>{
 const state=seed();state.items[0].ai={status:'success',result:'Previously generated result'};
 const f=fixture({state}),before=f.snapshot();
 for(const [itemId,revision,status] of [['foreign-item',7,404],['exclusive',6,409],['exclusive',undefined,409]]){
  assert.equal((await f.call('/api/attachment-links',{itemId,revision,url:'https://example.org/file',name:'Link'})).status,status);assert.deepEqual(f.snapshot(),before);
 }
 const response=await f.call('/api/attachment-links',{itemId:'exclusive',revision:7,url:'https://example.org/file',name:'Link'});assert.equal(response.status,200);
 const saved=(await response.json()).state.items[0];assert.equal(saved.ai.status,'stale');assert.equal(saved.aiHistory.length,1);assert.equal(saved.aiHistory[0].ai.result,'Previously generated result');
});

test('ordinary workspace imports cannot fabricate linked or uploaded attachments',async()=>{
 const f=fixture(),state=structuredClone(f.states.get('alice').state),original=structuredClone(state.items[0].attachments);
 state.items[0].attachments.push(createLinkedAttachment({url:'https://example.org/forged',name:'Forged link'}),uploaded('forged-file'));
 state.items.push({...item('forged-item'),attachments:[createLinkedAttachment({url:'https://example.org/forged',name:'Forged new link'})]});
 const response=await f.call('/api/state',{state,revision:7},{method:'PUT'});assert.equal(response.status,200);
 const saved=(await response.json()).state;assert.deepEqual(saved.items[0].attachments,original);assert.deepEqual(saved.items.at(-1).attachments,[]);assert.equal(f.trace.put.length,0);
});

test('standalone file upload creates one owner-scoped record with real bytes and collection membership',async()=>{
 const f=fixture(),other=structuredClone(f.states.get('alice')),beforeCount=f.states.get('a/b').state.items.length;
 const actual=await f.call('/api/files?collectionId=child&owner=alice',new Uint8Array([37,80,68,70]),{raw:true,owner:'a/b',headers:{'x-filename':encodeURIComponent('sample / report.pdf'),'content-type':'application/pdf'}});
 assert.equal(actual.status,200);const {state,revision,itemId,attachment}=await actual.json();const saved=state.items.find(i=>i.id===itemId);
 assert.equal(state.items.length,beforeCount+1);assert.equal(revision,8);assert.equal(saved.type,'attachment');assert.equal(saved.title,'sample _ report.pdf');assert.deepEqual(saved.collectionIds,['child']);assert.deepEqual(saved.attachments,[attachment]);assert.equal(attachment.mime,'application/octet-stream');assert.equal(attachment.size,4);
 assert.equal(f.attachments.get('a/b:'+attachment.id).item_id,itemId);assert.equal(f.attachments.get('a/b:'+attachment.id).owner,'a/b');assert.deepEqual([...f.objects.get('a%2Fb/'+attachment.id)],[37,80,68,70]);
 assert.equal(f.trace.identify.length,0);assert.equal(f.trace.lookup.length,0);
 assert.deepEqual(f.states.get('alice'),other);
 assert.equal((await f.call('/api/attachments/'+attachment.id,undefined,{method:'GET',owner:'alice'})).status,404);
 assert.equal((await f.call('/api/attachments/'+attachment.id,undefined,{method:'GET',owner:'a/b'})).status,200);
});

test('existing attachment upload and PDF identification continue to use the selected owned item',async()=>{
 const f=fixture(),before=structuredClone(f.states.get('alice').state.items[0]);
 const response=await f.call('/api/attachments?itemId=exclusive',new Uint8Array([37,80,68,70]),{raw:true,headers:{'x-filename':'new.pdf'}});assert.equal(response.status,200);
 const result=await response.json();assert.equal(result.itemId,'exclusive');assert.equal(result.state.items.length,3);assert.deepEqual(result.state.items[0].attachments.slice(0,-1),before.attachments);assert.equal(result.state.items[0].title,before.title);assert.equal(result.state.items[0].note,before.note);
 const identify=await f.call('/api/attachments/'+result.attachment.id+'/identify',{itemId:'exclusive'});assert.equal(identify.status,200);assert.equal((await identify.json()).itemId,'exclusive');assert.deepEqual([...f.trace.identify[0]],[37,80,68,70]);
 assert.equal((await f.call('/api/attachments/'+result.attachment.id+'/identify',{itemId:'foreign-item'},{owner:'alice2'})).status,404);
});

test('standalone uploads reject invalid targets, empty or oversized bodies, and bad filename encoding',async()=>{
 const f=fixture(),before=f.snapshot();
 const cases=[
  ['/api/files?collectionId=foreign-collection',new Uint8Array([1]),{},400],
  ['/api/files',new Uint8Array(),{},400],
  ['/api/files',new Uint8Array([1]),{'content-length':String(20*1024*1024+1)},413],
  ['/api/files',new Uint8Array([1]),{'x-filename':'%E0%A4%A'},400],
 ];
 for(const [path,bytes,headers,status] of cases){assert.equal((await f.call(path,bytes,{raw:true,headers})).status,status);assert.deepEqual(f.snapshot(),before)}
 assert.equal(f.trace.put.length,0);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('standalone upload rejects a filename that would produce an invalid workspace title',async()=>{
 const f=fixture(),before=f.snapshot();
 const response=await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'%20%20'}});
 assert.equal(response.status,400);assert.deepEqual(f.snapshot(),before);assert.equal(f.trace.put.length,0);
});

test('standalone upload validates library capacity before storing file bytes',async()=>{
 const state={...emptyState(),items:Array.from({length:10000},(_,i)=>item('entry-'+i))};
 assert.equal(validate(state).items.length,10000);
 const f=fixture({state});
 const response=await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'overflow.pdf'}});
 assert.equal(response.status,400);assert.equal(f.states.get('alice').state.items.length,10000);assert.equal(f.states.get('alice').revision,7);assert.equal(f.trace.put.length,0);
});

test('standalone upload rolls back when final attachment metadata exceeds the 6 MiB workspace limit',async()=>{
 const limit=6*1024*1024,filename='overflow.pdf';
 const state={...emptyState(),items:Array.from({length:64},(_,i)=>({...item('entry-'+i),note:''}))};
 // Match the new record before the route adds attachment metadata and AI state.
 // Leave exactly 80 bytes free so this initial validation succeeds, while the
 // final attachment reference necessarily crosses the serialized-size limit.
 const prospective={id:'00000000-0000-0000-0000-000000000000',title:filename,type:'attachment',authors:'',date:'',doi:'',url:'',abstract:'',note:'',tags:[],collectionIds:[],links:[],attachments:[],versions:[]};
 const beforeAttachment={...state,items:[prospective,...state.items]};
 let remaining=limit-80-Buffer.byteLength(JSON.stringify(beforeAttachment));
 for(const record of state.items){const length=Math.min(100000,remaining);record.note='x'.repeat(length);remaining-=length}
 assert.equal(remaining,0);assert.equal(Buffer.byteLength(JSON.stringify(beforeAttachment)),limit-80);
 assert.equal(validate(state).items.length,64);assert.equal(validate(beforeAttachment).items.length,65);
 const f=fixture({state}),before=f.snapshot();
 const response=await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':filename}});
 assert.ok([400,413].includes(response.status));assert.match((await response.json()).error,/6 MB|过大|容量/);
 assert.equal(f.trace.put.length,1,'the initial size check must pass');
 assert.equal(f.trace.sql.filter(q=>q.sql.startsWith('INSERT INTO attachments')).length,1);
 assert.equal(f.trace.sql.filter(q=>q.sql.startsWith('UPDATE workspaces')).length,0,'oversized final state must not be committed');
 assert.deepEqual(f.trace.delete,f.trace.put.map(p=>p.key));assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('failed standalone object write leaves no record or attachment row',async()=>{
 const f=fixture({onPut:()=>{throw failure()}}),before=f.snapshot();
 assert.equal((await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'broken.pdf'}})).status,500);
 assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('failed standalone attachment insert removes the uploaded object without creating a ghost item',async()=>{
 const f=fixture({onInsert:()=>{throw failure()}}),before=f.snapshot();
 assert.equal((await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'broken.pdf'}})).status,500);
 assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.delete,f.trace.put.map(p=>p.key));assert.deepEqual(f.trace.released,f.trace.leases);
});

test('standalone workspace save failure rolls back only this owner upload and releases the lease',async()=>{
 const f=fixture({onWrite:()=>{throw failure()}}),before=f.snapshot();
 assert.equal((await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'broken.pdf'}})).status,500);
 assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.delete,f.trace.put.map(p=>p.key));
 const cleanup=f.trace.sql.find(q=>q.sql.startsWith('DELETE FROM attachments'));assert.equal(cleanup.args[1],'alice');assert.deepEqual(f.trace.released,f.trace.leases);
});

test('standalone CAS conflict preserves concurrent edits and removes the rejected file',async()=>{
 const f=fixture({onWrite:({states})=>{const latest=structuredClone(states.get('alice'));latest.revision=8;latest.state.items[0].note='Concurrent note';states.set('alice',latest)}}),before=f.snapshot();
 assert.equal((await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'stale.pdf'}})).status,409);
 assert.equal(f.states.get('alice').revision,8);assert.equal(f.states.get('alice').state.items.length,3);assert.equal(f.states.get('alice').state.items[0].note,'Concurrent note');assert.deepEqual([...f.attachments],before.attachments);assert.deepEqual([...f.objects],before.objects);assert.deepEqual(f.trace.released,f.trace.leases);
});

test('standalone rollback still deletes its attachment row if object cleanup fails',async()=>{
 const f=fixture({onWrite:()=>{throw failure('Original CAS conflict',409)},onDelete:()=>{throw failure('Object cleanup unavailable')}}),before=f.snapshot();
 const response=await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'rejected.pdf'}});
 assert.equal(response.status,409);assert.deepEqual([...f.states],before.states);assert.deepEqual([...f.attachments],before.attachments);assert.equal(f.trace.delete.length,1);assert.deepEqual(f.trace.released,f.trace.leases);
 // R2 cleanup is unavailable, but the unreferenced object is not reachable
 // through the authenticated download API after the row cleanup succeeds.
 const id=f.trace.put[0].key.split('/').at(-1);
 assert.equal((await f.call('/api/attachments/'+id,undefined,{method:'GET'})).status,404);
});

test('standalone upload interrupted by lease invalidation cleans its transient bytes',async()=>{
 const f=fixture({onAssert:({trace})=>{if(trace.asserts===2)throw failure('Operation invalidated',409)}}),before=f.snapshot();
 assert.equal((await f.call('/api/files',new Uint8Array([1]),{raw:true,headers:{'x-filename':'stale.pdf'}})).status,409);
 assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.trace.delete,f.trace.put.map(p=>p.key));assert.deepEqual(f.trace.released,f.trace.leases);
});

test('attachment move re-files the owned row and workspace entry together and keeps the bytes',async()=>{
 const f=fixture(),response=await f.call('/api/attachments/move',{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'unfiled',revision:7}),data=await response.json();
 assert.equal(response.status,200);assert.equal(data.revision,8);
 const saved=f.states.get('alice').state;
 assert.deepEqual(saved.items.find(i=>i.id==='exclusive').attachments,[]);
 assert.deepEqual(saved.items.find(i=>i.id==='unfiled').attachments.map(a=>a.id),['pdf']);
 assert.equal(f.attachments.get('alice:pdf').item_id,'unfiled');assert.ok(f.objects.has('alice/pdf'));assert.equal(f.trace.delete.length,0);
});

test('attachment move rejects stale revisions, foreign or trashed targets and same-item moves without side effects',async()=>{
 const trashed=seed();trashed.items.find(i=>i.id==='unfiled').deletedAt=at;
 for(const [body,status,options] of [
  [{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'unfiled',revision:6},409],
  [{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'foreign-item',revision:7},404],
  [{attachmentId:'shared-pdf',fromItemId:'exclusive',toItemId:'unfiled',revision:7},404],
  [{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'exclusive',revision:7},400],
  [{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'unfiled',revision:7},404,{state:trashed}],
 ]){const f=fixture(options),before=f.snapshot(),response=await f.call('/api/attachments/move',body);assert.equal(response.status,status,JSON.stringify(body));assert.deepEqual(f.snapshot(),before)}
});

test('attachment move restores the row when the workspace CAS write loses a race',async()=>{
 const f=fixture({onWrite:({states})=>{const current=states.get('alice');states.set('alice',{...current,revision:current.revision+1})}});
 const response=await f.call('/api/attachments/move',{attachmentId:'pdf',fromItemId:'exclusive',toItemId:'unfiled',revision:7});
 assert.equal(response.status,409);assert.equal(f.attachments.get('alice:pdf').item_id,'exclusive');
 assert.deepEqual(f.states.get('alice').state.items.find(i=>i.id==='exclusive').attachments.map(a=>a.id),['pdf']);
});
