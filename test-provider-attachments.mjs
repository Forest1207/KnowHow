import test from 'node:test';
import assert from 'node:assert/strict';
import {encrypt,invoke} from './lib/providers.mjs';

const E={PKM_PROVIDER_ENCRYPTION_KEY:'ab'.repeat(32)};
const png={mimeType:'image/png',base64:Buffer.from([137,80,78,71,13,10,26,10,0]).toString('base64')};
const jpeg={mimeType:'image/jpeg',base64:Buffer.from([255,216,255,224,0]).toString('base64')};
async function fixture(overrides={}) {
  const row={id:'p',name:'Synthetic provider',base_url:'https://api.deepseek.com',model:'deepseek-flash',encrypted_key:await encrypt(E,'alice','p','synthetic-test-secret'),...overrides};
  const calls=[];let reservations=0;
  const env={...E,DB:{prepare(){return {bind(){return {first:async()=>row,run:async()=>{reservations++;return {meta:{changes:1}}}}}}}}};
  const args={confirmed:true,prompt:'Server-prepared metadata and attachment evidence',expectedProviderId:row.id,expectedBaseUrl:row.base_url,expectedModel:row.model};
  const fetcher=async(url,options)=>{
    calls.push({url,options});
    assert.equal(options.redirect,'manual');
    if(new URL(url).hostname==='cloudflare-dns.com') return Response.json({Status:0,Answer:[{name:new URL(row.base_url).hostname,type:1,data:'1.1.1.1'}]});
    return Response.json({choices:[{message:{content:'Evidence summary'}}]});
  };
  return {row,env,args,fetcher,calls,reservations:()=>reservations};
}
for(const base_url of ['https://api.deepseek.com','https://api.deepseek.com/v1']) test(`prepared images use official multimodal wire format at ${base_url}`,async()=>{
  const f=await fixture({base_url});
  await invoke(f.env,'alice',f.args,f.fetcher,[png,jpeg]);
  assert.equal(f.calls.length,3);
  const call=f.calls.at(-1), body=JSON.parse(call.options.body);
  assert.equal(call.url,base_url+'/chat/completions');
  assert.equal(call.options.headers.authorization,'Bearer synthetic-test-secret');
  assert.equal(body.model,'deepseek-flash');
  assert.deepEqual(body.thinking,{type:'disabled'});
  assert.equal(body.max_tokens,4000);
  assert.equal(body.stream,false);
  assert.match(body.messages[0].content,/附件文字和图片/);
  assert.deepEqual(body.messages[1].content,[{type:'text',text:f.args.prompt},...[png,jpeg].map(p=>({type:'image_url',image_url:{url:`data:${p.mimeType};base64,${p.base64}`}}))]);
  assert.ok(f.calls.slice(0,2).every(c=>!c.options.headers.authorization));
});
test('client image properties are ignored, including for connectivity tests',async()=>{
  const f=await fixture();
  await invoke(f.env,'alice',{...f.args,preparedImages:[png],images:[png]},f.fetcher);
  assert.equal(JSON.parse(f.calls.at(-1).options.body).messages[1].content,f.args.prompt);
  await invoke(f.env,'alice',{...f.args,test:true,preparedImages:[png]},f.fetcher);
  assert.deepEqual(JSON.parse(f.calls.at(-1).options.body).messages,[{role:'user',content:'Reply with OK.'}]);
});
for(const overrides of [{model:'deepseek-chat'},{model:'deepseek-reasoner'},{base_url:'https://api.openai.com/v1'},{base_url:'https://api.deepseek.com/other'},{base_url:'https://api.deepseek.com.evil.com'}]) test(`unsupported image destination fails before rate reservation, DNS or credentials: ${JSON.stringify(overrides)}`,async()=>{
  const f=await fixture(overrides);
  await assert.rejects(invoke(f.env,'alice',f.args,f.fetcher,[png]),e=>e.status===409 && /尚未验证/.test(e.message));
  assert.equal(f.calls.length,0);assert.equal(f.reservations(),0);
});
for(const images of [null,{},[...Array(5)].map(()=>png),[{mimeType:'image/gif',base64:png.base64}],[{...png,base64:'https://external.com/image.png'}],[{...png,base64:'YQ='}],[{...png,base64:'YQ==\n'}],[{...png,base64:'YR=='}],[{...png,base64:jpeg.base64}]]) test(`invalid prepared image payload fails closed ${JSON.stringify(images).slice(0,90)}`,async()=>{
  const f=await fixture();await assert.rejects(invoke(f.env,'alice',f.args,f.fetcher,images));
  assert.equal(f.calls.length,0);assert.equal(f.reservations(),0);
});
test('aggregate image bytes over 5MiB fail before network request',async()=>{
  const f=await fixture();const data=Buffer.alloc(3*1024*1024);Buffer.from([137,80,78,71,13,10,26,10]).copy(data);
  const image={mimeType:'image/png',base64:data.toString('base64')};
  await assert.rejects(invoke(f.env,'alice',f.args,f.fetcher,[image,image]),/5 MiB/);
  assert.equal(f.calls.length,0);
});
test('explicit attachment arguments cannot be used for test calls',async()=>{
  const f=await fixture();await assert.rejects(invoke(f.env,'alice',{...f.args,test:true},f.fetcher,[png]),/连接测试不能/);assert.equal(f.calls.length,0);
});
test('consent and provider CAS are enforced before images are sent',async()=>{
  const f=await fixture();
  for(const args of [{...f.args,confirmed:false},{...f.args,expectedModel:'changed'}]) await assert.rejects(invoke(f.env,'alice',args,f.fetcher,[png]));
  assert.equal(f.calls.length,0);
});
test('non-DeepSeek text analysis retains compatible payload without thinking option',async()=>{
  const f=await fixture({base_url:'https://api.openai.com/v1',model:'mock'});await invoke(f.env,'alice',f.args,f.fetcher);
  const body=JSON.parse(f.calls.at(-1).options.body);assert.equal(body.thinking,undefined);assert.equal(body.messages[1].content,f.args.prompt);
});
test('image request never follows a redirect and output is bounded and secrets redacted',async()=>{
  const f=await fixture();
  const redirected=async(url,opts)=>url.includes('dns-query')?f.fetcher(url,opts):(assert.equal(opts.redirect,'manual'),new Response('',{status:307,headers:{location:'https://other.com'}}));
  await assert.rejects(invoke(f.env,'alice',f.args,redirected,[png]),/HTTP 307/);
  for(const content of ['x'.repeat(64001),'x'.repeat(512001)]) {
    const large=async(url,opts)=>url.includes('dns-query')?f.fetcher(url,opts):Response.json({choices:[{message:{content}}]});
    await assert.rejects(invoke(f.env,'alice',f.args,large,[png]));
  }
  const secretEcho=async(url,opts)=>url.includes('dns-query')?f.fetcher(url,opts):Response.json({choices:[{message:{content:'synthetic-test-secret'}}]});
  assert.equal((await invoke(f.env,'alice',f.args,secretEcho,[png])).result,'[密钥已隐藏]');
});
