import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createPublicFetch, isPublicAddress } from '../src/network.mjs';

function fixture({answers = [{address:'93.184.216.34',family:4}], status = 200, headers = [], chunks = ['hello'], stall = false, ...limits} = {}) {
  const calls = []; let req, response, dnsCalls = 0;
  const fetch = createPublicFetch({
    ...limits,
    lookup: async (_host, options) => { dnsCalls++; assert.equal(options.all,true); return answers; },
    request(options, callback) {
      calls.push(options);
      req = new EventEmitter();
      req.destroy = () => { req.destroyed = true; };
      req.end = body => {
        req.sent = body;
        queueMicrotask(() => {
          response = new PassThrough();
          Object.assign(response, {statusCode:status,statusMessage:'OK',rawHeaders:headers});
          callback(response);
          if (!stall) { for (const chunk of chunks) response.write(Buffer.from(chunk)); response.end(); }
        });
      };
      return req;
    }
  });
  return {fetch,calls,get req(){return req;},get response(){return response;},get dnsCalls(){return dnsCalls;}};
}

test('public address classifier fails closed for private and special IPv4/IPv6', () => {
  for (const address of ['0.0.0.0','10.2.3.4','127.0.0.1','100.64.0.1','100.127.255.255','169.254.169.254','172.16.0.1','172.31.1.1','192.168.1.1','192.0.0.9','192.0.2.1','192.88.99.1','198.18.0.1','198.19.255.255','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255','127.1','0177.0.0.1','2130706433','::','::1','fe80::1','fe80::1%eth0','fc00::1','fd00::1','ff02::1','::ffff:127.0.0.1','::ffff:7f00:1','::ffff:808:808','64:ff9b::808:808','2001::1','2001:20::1','2001:db8::1','2002:808:808::1','3fff::1','garbage']) assert.equal(isPublicAddress(address),false,address);
  for (const address of ['1.1.1.1','8.8.8.8','93.184.216.34','172.32.0.1','100.128.0.1','2606:4700:4700::1111','2001:4860:4860::8888','2a00:1450:4001:830::200e']) assert.equal(isPublicAddress(address),true,address);
});

test('URL restrictions run before DNS or network', async () => {
  const f = fixture();
  for (const url of ['http://example.com','https://example.com:8443','https://user:secret@example.com','https://@example.com','https://127.0.0.1','https://2130706433','https://0x08080808','https://010.010.010.010','https://[::ffff:8.8.8.8]','https://localhost','https://metadata.internal','https://printer.local','https://example.com.','https://example.com\\@evil.com',' https://example.com']) await assert.rejects(f.fetch(url));
  assert.equal(f.calls.length,0); assert.equal(f.dnsCalls,0);
});

test('rejects mixed public/private DNS, malformed and empty DNS answers', async () => {
  for (const answers of [[],[{address:'93.184.216.34',family:4},{address:'127.0.0.1',family:4}],[{address:'::1',family:6}],[{address:'1.1.1.1',family:6}]]) {
    const f = fixture({answers}); await assert.rejects(f.fetch('https://api.example.org/v1')); assert.equal(f.calls.length,0);
  }
});

test('pins the validated DNS address and retains TLS hostname, no proxy or connection reuse', async () => {
  const f = fixture(); const response = await f.fetch('https://api.example.org:443/v1?q=ok', {headers:{Host:'localhost','Proxy-Authorization':'secret'}});
  assert.equal(await response.text(),'hello'); assert.equal(response.url,'https://api.example.org/v1?q=ok');
  const o = f.calls[0]; assert.equal(o.hostname,'api.example.org'); assert.equal(o.servername,'api.example.org'); assert.equal(o.rejectUnauthorized,true); assert.equal(o.agent,false); assert.equal(o.headers.host,undefined); assert.equal(o.headers['proxy-authorization'],undefined);
  o.lookup('attacker.invalid', {}, (e,address,family) => { assert.equal(e,null); assert.equal(address,'93.184.216.34'); assert.equal(family,4); });
  o.lookup('attacker.invalid', {all:true}, (e,answers) => { assert.equal(e,null); assert.deepEqual(answers,[{address:'93.184.216.34',family:4}]); });
  assert.equal(f.dnsCalls,1);
});

