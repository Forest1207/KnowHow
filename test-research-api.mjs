import test from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {readFile} from 'node:fs/promises';
import {emptyState} from './lib/pkm.mjs';
import {createResearchSession,readResearchSession,handleResearchRequest,importResearchCandidates,SESSION_TTL_MS,SESSION_BYTE_LIMIT} from './lib/research-sessions.mjs';
const now=Date.now();
const paper=(id='one')=>({id,title:'Research '+id,authors:['A One','B Two'],date:'2026-01-01',type:'review',doi:'10.1234/'+id,url:'https://doi.org/10.1234/'+id,abstract:'Abstract',journal:'Journal',source:'PubMed',retrievedAt:new Date(now).toISOString(),sourceRecords:[{source:'PubMed',id:'123'}]});
async function fixture(){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']});const db=await mf.getD1Database('DB');
 for(const sql of (await readFile('drizzle/0004_research_sessions.sql','utf8')).split('--> statement-breakpoint'))await db.prepare(sql).run();
 await db.prepare('CREATE TABLE workspaces(owner TEXT PRIMARY KEY,payload TEXT,revision INTEGER)').run();
 const state=emptyState();state.topics=[{id:'node',title:'Node',level:0}];state.collections=[{id:'project',name:'Project'}];
 state.discovery.candidates=Array.from({length:492},(_,i)=>({id:'legacy'+i,title:'Legacy '+i,source:'Crossref',retrievedAt:new Date(now).toISOString(),subscriptionId:'old',query:'old',relevance:{terms:[],matchedTerms:[]},screening:{status:'review',reasons:[]}}));
 await db.prepare('INSERT INTO workspaces VALUES(?,?,0)').bind('a',JSON.stringify(state)).run();
 const read=async owner=>{const r=await db.prepare('SELECT * FROM workspaces WHERE owner=?').bind(owner).first();return r?{state:JSON.parse(r.payload),revision:r.revision}:{state:emptyState(),revision:0}};
 const write=async(owner,state,revision)=>{const r=await db.prepare('UPDATE workspaces SET payload=?,revision=revision+1 WHERE owner=? AND revision=?').bind(JSON.stringify(state),owner,revision).run();if(!r.meta.changes)throw Object.assign(Error('CAS'),{status:409});return {state,revision:revision+1}};
 let run=async plan=>({plan,sources:[{source:'PubMed',status:'success'},{source:'Crossref',status:'error'}],candidates:[paper(),paper('two')]});
 const call=async(path,input,method='POST',owner='a')=>{try{return await handleResearchRequest({request:new Request('https://example.test'+path,{method,...(input?{body:JSON.stringify(input)}:{})}),path,owner,db,read,write,planResearch:x=>x,runResearchSearch:p=>run(p)})}catch(e){return Response.json({error:e.message},{status:e.status||500})}};
 return {db,read,call,setRun:f=>run=f,close:()=>mf.dispose()};
}
test('independent session search preserves 492 legacy candidates and workspace revision; explicit import is scoped',async()=>{const f=await fixture();try{
 const before=await f.read('a');const r=await f.call('/api/research/search',{plan:{question:'test'}});assert.equal(r.status,200);const {session}=await r.json();assert.deepEqual(await f.read('a'),before);assert.equal(session.candidates.length,2);assert.equal(session.sources[1].status,'error');assert.ok(session.temporary);
 const id=session.candidates[0].id,body={sessionId:session.id,candidateIds:[id],revision:0,confirmed:true,typeConfirmations:{[id]:'review'},topicId:'node',collectionId:'project'};
 assert.equal((await f.call('/api/research/import',{...body,revision:9})).status,409);
 assert.equal((await f.call('/api/research/import',{...body,topicId:'foreign'})).status,409);
 assert.equal((await f.call('/api/research/import',{...body,collectionId:'foreign'})).status,409);
 assert.equal((await f.call('/api/research/import',{...body,typeConfirmations:{}})).status,409);
 assert.equal((await f.call('/api/research/import',{...body,candidateIds:['forged']})).status,409);
 const imported=await f.call('/api/research/import',{...body,title:'FORGED',source:'fake'});assert.equal(imported.status,200);const data=await imported.json();assert.equal(data.result.added,1);assert.equal(data.state.items[0].title,'Research one');assert.equal(data.state.items[0].authors,'A One; B Two');assert.equal(data.state.items[0].provenance.source,'PubMed');assert.equal(data.state.items[0].links[0].topic,'node');assert.deepEqual(data.state.items[0].collectionIds,['project']);assert.deepEqual(data.state.discovery,before.state.discovery);
 const repeat=await f.call('/api/research/import',{...body,revision:1});assert.equal(repeat.status,200);assert.equal((await repeat.json()).result.skipped,1);assert.deepEqual(await f.read('a'),{state:data.state,revision:1});assert.equal((await readResearchSession(f.db,'a',session.id)).candidates.length,2);
 }finally{await f.close()}});
