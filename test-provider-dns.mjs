import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPublic} from './lib/providers.mjs';
const base = 'https://api.deepseek.com';
const answer = (type) => ({Status:0, Answer:type === 'A' ? [{name:'api.deepseek.com',type:5,data:'example.cloudfront.net.'},{name:'example.cloudfront.net',type:1,data:'3.173.21.63'}] : [{name:'api.deepseek.com',type:5,data:'example.cloudfront.net.'}]});
const query = (url) => new URL(url);

test('DeepSeek CNAME plus public IPv4 and successful empty AAAA passes', async () => {
  const calls=[];
  await checkPublic(base, async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers.authorization,undefined);
    assert.equal(query(url).searchParams.get('name'),'api.deepseek.com');
    return Response.json(answer(query(url).searchParams.get('type')));
  });
  assert.equal(calls.length,2);
});

test('both address families start concurrently', async () => {
  const pending=[];
  const result=checkPublic(base, url => new Promise(resolve => pending.push({url,resolve})));
  assert.equal(pending.length,2);
  for(const {url,resolve} of pending) resolve(Response.json(answer(query(url).searchParams.get('type'))));
  await result;
});

for(const failure of ['timeout','http','servfail','json','truncated']) {
  test(`DNS ${failure} recovers using fixed fallback, without calling a model`, async () => {
    const calls=[];
    await checkPublic(base, async (url, options) => {
      const u=query(url); calls.push(u);
      assert.equal(options.method,undefined);
      assert.ok(['cloudflare-dns.com','dns.google'].includes(u.hostname));
      if(u.hostname==='cloudflare-dns.com') {
        if(failure==='timeout') throw new DOMException('Timed out','TimeoutError');
        if(failure==='http') return new Response('',{status:503});
        if(failure==='servfail') return Response.json({Status:2});
        if(failure==='json') return new Response('<html>error</html>');
        return Response.json({Status:0,TC:true});
      }
      return Response.json(answer(u.searchParams.get('type')));
    });
    assert.equal(calls.length,4);
  });
}

test('a public A response never excuses an unavailable AAAA lookup', async () => {
  await assert.rejects(checkPublic(base, async url => {
    if(query(url).searchParams.get('type')==='AAAA') throw Error('Unavailable');
    return Response.json(answer('A'));
  }),error => error.status===503 && /尚未向 AI 服务发送请求/.test(error.message));
});

test('private AAAA in fallback blocks public A and never sends a model request', async () => {
  await assert.rejects(checkPublic(base, async url => {
    const u=query(url);
    if(u.searchParams.get('type')==='A') return Response.json(answer('A'));
    if(u.hostname==='cloudflare-dns.com') throw Error('Unavailable');
    return Response.json({Status:0,Answer:[{name:'api.deepseek.com',type:28,data:'fd00::1'}]});
  }), /非公网/);
});

for(const data of [{Status:0,Answer:[{name:'api.deepseek.com',type:1,data:'10.0.0.1'}]},{Status:3}]) {
  test(`unsafe/negative answer ${data.Status} cannot be overridden by fallback`,async()=>{
    const calls=[];
    await assert.rejects(checkPublic(base,async url=>{calls.push(url);return Response.json(data)}),error=>error.status===400);
    assert.equal(calls.length,2);
    assert.ok(calls.every(url=>query(url).hostname==='cloudflare-dns.com'));
  });
}

test('both families without addresses fail closed',async()=>{
  await assert.rejects(checkPublic(base,async()=>Response.json({Status:0})),/没有可用/);
});

test('all resolvers failing produces a retryable DNS-specific error',async()=>{
  let calls=0;
  await assert.rejects(checkPublic(base,async()=>{calls++;throw Error('offline')}),error=>error.status===503);
  assert.equal(calls,4);
});

for (const records of [
  [{name:'unrelated.com',type:1,data:'1.1.1.1'}],
  [{name:'api.deepseek.com',type:5,data:'api.deepseek.com.'}],
  [{name:'api.deepseek.com',type:5,data:'bad target'}],
  [{name:'api.deepseek.com',type:1,data:'2606:4700::1111'}],
]) test('malformed names, CNAMEs and record types fail closed',async()=>{
  await assert.rejects(checkPublic(base,async()=>Response.json({Status:0,Answer:records})),error=>error.status===503);
});

test('malformed preceding record cannot mask a later private address',async()=>{
  const calls=[];
  await assert.rejects(checkPublic(base,async url=>{
    calls.push(url);
    return Response.json({Status:0,Answer:[null,{name:'api.deepseek.com',type:1,data:'10.0.0.1'}]});
  }),/非公网/);
  assert.equal(calls.length,2);
});