test('public IP URL skips DNS and sets no incorrect TLS SNI', async () => {
  const f = fixture(); assert.equal(await (await f.fetch('https://[2606:4700:4700::1111]/')).text(),'hello');
  assert.equal(f.dnsCalls,0); assert.equal(f.calls[0].servername,'');
});

test('redirects are returned without following even when caller asks follow', async () => {
  const f = fixture({status:302,headers:['Location','http://169.254.169.254/latest']});
  const r = await f.fetch('https://api.example.org', {redirect:'follow'}); assert.equal(r.status,302); assert.equal(r.headers.get('location'),'http://169.254.169.254/latest'); await r.body.cancel(); assert.equal(f.calls.length,1);
});

test('Request method, body, headers and abort signal are preserved', async () => {
  const f = fixture(); const input = new Request('https://api.example.org', {method:'POST',headers:{Authorization:'Bearer example','Content-Type':'application/json'},body:'{"a":1}'});
  const r = await f.fetch(input); await r.text(); assert.equal(f.calls[0].method,'POST'); assert.equal(f.req.sent.toString(),'{"a":1}'); assert.equal(f.calls[0].headers.authorization,'Bearer example'); assert.equal(f.calls[0].headers['content-length'],'7');
});

test('abort before starting makes no network request', async () => {
  const f = fixture(); const c = new AbortController(); c.abort(); await assert.rejects(f.fetch('https://api.example.org',{signal:c.signal}),{name:'AbortError'}); assert.equal(f.calls.length,0);
});

test('abort after headers errors the body and destroys connection', async () => {
  const f = fixture({stall:true}); const c = new AbortController(); const r = await f.fetch(new Request('https://api.example.org',{signal:c.signal})); c.abort(); await assert.rejects(r.text(),{name:'AbortError'}); assert.equal(f.req.destroyed,true);
});

test('consumer cancellation destroys the connection', async () => {
  const f = fixture({stall:true}); const r = await f.fetch('https://api.example.org'); await r.body.cancel(); assert.equal(f.req.destroyed,true); assert.equal(f.response.destroyed,true);
});

test('content-length and streamed response budget are bounded', async () => {
  const f = fixture({maxResponseBytes:3,headers:['Content-Length','4']}); await assert.rejects(f.fetch('https://api.example.org'),/exceeds limit/); assert.equal(f.req.destroyed,true);
  const g = fixture({maxResponseBytes:3,chunks:['ab','cd']}); const r = await g.fetch('https://api.example.org'); await assert.rejects(r.text(),/exceeds limit/); assert.equal(g.req.destroyed,true);
});

test('request body budget is bounded before transmission', async () => {
  const f = fixture({maxRequestBytes:3}); await assert.rejects(f.fetch('https://api.example.org',{method:'POST',body:'1234'}),/exceeds limit/); assert.equal(f.calls.length,0);
});

test('deadline covers DNS lookup and the response body', async () => {
  const fetch = createPublicFetch({lookup:() => new Promise(() => {}),timeoutMs:10}); await assert.rejects(fetch('https://api.example.org'),/timed out/);
  const f = fixture({stall:true,timeoutMs:10}); const r = await f.fetch('https://api.example.org'); await assert.rejects(r.text(),/timed out/); assert.equal(f.req.destroyed,true);
});

test('unexpected compressed responses fail closed instead of bypassing budgets', async () => {
  const f = fixture({headers:['Content-Encoding','gzip']}); await assert.rejects(f.fetch('https://api.example.org'),/compressed response/);
});

test('HEAD and bodyless HTTP statuses return valid null bodies', async () => {
  for (const status of [204,205,304]) {
    const f = fixture({status,chunks:[]}); const r = await f.fetch('https://api.example.org'); assert.equal(r.body,null); assert.equal(await r.text(),'');
  }
  const f = fixture({headers:['Content-Length','999999999'],chunks:[]}); const r = await f.fetch('https://api.example.org',{method:'HEAD'}); assert.equal(r.body,null);
});

test('abort during DNS prevents any later connection', async () => {
  let finishDns; let connections = 0;
  const fetch = createPublicFetch({lookup:() => new Promise(resolve => { finishDns = resolve; }),request:() => { connections++; }});
  const c = new AbortController(); const pending = fetch('https://api.example.org',{signal:c.signal}); c.abort(); await assert.rejects(pending,{name:'AbortError'});
  finishDns([{address:'1.1.1.1',family:4}]); await new Promise(resolve => setImmediate(resolve)); assert.equal(connections,0);
});