test('sessions enforce owner isolation, expiry and explicit temporary deletion',async()=>{const f=await fixture();try{
 const {session}=await(await f.call('/api/research/search',{plan:{question:'test'}})).json();
 assert.equal((await f.call('/api/research/sessions/'+session.id,null,'GET','b')).status,404);
 assert.equal((await f.call('/api/research/sessions/'+session.id,null,'DELETE','b')).status,404);
 assert.equal((await f.call('/api/research/import',{sessionId:session.id,revision:0},'POST','b')).status,404);
 assert.equal((await(await f.call('/api/research/sessions',null,'GET')).json()).sessions.length,1);
 await f.db.prepare('UPDATE research_sessions SET expires_at=? WHERE id=?').bind(now-1,session.id).run();
 assert.equal((await f.call('/api/research/sessions/'+session.id,null,'GET')).status,410);
 assert.equal((await f.call('/api/research/sessions/'+session.id,null,'DELETE')).status,200);
 assert.equal((await f.read('a')).state.discovery.candidates.length,492);
 }finally{await f.close()}});
test('session capacity is atomic, failures clean reservations and expired snapshots alone are reclaimed',async()=>{const f=await fixture();try{
 const run=async()=>({sources:[],candidates:[]});
 await assert.rejects(createResearchSession(f.db,'a',{},async()=>{throw Error('source transport')},now),/source transport/);
 await assert.rejects(createResearchSession(f.db,'a',{},async()=>({sources:[],candidates:[{...paper(),abstract:'a'.repeat(SESSION_BYTE_LIMIT)}]}),now),e=>[413,502].includes(e.status));
 const all=await Promise.allSettled(Array.from({length:31},()=>createResearchSession(f.db,'a',{},run,now)));
 assert.equal(all.filter(r=>r.status==='fulfilled').length,30);assert.equal(all.filter(r=>r.status==='rejected')[0].reason.status,429);
 const newest=await createResearchSession(f.db,'a',{},run,now+SESSION_TTL_MS+1);assert.ok(newest.id);
 assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM research_sessions WHERE owner=?').bind('a').first()).n,1);
 assert.equal((await f.read('a')).revision,0);
 }finally{await f.close()}});
test('import CAS race never overwrites an intervening edit; PMID-only repeat remains duplicate',async()=>{const f=await fixture();try{
 f.setRun(async()=>({sources:[],candidates:[{...paper(),doi:null,pmid:'123',url:'https://pubmed.ncbi.nlm.nih.gov/123/'}]}));
 const {session}=await(await f.call('/api/research/search',{plan:{question:'test'}})).json(),id=session.candidates[0].id;
 const input={sessionId:session.id,candidateIds:[id],revision:0,confirmed:true,typeConfirmations:{[id]:'article'}};
 const before=await f.read('a');let casCalled=false;
 await assert.rejects(handleResearchRequest({request:new Request('https://example.test/api/research/import',{method:'POST',body:JSON.stringify(input)}),path:'/api/research/import',owner:'a',db:f.db,read:f.read,write:async(owner,state,revision)=>{
  casCalled=true;await f.db.prepare('UPDATE workspaces SET revision=revision+1 WHERE owner=?').bind(owner).run();
  const saved=await f.db.prepare('UPDATE workspaces SET payload=?,revision=revision+1 WHERE owner=? AND revision=?').bind(JSON.stringify(state),owner,revision).run();if(!saved.meta.changes)throw Object.assign(Error('CAS'),{status:409});
 }}),e=>e.status===409);
 assert.ok(casCalled);assert.deepEqual((await f.read('a')).state,before.state);
 assert.equal((await f.call('/api/research/import',{...input,revision:1})).status,200);
 const repeat=await f.call('/api/research/import',{...input,revision:2});assert.equal((await repeat.json()).result.skipped,1);assert.equal((await f.read('a')).state.items.length,1);
 }finally{await f.close()}});
test('real retrieval adapter contract persists and imports source evidence without client provenance',async()=>{const {planResearch,runResearchSearch}=await import('./lib/research-search.mjs');const f=await fixture();try{
 const plan=planResearch({question:'cell review',sources:['pubmed','europepmc','crossref']});
 const seen=[];const fetcher=async url=>{seen.push(url.hostname);if(url.hostname==='eutils.ncbi.nlm.nih.gov')return Response.json({esearchresult:{idlist:[],count:'0'}});if(url.hostname==='www.ebi.ac.uk')return Response.json({hitCount:1,resultList:{result:[{id:'321',source:'MED',doi:'10.1234/contract',title:'Cell review',firstPublicationDate:'2026-01-01',abstractText:'Source abstract',pubTypeList:{pubType:['Review']}}]}});return new Response('unavailable',{status:503})};
 f.setRun(p=>runResearchSearch(p,{fetchText:fetcher,crossrefFetch:fetcher}));
 const response=await f.call('/api/research/search',{plan});assert.equal(response.status,200);const {session}=await response.json();assert.equal(seen.length,3);assert.deepEqual(session.sources.map(s=>s.status),['ok','ok','failed']);assert.equal(session.candidates[0].source,'EuropePMC');
 const id=session.candidates[0].id;const r=await f.call('/api/research/import',{sessionId:session.id,candidateIds:[id],revision:0,confirmed:true,typeConfirmations:{[id]:'review'},provenance:{source:'invented'}});assert.equal(r.status,200);const item=(await r.json()).state.items[0];assert.equal(item.provenance.sourceRecords[0].source,'EuropePMC');assert.equal(item.provenance.sourceRecords[0].evidenceFamily,'PubMed');assert.equal(item.abstract,'Source abstract');
 }finally{await f.close()}});

