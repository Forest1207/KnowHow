import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import * as dom from '../../ui/core/dom.js';
const temp=await mkdtemp(new URL('../../.frontend-project-outputs-',import.meta.url).pathname);
await build({entryPoints:['ui/features/projects/outputs.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createProjectOutputs}=await import(pathToFileURL(temp+'/outputs.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
async function waitFor(predicate){for(let i=0;i<100;i++){if(predicate())return;await tick()}assert.ok(predicate(),'View did not settle')}
function fixture(){
 document.body.replaceChildren();const parent=dom.el('main');document.body.append(parent);
 const topic={id:'project'},data={outputs:[{id:'first',title:'First',kind:'report',createdAt:'2026-01-01',basis:'current',content:'Original'}]},calls=[];
 const host={...dom,session:{user:{id:'user'},epoch:1},workspace:{data:{}},projectPage:'project',projectTab:'outputs',route:{view:'topics'},projectData:()=>data,projectTopics:()=>[topic],projectModel:{projectBasis:()=> 'current'},notify:message=>calls.push(['notify',message]),projectOutputEditor:(...args)=>calls.push(['editor',...args]),canvasDownload:(...args)=>calls.push(['download',...args]),researchNavigationBlocked:()=>false,researchRefresh:()=>calls.push(['refresh']),render:()=>calls.push(['render'])};
 const controller=createProjectOutputs(host,{askProject:topic=>calls.push(['ask',topic]),projectDelete:(...args)=>calls.push(['delete',...args])});
 const show=()=>controller.renderProjectOutputs(parent,topic),button=label=>[...parent.querySelectorAll('button')].find(button=>button.textContent===label);
 return {parent,host,topic,data,calls,show,button};
}
try{
 await test('outputs are safe text, newest first, and show stale basis',async()=>{
  const f=fixture();f.data.outputs.push({...f.data.outputs[0],id:'second',title:'<img src=x>',content:'<script>bad</script>',basis:'old'});const dispose=f.show();await waitFor(()=>f.parent.querySelector('article'));assert.deepEqual([...f.parent.querySelectorAll('article')].map(node=>node.dataset.outputId),['second','first']);assert.equal(f.parent.querySelector('img,script'),null);assert.equal(f.parent.querySelector('pre').textContent,'<script>bad</script>');assert.match(f.parent.textContent,/旧版本供追溯/);dispose();
 });
 await test('keyed output updates preserve expanded previews and focused buttons',async()=>{
  const f=fixture(),dispose=f.show();await waitFor(()=>f.parent.querySelector('details'));const details=f.parent.querySelector('details'),button=f.button('复制为新版本');details.open=true;button.focus();f.data.outputs=[{...f.data.outputs[0],content:'Updated'}];f.show();await waitFor(()=>f.parent.querySelector('pre').textContent==='Updated');assert.equal(f.parent.querySelector('details'),details);assert.equal(details.open,true);assert.equal(document.activeElement,button);dispose();
 });
 await test('exports and copy resolve latest output and keep source snapshots',async()=>{
  const f=fixture(),dispose=f.show();await waitFor(()=>f.parent.querySelector('article'));const output={...f.data.outputs[0],title:'A/B\nC',content:'Latest',sources:[{title:'Source',quote:'Exact'}]};f.data.outputs[0]=output;f.button('导出 Markdown').click();assert.deepEqual(f.calls[0],['download','A_B_C.md','Latest','text/markdown']);f.button('导出 JSON').click();assert.deepEqual(JSON.parse(f.calls[1][2]),{...output,projectId:'project'});f.button('复制为新版本').click();assert.deepEqual(f.calls[2],['editor',f.topic,'report',output]);f.button('删除版本').click();assert.deepEqual(f.calls[3][2],{type:'output.delete',id:'first',confirmed:true});dispose();
 });
 await test('stale output controls cannot export, edit, delete or start AI',async()=>{
  for(const change of [f=>f.host.session.epoch++,f=>f.host.session.user.id='other',f=>f.host.session.expired=true,f=>f.host.projectPage='other',f=>f.host.projectTab='questions',f=>f.host.route.view='library',f=>f.host.workspace.busy=true,f=>f.parent.remove()]){
   const f=fixture(),dispose=f.show();await waitFor(()=>f.parent.querySelector('article'));change(f);for(const label of ['导出 JSON','复制为新版本','删除版本','AI 协助综述'])f.button(label).click();assert.deepEqual(f.calls,[]);dispose();
  }
 });
 await test('removed versions and projects cannot be acted on',async()=>{
  const f=fixture(),dispose=f.show();await waitFor(()=>f.parent.querySelector('article'));f.data.outputs=[];f.button('删除版本').click();assert.deepEqual(f.calls,[['notify','成果版本已移除']]);f.host.projectTopics=()=>[];f.button('生成研究成果').click();assert.deepEqual(f.calls[1],['notify','项目已移除']);dispose();
 });
 await test('empty state supports generation and AI respects navigation blocking',async()=>{
  const f=fixture();f.data.outputs=[];const dispose=f.show();await waitFor(()=>f.parent.querySelector('.empty'));assert.match(f.parent.textContent,/尚无成果版本/);f.button('生成综述提纲').click();assert.deepEqual(f.calls[0],['editor',f.topic,'outline']);f.host.researchNavigationBlocked=()=>true;f.button('AI 协助综述').click();assert.equal(f.calls.length,1);f.host.researchNavigationBlocked=()=>false;f.button('AI 协助综述').click();assert.deepEqual(f.calls.slice(1),[['ask',f.topic],['refresh']]);assert.match(f.host.researchQuestion,/保留来源标题和链接/);dispose();
 });
 await test('detached roots are released and old disposers cannot clear replacements',async()=>{
  const f=fixture(),oldDispose=f.show();await waitFor(()=>f.parent.querySelector('article'));const root=f.parent.firstChild;f.host.session.epoch++;const dispose=f.show();await waitFor(()=>f.parent.querySelector('article'));oldDispose();assert.equal(f.parent.children.length,1);assert.equal(root.childNodes.length,0);const next=f.parent.firstChild;f.parent.remove();await waitFor(()=>next.childNodes.length===0);dispose();
 });
}finally{document.body.replaceChildren();await tick();await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
