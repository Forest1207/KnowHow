import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import * as dom from '../../ui/core/dom.js';
const temp=await mkdtemp(new URL('../../.frontend-project-sources-',import.meta.url).pathname);
await build({entryPoints:['ui/features/projects/SourceCard.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createProjectSourceCards}=await import(pathToFileURL(temp+'/SourceCard.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
function fixture(){
 document.body.replaceChildren();const parent=dom.el('div');document.body.append(parent);
 const previews=[],sources=[],messages=[];
 const runtime={...dom,session:{user:{id:'user'},epoch:1},workspace:{data:{items:[{id:'paper',attachments:[{id:'pdf',name:'Original PDF'}]}]}},projectLevelLabels:{legacy:'来源快照',user_excerpt:'原文摘录'},projectModel:{sourceStatus:()=> '来源可用'},previewAttachment:(...args)=>previews.push(args),openResearchPdf:(...args)=>previews.push(args),notify:(...args)=>messages.push(args)};
 const controller=createProjectSourceCards(runtime,source=>sources.push(source));
 const show=source=>controller.projectSourceView(parent,{title:'Paper',level:'user_excerpt',...source});
 return {parent,runtime,previews,sources,messages,show};
}
try{
 await test('source text is escaped and unsafe links are omitted',async()=>{
  const f=fixture(),dispose=f.show({kind:'item',sourceId:'paper',title:'<img src=x>',quote:'<script>quote</script>',locator:'Page 4',url:'javascript:alert(1)'});await tick();
  assert.equal(f.parent.querySelector('img,script,a'),null);assert.equal(f.parent.querySelector('blockquote').textContent,'<script>quote</script>');f.parent.querySelector('button').click();assert.equal(f.sources[0].sourceId,'paper');dispose();
 });
 await test('attachment navigation preserves the exact page and quote and resolves latest data',async()=>{
  const f=fixture(),dispose=f.show({kind:'attachment',sourceId:'paper',attachmentId:'pdf',page:4,quote:'Exact excerpt'});await tick();
  f.runtime.workspace.data.items[0].attachments[0].name='Updated PDF';f.parent.querySelector('button').click();assert.equal(f.previews[0][0].name,'Updated PDF');assert.deepEqual(f.previews[0][1],{page:4,quote:'Exact excerpt'});
  f.runtime.workspace.data.items[0].attachments[0].deletedAt='now';f.parent.querySelector('button').click();assert.equal(f.previews.length,1);assert.match(f.messages[0][0],/已移除/);dispose();
 });
 await test('citation navigation keeps its snapshot and rejects invalid pages',async()=>{
  const f=fixture(),dispose=f.show({kind:'citation',attachmentId:'pdf',page:3,quote:'Citation excerpt'});await tick();f.parent.querySelector('button').click();assert.equal(f.previews[0][0].attachmentId,'pdf');assert.deepEqual(f.previews[0][1],{page:3,excerpt:'Citation excerpt'});dispose();
  for(const page of [0,-1,1.5,'3',undefined,100001]){const cleanup=f.show({kind:'attachment',attachmentId:'pdf',page});await tick();assert.equal(f.parent.querySelector('button'),null);cleanup()}
 });
 await test('old sessions and detached cards cannot navigate and detached roots are cleaned',async()=>{
  const f=fixture(),dispose=f.show({kind:'item',sourceId:'paper',url:'https://example.org'});await tick();const button=f.parent.querySelector('button'),link=f.parent.querySelector('a');f.runtime.session.epoch++;
  button.click();assert.equal(f.sources.length,0);const event=new window.MouseEvent('click',{bubbles:true,cancelable:true});link.dispatchEvent(event);assert.equal(event.defaultPrevented,true);
  const root=f.parent.firstChild;root.remove();button.click();await tick();assert.equal(root.childNodes.length,0);assert.equal(f.sources.length,0);dispose();
 });
 await test('off-DOM record assembly is retained until connected then disposed on removal',async()=>{
  const f=fixture();f.parent.remove();const dispose=f.show({kind:'note',sourceId:'note'});await tick();document.body.append(f.parent);await tick();assert.ok(f.parent.querySelector('button'));f.parent.querySelector('button').click();assert.equal(f.sources.length,1);f.parent.remove();await tick();assert.equal(f.parent.firstChild.childNodes.length,0);dispose();
 });
}finally{document.body.replaceChildren();await tick();await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
