import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSignOutController} from '../../ui/features/settings/sign-out.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function fixture(){
  const calls=[],messages=[],locks=[];
  const host={workspace:{busy:false,data:{},revision:1},session:{user:{id:'user'},epoch:1},hasUnsaved:()=>true,
    promptDialog:async()=> 'confirmed',notify:message=>messages.push(message),lock:value=>{locks.push(value);host.workspace.busy=value},
    api:async(...args)=>calls.push(['api',...args]),clearLocalState:()=>calls.push(['clear']),navigate:url=>calls.push(['navigate',url])};
  return {host,calls,messages,locks,controller:createSignOutController(host)};
}
await test('cancel preserves local drafts and never calls sign-out API',async()=>{
  const f=fixture();f.host.promptDialog=async()=>null;assert.equal(await f.controller.signOut('/exit'),false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.locks,[]);
});
await test('success clears local state only after API acknowledgement and preserves redirect',async()=>{
  const f=fixture();assert.equal(await f.controller.signOut('/exit'),true);assert.deepEqual(f.calls,[['api','/api/auth/sign-out',{method:'POST',body:'{}'},true],['clear'],['navigate','/exit']]);assert.deepEqual(f.locks,[true,false]);
});
await test('confirmation never holds the workspace lock and duplicate clicks submit once',async()=>{
  const f=fixture(),wait=deferred();f.host.promptDialog=()=>wait.promise;
  const pending=f.controller.signOut('/exit');assert.equal(f.host.workspace.busy,false);assert.equal(await f.controller.signOut('/exit'),false);wait.resolve('confirmed');await pending;assert.equal(f.calls.filter(([name])=>name==='api').length,1);
});
await test('busy, changed data and session epoch cancel the pending exit',async()=>{
  for(const change of [h=>h.workspace.busy=true,h=>h.workspace.revision++,h=>h.workspace.data={},h=>h.session.epoch++]){
    const f=fixture(),wait=deferred();f.host.promptDialog=()=>wait.promise;const pending=f.controller.signOut('/exit');change(f.host);wait.resolve('confirmed');assert.equal(await pending,false);assert.deepEqual(f.calls,[]);
  }
});
await test('old account success cannot clear new drafts, navigate or unlock a new operation',async()=>{
  const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;const pending=f.controller.signOut('/exit');await Promise.resolve();f.host.session.epoch++;wait.resolve({});assert.equal(await pending,false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.locks,[true]);
});
await test('failure preserves local state, releases the lock and permits retry',async()=>{
  const f=fixture();f.host.api=async()=>{throw Error('unavailable')};assert.equal(await f.controller.signOut('/exit'),false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.messages,['unavailable']);assert.equal(f.host.workspace.busy,false);
  f.host.api=async()=>({});assert.equal(await f.controller.signOut('/exit'),true);assert.deepEqual(f.calls,[['clear'],['navigate','/exit']]);
});
await test('clean workspace skips confirmation while an existing write prevents logout',async()=>{
  const f=fixture();f.host.hasUnsaved=()=>false;f.host.promptDialog=()=>assert.fail('unexpected dialog');f.host.workspace.busy=true;assert.equal(await f.controller.signOut('/exit'),false);f.host.workspace.busy=false;assert.equal(await f.controller.signOut('/exit'),true);
});