test('import deduplicates mixed DOI/PMID availability and within-batch aliases without overwriting originals',()=>{
 const incoming={...paper('mixed'),pmid:'777'};
 const confirm=(candidate)=>({candidateIds:[candidate.id],confirmed:true,typeConfirmations:{[candidate.id]:'article'}});
 const session=candidates=>({id:'session',createdAt:new Date(now).toISOString(),plan:{question:'test'},candidates});
 let state=emptyState();
 state=importResearchCandidates(state,session([{...incoming,doi:null}]),confirm(incoming)).state;
 const original=structuredClone(state);assert.equal(importResearchCandidates(state,session([incoming]),confirm(incoming)).result.skipped,1);assert.deepEqual(state,original);
 state=emptyState();state=importResearchCandidates(state,session([incoming]),confirm(incoming)).state;
 assert.equal(importResearchCandidates(state,session([{...incoming,doi:null}]),confirm(incoming)).result.skipped,1);
 const candidates=[{...incoming,id:'a',doi:null},{...incoming,id:'b'},{...incoming,id:'c',pmid:null,title:'Different provider title'}];
 // b links the DOI and PMID aliases even though its own item is skipped.
 const result=importResearchCandidates(emptyState(),session(candidates),{candidateIds:['a','b','c'],confirmed:true,typeConfirmations:{a:'article',b:'article',c:'article'}});
 assert.equal(result.result.added,1);assert.equal(result.result.skipped,2);
 const conflicting=[{...incoming,id:'a'},{...incoming,id:'b',doi:'10.1234/different',pmid:'888'}];
 assert.equal(importResearchCandidates(emptyState(),session(conflicting),{candidateIds:['a','b'],confirmed:true,typeConfirmations:{a:'article',b:'article'}}).result.added,2);
});
test('request byte cap rejects declared and chunked oversize before any session or library mutation',async()=>{const f=await fixture();try{
 const before=await f.read('a');let called=0;
 const dispatch=request=>handleResearchRequest({request,path:'/api/research/search',owner:'a',db:f.db,read:f.read,write:()=>{called++},planResearch:()=>{called++},runResearchSearch:()=>{called++}});
 let declaredCanceled=false;
 const declared=new Request('https://example.test/api/research/search',{method:'POST',headers:{'content-length':'30001'},body:new ReadableStream({cancel(){declaredCanceled=true}}),duplex:'half'});
 await assert.rejects(dispatch(declared),e=>e.status===413);assert.equal(declaredCanceled,true);
 for(const headers of [{},{'content-length':'10'}]){
  let chunks=0,canceled=false;
  const request=new Request('https://example.test/api/research/search',{method:'POST',headers,body:new ReadableStream({pull(controller){chunks++;controller.enqueue(new TextEncoder().encode('汉'.repeat(4000)))},cancel(){canceled=true}}),duplex:'half'});
  await assert.rejects(dispatch(request),e=>e.status===413);assert.equal(canceled,true);assert.ok(chunks<=4,'reader stops near byte cap rather than draining source');
 }
 assert.equal(called,0);assert.deepEqual(await f.read('a'),before);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM research_sessions').first()).n,0);
 }finally{await f.close()}});
test('request byte reader preserves split UTF-8, exact byte limit and JSON object validation',async()=>{
 const payload=JSON.stringify({question:'汉'.repeat(9990),padding:'x'.repeat(2)}),bytes=new TextEncoder().encode(payload);assert.equal(bytes.length,30000);
 let received;const dispatch=request=>handleResearchRequest({request,path:'/api/research/plan',planResearch:value=>{received=value;return value}});
 const request=new Request('https://example.test/api/research/plan',{method:'POST',body:new ReadableStream({start(controller){controller.enqueue(bytes.slice(0,15));controller.enqueue(bytes.slice(15));controller.close()}}),duplex:'half'});
 assert.equal((await dispatch(request)).status,200);assert.equal(received.question,'汉'.repeat(9990));
 for(const [body,message] of [['{','JSON 格式无效'],['[]','请求需要 JSON 对象'],['null','请求需要 JSON 对象']])await assert.rejects(dispatch(new Request('https://example.test/api/research/plan',{method:'POST',body})),e=>e.status===400&&e.message===message);
});
