import {Miniflare,Request} from 'miniflare';
import {attachmentResponse} from '../lib/attachment-response.mjs';
import assert from 'node:assert/strict';
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',r2Buckets:['BUCKET']});
try{
 const bucket=await mf.getR2Bucket('BUCKET');await bucket.put('paper','%PDF-fixture');const a={object_key:'paper',name:'paper.pdf'};
 const first=await attachmentResponse(new Request('https://example.org/a'),bucket,a);assert.equal(first.status,200);const tag=first.headers.get('etag');assert.equal(await first.text(),'%PDF-fixture');
 const cached=await attachmentResponse(new Request('https://example.org/a',{headers:{'If-None-Match':tag}}),bucket,a);assert.equal(cached.status,304);assert.equal(await cached.text(),'');
 await bucket.put('paper','%PDF-updated');const changed=await attachmentResponse(new Request('https://example.org/a',{headers:{'If-None-Match':tag}}),bucket,a);assert.equal(changed.status,200);assert.equal(await changed.text(),'%PDF-updated');
 console.log('R2 integration passed: unchanged repeat returns 304 with zero body bytes; replacement returns new bytes');
}finally{await mf.dispose()}
