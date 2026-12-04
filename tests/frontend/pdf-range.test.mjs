import {test} from 'node:test';import assert from 'node:assert/strict';
import {openRangeSource} from '../../ui/features/reader/range-source.mjs';
const read=async r=>new Uint8Array(await r.arrayBuffer());
const opts={url:'/api/attachments/a',userId:'owner',signal:new AbortController().signal,read,maxBytes:20971520};
const initial=()=>new Response('%PDF-',{status:206,headers:{'Content-Range':'bytes 0-4/100','ETag':'"v1"'}});
test('range transport pins owner/version and reports successful bytes',async()=>{
 const calls=[],source=await openRangeSource({...opts,fetcher:async(url,o)=>{calls.push(o);return calls.length===1?initial():new Response('abc',{status:206,headers:{'Content-Range':'bytes 10-12/100','ETag':'"v1"'}})}});
 let resolve;const received=new Promise(r=>resolve=r);class Transport{onDataRange(begin,bytes){resolve({begin,bytes})}}
 const transport=source.transport({PDFDataRangeTransport:Transport},e=>assert.fail(e));transport.requestDataRange(10,13);const data=await received;assert.equal(data.begin,10);assert.equal(data.bytes.length,3);assert.equal(calls[1].headers['If-Match'],'"v1"');assert.equal(calls[1].headers['X-PKM-User'],'owner');
});
test('range authentication failure expires the session rather than supplying bytes',async()=>{
 let n=0,expired=false,resolve;const failure=new Promise(r=>resolve=r);
 const source=await openRangeSource({...opts,onExpired:()=>expired=true,fetcher:async()=>++n===1?initial():new Response('',{status:401})});
 class Transport{onDataRange(){assert.fail('must not return unauthorized bytes')}}
 source.transport({PDFDataRangeTransport:Transport},resolve).requestDataRange(10,13);assert.match((await failure).message,/登录/);assert.equal(expired,true);
});
test('servers without range support retain the full-file fallback',async()=>{
 const source=await openRangeSource({...opts,fetcher:async()=>new Response('%PDF-full')});assert.equal(source.transport,undefined);assert.equal(new TextDecoder().decode(source.bytes),'%PDF-full');
});
test('oversized range metadata is rejected before reading the body',async()=>{
 await assert.rejects(openRangeSource({...opts,read:()=>assert.fail('must not read oversized file'),fetcher:async()=>new Response('%PDF-',{status:206,headers:{'Content-Range':'bytes 0-4/99999999','ETag':'"v1"'}})}),/20 MB/);
});
test('changed versions cannot feed mixed bytes into the reader',async()=>{
 let n=0,resolve;const failure=new Promise(r=>resolve=r);
 const source=await openRangeSource({...opts,fetcher:async()=>++n===1?initial():new Response('abc',{status:206,headers:{'Content-Range':'bytes 10-12/100','ETag':'"v2"'}})});
 class Transport{onDataRange(){assert.fail('mixed version bytes')}}
 source.transport({PDFDataRangeTransport:Transport},resolve).requestDataRange(10,13);assert.match((await failure).message,/版本/);
});
test('closing a reader aborts its in-flight byte request',async()=>{
 const controller=new AbortController();let n=0,resolve;const cancelled=new Promise(r=>resolve=r);
 const source=await openRangeSource({...opts,signal:controller.signal,fetcher:async(url,{signal})=>{if(++n===1)return initial();return new Promise((_,reject)=>signal.addEventListener('abort',()=>{resolve();reject(signal.reason)},{once:true}))}});
 class Transport{onDataRange(){assert.fail('closed reader')}}
 source.transport({PDFDataRangeTransport:Transport},()=>assert.fail('close is not an error')).requestDataRange(10,13);controller.abort();await cancelled;
});
