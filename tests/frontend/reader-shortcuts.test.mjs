import {test} from 'node:test';import assert from 'node:assert/strict';import {Window} from 'happy-dom';
import {installReaderShortcuts} from '../../ui/features/reader/shortcuts.mjs';
test('reader shortcuts allow its own modal, preserve editing and clamp page bounds',()=>{
 const w=new Window(),d=w.document,shell=d.createElement('dialog'),stage=d.createElement('div'),input=d.createElement('textarea');d.body.append(shell);shell.append(stage,input);shell.open=true;let page=1,zoom=1,search=0,escaped=0;
 const dispose=installReaderShortcuts(shell,{session:()=>({failed:()=>false,pageInfo:()=>({page,pages:3}),goPage:n=>page=n,zoomBy:n=>zoom+=n,focusSearch:()=>search++}),escape:()=>escaped++});
 const key=(target,key,extra={})=>target.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
 key(stage,'PageDown');assert.equal(page,2);key(stage,'End');assert.equal(page,3);key(stage,'ArrowRight');assert.equal(page,3);key(stage,'Home');assert.equal(page,1);
 key(input,'ArrowRight');assert.equal(page,1);key(stage,'ArrowRight',{isComposing:true});assert.equal(page,1);
 key(input,'f',{ctrlKey:true});assert.equal(search,1);key(stage,'+',{ctrlKey:true});assert.equal(zoom,1.25);
 const nested=d.createElement('dialog');shell.append(nested);nested.open=true;key(nested,'PageDown');assert.equal(page,1);
 key(stage,'Escape');assert.equal(escaped,1);dispose();key(stage,'PageDown');assert.equal(page,1);w.happyDOM.abort();
});
