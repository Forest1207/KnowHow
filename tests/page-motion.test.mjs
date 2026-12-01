import test from 'node:test';
import assert from 'node:assert/strict';
import {createPageMotion,markVisibleCards} from '../public/page-motion.mjs';
import {inspect} from '../ui/attachment-preview.mjs';
function fixture(){
 const calls=[];
 const doc={visibilityState:'visible',documentElement:{dataset:{}},startViewTransition(callback){
  let complete;
  const t={callback,skipped:false,ready:Promise.resolve(),updateCallbackDone:Promise.resolve(),finished:new Promise(r=>complete=r),skipTransition(){this.skipped=true}};
  t.done=complete;calls.push(t);return t;
 }};
 return {doc,calls};
}
test('first commit animates once and cleanup restores state',async()=>{
 const {doc,calls}=fixture();const history=[],effects=[];
 const run=createPageMotion(doc,{reduced:()=>false,prepare:k=>effects.push(k),finish:()=>effects.push('end')});
 run(()=>history.push('view'),{animate:true,kind:'canvas'});
 assert.equal(doc.documentElement.dataset.knPageMotion,'canvas');
 assert.deepEqual(history,[]);
 calls[0].callback();calls[0].callback();calls[0].done();await Promise.resolve();
 assert.deepEqual(history,['view']);
 assert.deepEqual(effects,['canvas','canvas','end']);assert.equal(doc.documentElement.dataset.knPageMotion,undefined);
});
test('rapid navigation never replays an outdated callback',async()=>{
 const {doc,calls}=fixture(),history=[];
 const run=createPageMotion(doc,{reduced:()=>false});
 run(()=>history.push('older'),{animate:true});run(()=>history.push('latest'),{animate:true});
 calls[0].callback();calls[0].done();await Promise.resolve();
 assert.equal(calls[0].skipped,true);assert.deepEqual(history,['latest']);assert.equal(doc.documentElement.dataset.knPageMotion,undefined);
});
test('reduced motion, disabled motion, or unavailable API updates synchronously',()=>{
 for(const config of ['reduce','disabled','missing','hidden']){
  const {doc,calls}=fixture();
  if(config==='missing')delete doc.startViewTransition;
  if(config==='hidden')doc.visibilityState='hidden';
  let updated=0;
  createPageMotion(doc,{reduced:()=>config==='reduce'})(()=>updated++,{animate:config!=='disabled'});
  assert.equal(updated,1);assert.equal(calls.length,0);
 }
});
test('only visible, nonduplicate cards receive stable unique names',()=>{
 const box=(id,x,y)=>({dataset:{topic:id},style:{viewTransitionName:''},getBoundingClientRect:()=>({left:x,top:y,right:x+100,bottom:y+100,width:100,height:100})});
 const cards=[box('card-甲',45,60),box('card-甲',80,80),box('card_甲',200,200),box('outside',1000,1000)];
 const root={querySelector:()=>box('viewport',0,0),querySelectorAll:()=>cards};
 root.querySelector=()=>({getBoundingClientRect:()=>({top:0,left:0,right:900,bottom:600})});
 assert.equal(markVisibleCards(root,900,600).length,2);
 assert.notEqual(cards[0].style.viewTransitionName,cards[2].style.viewTransitionName);
 assert.equal(cards[1].style.viewTransitionName,'');assert.equal(cards[3].style.viewTransitionName,'');
});
test('document detection accepts verified PDF MIME without relying on filename, not HTML',()=>{
 const encoder=new TextEncoder(),file=encoder.encode('%PDF-1.4\n');
 assert.deepEqual(inspect(file,'renamed','application/pdf'),{type:'pdf'});
 assert.throws(()=>inspect(encoder.encode('<html>'),'renamed.pdf','application/pdf'),/无法预览/);
 assert.deepEqual(inspect(encoder.encode('示例'),'sample.md','text/markdown'),{type:'text',text:'示例'});
 assert.throws(()=>inspect(encoder.encode('<html>'),'sample.html','text/html'),/无法预览/);
});
