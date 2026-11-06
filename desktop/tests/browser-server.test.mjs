// These exercise the real local HTTP authorization boundary with an injected
// browser controller, not an Electron/Windows GUI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {request as httpRequest} from 'node:http';
import {startLocalServer} from '../src/server.mjs';
const fetch = globalThis.fetch;

test('browser HTTP bridge requires launch capability, exact origin and bounded commands', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'knowhow-browser-server-'));
  const commands = [];
  const state = {url:'https://example.com/paper',title:'Paper',loading:false,canGoBack:false,canGoForward:false,error:'',visible:false,download:null};
  const browser = {snapshot: () => ({...state}), command(input) {
    if (!input || !['navigate','layout','cancel-download'].includes(input.action)) throw Error('invalid');
    commands.push(input); return {...state};
  }};
  const server = await startLocalServer({dataDir:dir,buildDir:resolve(import.meta.dirname,'../build'),browser,fetchImpl:async () => { throw Error('Unexpected external network'); }});
  const url = server.origin + '/api/desktop/browser';
  const headers = {'x-knowhow-desktop':server.token, origin:server.origin, 'content-type':'application/json'};
  async function post(body, extra = {}, method = 'POST') { return fetch(url,{method,headers:{...headers,...extra},body:typeof body === 'string' ? body : JSON.stringify(body)}); }
  try {
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url,{headers:{'x-knowhow-desktop':'wrong'}})).status,401);
    const wrongHost = await new Promise((resolve,reject) => { const request = httpRequest(url,{headers:{host:'evil.example','x-knowhow-desktop':server.token}},response => { response.resume(); resolve(response.statusCode); }); request.on('error',reject); request.end(); });
    assert.equal(wrongHost,401);
    assert.equal((await post({action:'navigate',url:'https://example.com'},{origin:'https://example.com'})).status,403);
    assert.equal((await post({action:'navigate',url:'https://example.com'},{origin:''})).status,403);
    assert.equal((await post({action:'navigate',url:'https://example.com'},{'sec-fetch-site':'cross-site'})).status,403);
    assert.equal((await post('{')).status,400);
    assert.equal((await post(null)).status,400);
    assert.equal((await post({action:'arbitrary-code',code:'not-executed'})).status,400);
    assert.equal((await post('x'.repeat(8193))).status,400);
    assert.equal((await post({action:'layout'}, {}, 'PUT')).status,400);
    assert.deepEqual(commands,[]);
    const status = await fetch(url,{headers}); assert.equal(status.status,200); assert.deepEqual(await status.json(),state);
    assert.equal(status.headers.get('cache-control'),'no-store'); assert.match(status.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const input = {action:'navigate',url:'https://example.com/paper'};
    const response = await post(input); assert.equal(response.status,200); assert.deepEqual(await response.json(),state); assert.deepEqual(commands,[input]);
    const layout = {action:'layout',displayedURL:state.url,visible:false,bounds:{x:0,y:90,width:800,height:500}};
    assert.equal((await post(layout)).status,200); assert.deepEqual(commands.at(-1),layout);
    assert.equal((await post({action:'cancel-download'})).status,200);
  } finally { await server.close(); await rm(dir,{recursive:true,force:true}); }
});

test('browser endpoint reports unavailable while controller is not ready', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'knowhow-browser-absent-'));
  const server = await startLocalServer({dataDir:dir,buildDir:resolve(import.meta.dirname,'../build'),browser:{snapshot: () => undefined},fetchImpl:async () => { throw Error('Unexpected external network'); }});
  try { const response = await fetch(server.origin + '/api/desktop/browser',{headers:{'x-knowhow-desktop':server.token}}); assert.equal(response.status,503); }
  finally { await server.close(); await rm(dir,{recursive:true,force:true}); }
});
