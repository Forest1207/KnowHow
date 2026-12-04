import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachmentResponse} from '../../lib/attachment-response.mjs';
import {downloadOpenAccessPdf} from '../../lib/open-access.mjs';
test('attachment revalidation omits bytes and keeps cached data private',async()=>{
 const request=new Request('https://knowhow.test/api/attachments/a',{headers:{'If-None-Match':'"abc"'}});
 let condition;
 const response=await attachmentResponse(request,{get:async(key,options)=>{condition=options.onlyIf;return {httpEtag:'"abc"',size:100}}},{object_key:'a',name:'paper.pdf'});
 assert.equal(condition.get('If-None-Match'),'"abc"');assert.equal(response.status,304);assert.equal(await response.text(),'');
 assert.equal(response.headers.get('cache-control'),'private, no-cache');assert.match(response.headers.get('vary'),/Cookie/);assert.match(response.headers.get('vary'),/X-PKM-User/);
});
test('changed attachment transfers the current body and validator',async()=>{
 const response=await attachmentResponse(new Request('https://knowhow.test/a'),{get:async()=>({httpEtag:'"new"',size:5,body:'%PDF-'})},{object_key:'a',name:'paper.pdf'});
 assert.equal(response.status,200);assert.equal(response.headers.get('etag'),'"new"');assert.equal(response.headers.get('content-length'),'5');assert.equal(await response.text(),'%PDF-');
});
test('fast original source completes without waiting for a stalled alternative and cancels it',async()=>{
 let slowStarted=false,slowCancelled=false;
 const result=await downloadOpenAccessPdf({title:'Paper',pdfUrl:'https://slow.example/paper.pdf',url:'https://fast.example/paper.pdf'},{timeoutMs:2000,fetchImpl:async(url,{signal})=>{
  if(String(url).includes('slow.example')){slowStarted=true;return new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>{slowCancelled=true;reject(signal.reason)},{once:true})})}
  assert.equal(slowStarted,true);return new Response('%PDF-fast',{headers:{'Content-Type':'application/pdf'}});
 }});
 assert.equal(new TextDecoder().decode(result.bytes),'%PDF-fast');assert.equal(slowCancelled,true);
});
