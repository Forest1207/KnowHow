import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {Miniflare} from 'miniflare';
import {sharedCrossrefFetch} from './lib/crossref-gate.mjs';
async function fixture(){const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']});const db=await mf.getD1Database('DB');for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())for(const statement of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint'))if(statement.trim())await db.prepare(statement.trim()).run();return {db,close:()=>mf.dispose()}}
const url='https://api.crossref.org/works';
test('shared D1 gate serializes independent transports and spaces requests',async()=>{const f=await fixture();try{let active=0,max=0;const starts=[];const mock=async()=>{active++;max=Math.max(max,active);starts.push(Date.now());await new Promise(r=>setTimeout(r,40));active--;return Response.json({ok:true})};await Promise.all([sharedCrossrefFetch(f.db,url,{},mock),sharedCrossrefFetch(f.db,url,{},mock)]);assert.equal(max,1);assert.ok(starts[1]-starts[0]>=1000);const row=await f.db.prepare('SELECT * FROM crossref_gate').first();assert.equal(row.token,null);assert.equal(row.lease_until,0)}finally{await f.close()}});
test('Retry-After is stored globally and a blocked request does not reach network',async()=>{const f=await fixture();try{await sharedCrossrefFetch(f.db,url,{},async()=>new Response('busy',{status:429,headers:{'retry-after':'60','x-rate-limit-limit':'1','x-rate-limit-interval':'2s'}}));const row=await f.db.prepare('SELECT * FROM crossref_gate').first();assert.equal(row.spacing,2000);assert.ok(row.next_at>Date.now()+58000);let calls=0;await assert.rejects(sharedCrossrefFetch(f.db,url,{signal:AbortSignal.timeout(50)},async()=>{calls++;return Response.json({})}),e=>e.code==='queue_timeout'&&e.name==='TimeoutError');assert.equal(calls,0)}finally{await f.close()}});
test('transport failures release lease with cooldown; database failures fail closed',async()=>{const f=await fixture();try{await assert.rejects(sharedCrossrefFetch(f.db,url,{},async()=>{throw Error('offline')}));const row=await f.db.prepare('SELECT * FROM crossref_gate').first();assert.equal(row.token,null);assert.ok(row.next_at>Date.now());let calls=0;await assert.rejects(sharedCrossrefFetch({prepare(){throw Error('db unavailable')}},url,{},async()=>{calls++}));assert.equal(calls,0);await assert.rejects(sharedCrossrefFetch(f.db,'https://evil.test/works'))}finally{await f.close()}});
test('unexpired crash lease blocks; expired crash lease recovers',async()=>{const f=await fixture();try{await sharedCrossrefFetch(f.db,url,{},async()=>Response.json({}));await f.db.prepare('UPDATE crossref_gate SET token=?,lease_until=?,next_at=0').bind('dead-worker',Date.now()+30000).run();let calls=0;await assert.rejects(sharedCrossrefFetch(f.db,url,{signal:AbortSignal.timeout(50)},async()=>{calls++}));assert.equal(calls,0);await f.db.prepare('UPDATE crossref_gate SET lease_until=0').run();await sharedCrossrefFetch(f.db,url,{},async()=>{calls++;return Response.json({})});assert.equal(calls,1)}finally{await f.close()}});
test('missing deployed migration fails closed without runtime DDL or outbound request',async()=>{const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']});try{const db=await mf.getD1Database('DB');let calls=0;await assert.rejects(sharedCrossrefFetch(db,url,{},async()=>{calls++;return Response.json({})}),e=>e.code==='storage_error');assert.equal(calls,0);assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='crossref_gate'").first(),null)}finally{await mf.dispose()}});
test('production transport uses supported manual redirect mode and refuses 3xx without following',async()=>{const f=await fixture();try{let calls=0;await assert.rejects(sharedCrossrefFetch(f.db,url,{},async(target,options)=>{calls++;assert.equal(options.redirect,'manual');return new Response(null,{status:302,headers:{location:'https://evil.test'}})}),/redirect refused/);assert.equal(calls,1);const row=await f.db.prepare('SELECT * FROM crossref_gate').first();assert.equal(row.token,null)}finally{await f.close()}});

async function assertReleased(db){
 const row=await db.prepare('SELECT * FROM crossref_gate').first();
 assert.equal(row.token,null);assert.equal(row.lease_until,0);assert.ok(row.next_at>Date.now());
}
test('stream cap accepts exactly 2 MiB and rejects excess actual bytes despite a small header',async()=>{
 const f=await fixture();try{
  const limit=2*1024*1024;
  const accepted=await sharedCrossrefFetch(f.db,url,{},async()=>new Response(new Uint8Array(limit)));
  assert.equal((await accepted.arrayBuffer()).byteLength,limit);await assertReleased(f.db);
  await f.db.prepare('UPDATE crossref_gate SET next_at=0').run();
  let cancelled=0;
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(limit));c.enqueue(new Uint8Array(1))},cancel(){cancelled++}});
  await assert.rejects(sharedCrossrefFetch(f.db,url,{},async()=>new Response(stream,{headers:{'content-length':'1'}})),e=>e.code==='response_too_large'&&/exceeds 2 MiB/.test(e.message));
  assert.equal(cancelled,1);assert.equal(stream.locked,false);await assertReleased(f.db);
 }finally{await f.close()}
});
test('oversize declared length cancels unread stream and retains Retry-After and rate hints',async()=>{
 const f=await fixture();try{
  let cancelled=0;
  const stream=new ReadableStream({cancel(){cancelled++}});
  await assert.rejects(sharedCrossrefFetch(f.db,url,{},async()=>new Response(stream,{status:503,headers:{'content-length':String(2*1024*1024+1),'retry-after':'60','x-rate-limit-limit':'1','x-rate-limit-interval':'2s'}})),e=>e.code==='response_too_large'&&/exceeds 2 MiB/.test(e.message));
  assert.equal(cancelled,1);assert.equal(stream.locked,false);await assertReleased(f.db);
  const row=await f.db.prepare('SELECT * FROM crossref_gate').first();assert.equal(row.spacing,2000);assert.ok(row.next_at>Date.now()+58000);
 }finally{await f.close()}
});
test('absent response body preserves status without fabricating empty JSON',async()=>{
 const f=await fixture();try{
  const response=await sharedCrossrefFetch(f.db,url,{},async()=>new Response(null,{status:204}));
  assert.equal(response.status,204);assert.equal(response.body,null);await assert.rejects(response.json());await assertReleased(f.db);
 }finally{await f.close()}
});
test('stream read failures reject explicitly and release the lock and gate',async()=>{
 const f=await fixture();try{
  const stream=new ReadableStream({pull(c){c.error(new Error('upstream body failed'))}});
  await assert.rejects(sharedCrossrefFetch(f.db,url,{},async()=>new Response(stream)),/upstream body failed/);
  assert.equal(stream.locked,false);await assertReleased(f.db);
 }finally{await f.close()}
});
test('abort interrupts stalled body even when fetch ignores signal and cancellation never settles',async()=>{
 const f=await fixture();try{
  const controller=new AbortController();let cancelled=0;
  const stream=new ReadableStream({cancel(){cancelled++;return new Promise(()=>{})}});
  let timer;
  try{
   await assert.rejects(sharedCrossrefFetch(f.db,url,{signal:controller.signal},async()=>{
    timer=setTimeout(()=>controller.abort(new Error('body deadline')),30);
    return new Response(stream);
   }),e=>e.code==='request_timeout'&&/body deadline/.test(e.message));
  }finally{clearTimeout(timer)}
  assert.equal(cancelled,1);assert.equal(stream.locked,false);await assertReleased(f.db);
 }finally{await f.close()}
});
test('overflow cancellation failure cannot replace explicit limit failure or strand gate',async()=>{
 const f=await fixture();try{
  let cancelled=0;
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(2*1024*1024+1))},cancel(){cancelled++;throw Error('cancel failed')}});
  await assert.rejects(sharedCrossrefFetch(f.db,url,{},async()=>new Response(stream)),e=>e.code==='response_too_large'&&/exceeds 2 MiB/.test(e.message));
  assert.equal(cancelled,1);assert.equal(stream.locked,false);await assertReleased(f.db);
 }finally{await f.close()}
});
