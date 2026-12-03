import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCanvasImportActions} from '../../ui/features/canvas/import-actions.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fixture(status='retry'){
 const calls=[],attempt={status,plan:{id:'plan'},base:{},sourceToken:'source',source:{token:'source'},parentId:'p',ids:['one'],checked:true},modal={status:'review',input:{focus:()=>calls.push('focus')}};
 const host={canvasImportAttempt:attempt,canvasParent:'p',promptDialog:async()=> 'confirmed',canvasImportAttemptCurrent:a=>host.canvasImportAttempt===a,
 canvasImportVisible:()=>true,canvasImportReady:()=>true,canvasImportSupported:()=>true,canvasImportPlanCurrent:()=>true,
 canvasImportPaintAttempt:()=>calls.push('paint-attempt'),canvasImportSubmit:()=>calls.push('submit'),canvasImportPreview:()=>calls.push('preview'),canvasImportPaint:()=>calls.push('paint'),
 canvasImportDismiss:()=>calls.push('dismiss'),canvasOpen:id=>calls.push(['open',id]),canvasRuntime:{locateImported:ids=>{calls.push(['locate',ids]);return true}},notify:message=>calls.push(message)};
 return {host,attempt,modal,calls,actions:createCanvasImportActions(host)};
}
await test('retry submits unchanged plan only after confirmation',async()=>{
 const f=fixture(),wait=deferred();f.host.promptDialog=()=>wait.promise;const pending=f.actions.canvasImportReconsider(f.modal,f.attempt);assert.deepEqual(f.calls,[]);wait.resolve('confirmed');await pending;assert.deepEqual(f.calls,['submit']);
});
await test('cancel or replacement of a plan prevents retry',async()=>{
 const canceled=fixture();canceled.host.promptDialog=async()=>null;await canceled.actions.canvasImportReconsider(canceled.modal,canceled.attempt);assert.deepEqual(canceled.calls,[]);
 for(const change of [f=>f.attempt.plan={},f=>f.attempt.base={},f=>f.attempt.status='saving',f=>f.host.canvasImportAttempt=null,f=>f.host.canvasImportPlanCurrent=()=>false]){
  const f=fixture(),wait=deferred();f.host.promptDialog=()=>wait.promise;const pending=f.actions.canvasImportReconsider(f.modal,f.attempt);change(f);wait.resolve('confirmed');await pending;assert.deepEqual(f.calls,[]);
 }
});
await test('review rejects changed attempt state, source, readiness and capability',async()=>{
 for(const change of [f=>f.attempt.status='checking',f=>f.attempt.sourceToken='new',f=>f.attempt.plan={},f=>f.host.canvasImportAttempt=null,f=>f.host.canvasImportReady=()=>false,f=>f.host.canvasImportSupported=()=>false]){
  const f=fixture('advanced'),wait=deferred();f.host.promptDialog=()=>wait.promise;const pending=f.actions.canvasImportReview(f.modal,f.attempt,true);change(f);wait.resolve('confirmed');await pending;assert.deepEqual(f.calls,[]);assert.equal(f.modal.status,'review');
 }
});
await test('confirmed repreview restores original source while ending review clears it',async()=>{
 const f=fixture('advanced');await f.actions.canvasImportReview(f.modal,f.attempt,true);assert.equal(f.host.canvasImportAttempt,null);assert.equal(f.modal.source,f.attempt.source);assert.deepEqual(f.calls,['preview']);
 const g=fixture('review');await g.actions.canvasImportReview(g.modal,g.attempt,false);assert.equal(g.modal.source,null);assert.equal(g.modal.status,'choose');assert.deepEqual(g.calls,['paint']);
});
await test('locate and reset require verified presence',()=>{
 const f=fixture();f.actions.canvasImportLocate(f.modal,f.attempt);f.actions.canvasImportReset(f.modal,f.attempt);assert.deepEqual(f.calls,[]);
 f.attempt.status='present';f.actions.canvasImportLocate(f.modal,f.attempt);assert.deepEqual(f.calls,['dismiss',['locate',['one']]]);f.actions.canvasImportReset(f.modal,f.attempt);assert.deepEqual(f.calls.slice(-2),['paint','focus']);
});
