import test from 'node:test';
import assert from 'node:assert/strict';
import {frameable,probeFrame} from './lib/web-frame.mjs';

const origin='https://atlas.example';
const page=(status,headers={})=>new Response(status>=300&&status<400?null:'<html>',{status,headers});
const passes=async()=>{};

test('frame headers: X-Frame-Options and frame-ancestors that exclude this origin forbid embedding',()=>{
 assert.equal(frameable(new Headers(),origin),true);
 assert.equal(frameable(new Headers({'x-frame-options':'SAMEORIGIN'}),origin),false);
 assert.equal(frameable(new Headers({'x-frame-options':'DENY'}),origin),false);
 assert.equal(frameable(new Headers({'content-security-policy':"default-src 'self'; frame-ancestors 'self'"}),origin),false);
 assert.equal(frameable(new Headers({'content-security-policy':"frame-ancestors 'none'"}),origin),false);
 assert.equal(frameable(new Headers({'content-security-policy':'frame-ancestors *'}),origin),true);
 assert.equal(frameable(new Headers({'content-security-policy':'frame-ancestors https:'}),origin),true);
 assert.equal(frameable(new Headers({'content-security-policy':'frame-ancestors https://atlas.example/'}),origin),true);
 assert.equal(frameable(new Headers({'content-security-policy':"script-src 'self'"}),origin),true);
 assert.equal(frameable(new Headers({'content-security-policy':'frame-ancestors *, frame-ancestors https://other.example'}),origin),false);
});

test('probe reads headers only, sends no cookies and cancels the body',async()=>{
 const calls=[];let cancelled=false;
 const fetcher=async(url,options)=>{calls.push({url,options});const r=page(200);r.body.cancel=async()=>{cancelled=true};return r};
 assert.deepEqual(await probeFrame('https://example.org/a',origin,{fetcher,check:passes}),{embed:true});
 assert.equal(calls.length,1);assert.equal(calls[0].options.redirect,'manual');assert.equal(calls[0].options.headers.Cookie,undefined);assert.equal(cancelled,true);
});

test('probe re-checks every redirect hop and gives up on unsafe or endless redirects',async()=>{
 const checked=[];const check=async base=>{checked.push(base)};
 const hops={'https://a.example/':page(302,{location:'https://b.example/x'}),'https://b.example/x':page(200,{'x-frame-options':'DENY'})};
 assert.deepEqual(await probeFrame('https://a.example/',origin,{fetcher:async url=>hops[url],check}),{embed:false});
 assert.deepEqual(checked,['https://a.example','https://b.example']);
 assert.deepEqual(await probeFrame('https://a.example/',origin,{fetcher:async()=>page(302,{location:'http://plain.example/'}),check:passes}),{embed:false});
 let n=0;assert.deepEqual(await probeFrame('https://a.example/',origin,{fetcher:async()=>{n++;return page(301,{location:'/again'})},check:passes}),{embed:false});assert.equal(n,5);
});

test('probe rejects private targets and falls back to a window on other failures',async()=>{
 for(const url of ['http://example.org/','https://user:pw@example.org/','https://localhost/','https://10.0.0.1/','https://x.internal/',''])await assert.rejects(probeFrame(url,origin,{fetcher:async()=>page(200),check:passes}),url);
 await assert.rejects(probeFrame('https://example.org/',origin,{fetcher:async()=>page(200),check:async()=>{throw Object.assign(Error('private'),{status:400})}}),/非公网/);
 let fetched=false;
 assert.deepEqual(await probeFrame('https://example.org/',origin,{fetcher:async()=>{fetched=true;return page(200)},check:async()=>{throw Object.assign(Error('dns down'),{status:503})}}),{embed:false});assert.equal(fetched,false);
 assert.deepEqual(await probeFrame('https://example.org/',origin,{fetcher:async()=>{throw TypeError('network')},check:passes}),{embed:false});
 assert.deepEqual(await probeFrame('https://example.org/',origin,{fetcher:async()=>page(404),check:passes}),{embed:false});
 assert.deepEqual(await probeFrame('https://example.org:8443/',origin,{fetcher:async()=>page(200),check:passes}),{embed:false});
});
