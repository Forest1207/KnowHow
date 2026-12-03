import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-draft-status-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/DraftStatus.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {renderDraftStatus,disposeDraftStatus}=await import(pathToFileURL(temp+'/DraftStatus.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
try {
await test('draft status preserves focused action while updating errors and busy state',async()=>{
 const host=document.createElement('div');document.body.append(host);const actions=[],props={error:'offline',busy:false,onRetry:()=>actions.push('retry'),onReconcile:()=>actions.push('reconcile')};renderDraftStatus(host,props);await tick();const button=host.querySelector('button');button.focus();renderDraftStatus(host,{...props,error:'<img src=x>'});await tick();assert.equal(host.querySelector('button'),button);assert.equal(document.activeElement,button);assert.equal(host.querySelector('img'),null);assert.equal(host.querySelector('[role=status]').textContent,'<img src=x>');button.click();host.querySelectorAll('button')[1].click();assert.deepEqual(actions,['retry','reconcile']);
 renderDraftStatus(host,{...props,busy:true});await tick();button.click();assert.equal(button.disabled,true);assert.equal(actions.length,2);disposeDraftStatus(host);host.remove();
});
await test('clean status hides recovery controls and unmount removes them',async()=>{
 const host=document.createElement('div');document.body.append(host);renderDraftStatus(host,{error:'',busy:false});await tick();assert.equal(host.hidden,true);assert.ok([...host.querySelectorAll('button')].every(button=>button.hidden));disposeDraftStatus(host);assert.equal(host.childNodes.length,0);host.remove();
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
