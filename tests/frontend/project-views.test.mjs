import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {createProjectCanvas} from '../../ui/features/projects/canvas.js';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const temp=await mkdtemp(new URL('../../.frontend-project-records-',import.meta.url).pathname);
await build({entryPoints:['ui/features/projects/records.js','ui/features/projects/analysis.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
import {createProjectEditors} from '../../ui/features/projects/editors.js';

const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createProjectRecords}=await import(pathToFileURL(temp+'/records.js'));
const {createProjectAnalysis}=await import(pathToFileURL(temp+'/analysis.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
async function waitFor(predicate){for(let i=0;i<100;i++){if(predicate())return;await tick()}assert.ok(predicate(),'React view did not settle')}
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {resolve,reject,promise}};
function fixture(){document.body.replaceChildren();const parent=dom.el('main');document.body.append(parent);const host={...dom,session:{user:{id:'user'},epoch:1,expired:false},workspace:{data:{notes:[]}},route:{view:'topics'},projectData:()=>({questions:[{id:'question',text:'Question'}],reading:[]}),block(parent,label){const section=dom.el('section');section.append(dom.el('h2','',label));parent.append(section);return section},canvasOpen(){},notify(){},liveItems:()=>[],projectKinds:{task:'任务',claim:'结论',item:'文献'},projectModel:{assessmentBasis:()=> 'new'},projectRecordEditor(){},projectSourceView(){}};return {host,parent}}
try{
await test('project board links group records by board and navigate to that board',async()=>{const {host,parent}=fixture();host.api=async()=>({links:[{boardId:'board',title:'Board'},{boardId:'board',title:'Board'}]});await createProjectCanvas(host,{}).renderProjectCanvas(parent,{id:'project'});assert.equal(parent.querySelectorAll('.project-record').length,1);assert.match(parent.textContent,/2 条研究记录/);parent.querySelector('.project-record button').click();assert.equal(host.whiteboardTarget,'board');assert.equal(host.route.view,'map')});
await test('project board links ignore success after same-user session epoch changes',async()=>{const {host,parent}=fixture(),wait=deferred();host.api=()=>wait.promise;const done=createProjectCanvas(host,{}).renderProjectCanvas(parent,{id:'project'});host.session.epoch++;wait.resolve({links:[{boardId:'board',title:'Old board'}]});await done;assert.equal(parent.querySelectorAll('.project-record').length,0)});
await test('project board links ignore errors after account or session changes',async()=>{for(const change of [host=>host.session.user.id='other',host=>host.session.expired=true]){const {host,parent}=fixture(),wait=deferred();host.api=()=>wait.promise;const done=createProjectCanvas(host,{}).renderProjectCanvas(parent,{id:'project'});change(host);wait.reject(Error('old account error'));await done;assert.doesNotMatch(parent.textContent,/old account error|重试/)}});
await test('detached project board panels do not receive asynchronous results',async()=>{const {host,parent}=fixture(),wait=deferred();host.api=()=>wait.promise;const done=createProjectCanvas(host,{}).renderProjectCanvas(parent,{id:'project'});parent.remove();wait.resolve({links:[{boardId:'board',title:'Board'}]});await done;assert.equal(parent.querySelectorAll('.project-record').length,0)});
await test('pinning a record passes its stable project reference instead of a question snapshot',()=>{const {host}=fixture();host.whiteboardTarget='previous';createProjectCanvas(host,{}).projectPinEditor({id:'project'},{id:'question'},{id:'record'});assert.deepEqual(host.whiteboardPendingSource,{kind:'project',projectId:'project',recordId:'record'});assert.equal(host.whiteboardTarget,null);assert.equal(host.route.view,'map')});
await test('completed and cancelled tasks are not marked overdue',async()=>{const {host,parent}=fixture(),view=createProjectRecords(host,{});for(const status of ['已完成','已取消','未开始'])view.renderProjectRecord(parent,{}, {},{id:status,kind:'task',status,dueDate:'2000-01-01',text:'Task'});await waitFor(()=>parent.querySelectorAll('.project-record-task').length===3);assert.equal(parent.querySelectorAll('.project-overdue').length,1);assert.equal(parent.querySelector('.project-overdue').closest('article').dataset.recordId,'未开始')});
await test('record assessments show staleness when source basis changes',async()=>{const {host,parent}=fixture();createProjectRecords(host,{}).renderProjectRecord(parent,{}, {},{id:'claim',kind:'claim',text:'Claim',assessment:{rating:'中',basis:'old'}});await waitFor(()=>parent.querySelector('.hint'));assert.match(parent.textContent,/材料已变化，待复核/)});
await test('question editor preserves ID and submits trimmed text and selected status',()=>{const {host}=fixture();let operation;host.projectEditor=(title,projectId,key,build)=>{assert.equal(projectId,'project');operation=build(new Map([['text',' updated '],['status','研究中']]))};createProjectEditors(host,{}).projectQuestionEditor({id:'project'},'question',{id:'stable'});assert.deepEqual(operation,{type:'question.save',question:{id:'stable',kind:'question',text:'updated',status:'研究中'}})});
await test('asking a project question binds its ID and respects navigation blocking',()=>{const {host}=fixture();let refreshed=0;host.researchNavigationBlocked=()=>true;host.researchFromTopic=()=>{};host.researchRefresh=()=>refreshed++;const view=createProjectAnalysis(host,{});view.askProject({id:'project'},{id:'question',text:'Question'});assert.equal(refreshed,0);host.researchNavigationBlocked=()=>false;view.askProject({id:'project'},{id:'question',text:'Question'});assert.deepEqual(host.draftProjectChat,{id:'project',questionId:'question'});assert.equal(host.researchQuestion,'Question');assert.equal(refreshed,1)});

function recordFixture(){
 const f=fixture(),topic={id:'project'},question={id:'question'},record={id:'record',questionId:'question',kind:'claim',text:'Old claim'},data={questions:[question],records:[record],reading:[]},calls=[];
 Object.assign(f.host,{projectPage:'project',projectTab:'questions',projectTopics:()=>[topic],projectData:()=>data,projectRecordEditor:(...args)=>calls.push(['edit',...args]),openProjectSource:(...args)=>calls.push(['source',...args]),notify:message=>calls.push(['notify',message])});
 const ports={projectDelete:(...args)=>calls.push(['delete',...args]),projectReadingEditor:(...args)=>calls.push(['reading',...args]),projectAssessmentEditor:(...args)=>calls.push(['assess',...args]),projectPinEditor:(...args)=>calls.push(['pin',...args])};
 const controller=createProjectRecords(f.host,ports),show=(options)=>controller.renderProjectRecord(f.parent,topic,question,data.records[0],options),button=label=>[...f.parent.querySelectorAll('button')].find(button=>button.textContent===label);
 return {...f,topic,question,data,calls,controller,show,button};
}
await test('record actions resolve current project records rather than stale render snapshots',async()=>{
 const f=recordFixture();f.show();await waitFor(()=>f.parent.querySelector('button'));const latest={...f.data.records[0],text:'Latest claim'};f.data.records[0]=latest;f.button('编辑').click();assert.equal(f.calls[0][2].id,'question');assert.equal(f.calls[0][4],latest);
 f.button('添加到画布').click();assert.deepEqual(f.calls[1],['pin',f.topic,f.question,latest]);f.button('删除').click();assert.deepEqual(f.calls[2][2],{type:'record.delete',id:'record'});f.controller.disposeRecords();
});
await test('record actions ignore navigation, expired sessions and busy writes',async()=>{
 for(const change of [f=>f.host.projectPage='other',f=>f.host.projectTab='tasks',f=>f.host.route.view='library',f=>f.host.session.epoch++,f=>f.host.session.expired=true,f=>f.host.workspace.busy=true]){
  const f=recordFixture();f.show();await waitFor(()=>f.parent.querySelector('button'));change(f);f.button('删除').click();assert.deepEqual(f.calls,[]);f.controller.disposeRecords();
 }
});
await test('removed project records cannot be edited or deleted',async()=>{
 const f=recordFixture();f.show();await waitFor(()=>f.parent.querySelector('button'));f.data.records=[];f.button('删除').click();assert.deepEqual(f.calls,[['notify','项目记录已变化，请刷新后重试']]);f.controller.disposeRecords();
});
await test('record content is escaped, compact records omit sources, and cleanup releases nested controls',async()=>{
 const f=recordFixture();let mounts=0,cleanups=0;f.host.projectSourceView=parent=>{mounts++;parent.textContent='Source';return ()=>cleanups++};f.data.records[0].text='<img src=x>';f.data.records[0].sources=[{title:'Source'}];f.show({compact:true});await waitFor(()=>f.parent.querySelector('button'));assert.equal(mounts,0);assert.equal(f.parent.querySelector('img'),null);f.controller.disposeRecords();f.parent.replaceChildren();
 f.show();await waitFor(()=>f.parent.querySelector('button'));assert.equal(mounts,1);const row=f.parent.firstChild;row.remove();await tick();assert.equal(row.childNodes.length,0);assert.equal(cleanups,1);
});
await test('linked literature retains reading and acquisition controls with cleanup',async()=>{
 const f=recordFixture(),item={id:'paper',title:'Paper'};let disposed=0;f.host.liveItems=()=>[item];f.host.oaControl=()=>dom.el('span','','Get original');f.host.disposeOriginalAccess=()=>disposed++;f.data.records[0]={id:'record',questionId:'question',kind:'item',sourceId:'paper'};f.data.reading=[{itemId:'paper',status:'阅读中'}];f.show();await waitFor(()=>f.parent.querySelector('button'));assert.match(f.parent.textContent,/Get original/);f.button('阅读中').click();assert.deepEqual(f.calls[0],['reading',f.topic,item]);assert.equal(f.button('编辑'),undefined);assert.ok(f.button('解除关联'));f.controller.disposeRecords();await tick();assert.equal(disposed,1);
});

function analysisFixture(){
 const f=recordFixture();f.host.projectTab='analysis';f.data.records.push({id:'evidence',questionId:'question',kind:'evidence',text:'Evidence',sources:[]});
 f.host.projectKinds.evidence='证据';f.host.projectModel.STANCES=['支持','反对'];
 f.host.projectModel.evidenceAnalysis=()=>({assessmentStale:true,warnings:['<img src=x>'],groups:{支持:[f.data.records[1]],反对:[]}});
 f.host.researchNavigationBlocked=()=>false;f.host.researchFromTopic=topic=>f.calls.push(['topic',topic]);f.host.researchRefresh=()=>f.calls.push(['refresh',f.host.researchQuestion]);
 const controller=createProjectAnalysis(f.host,{renderProjectRecord:f.controller.renderProjectRecord,projectAssessmentEditor:(...args)=>f.calls.push(['assess',...args])});
 return {...f,analysis:controller,showAnalysis:()=>controller.renderProjectAnalysis(f.parent,f.topic)};
}
await test('analysis groups evidence with real record cards and escapes warning and assessment text',async()=>{
 const f=analysisFixture();f.data.records[0].assessment={rating:'中',rationale:'<script>rationale</script>',limitations:'Limited',resolution:'Different samples'};const dispose=f.showAnalysis();await waitFor(()=>f.parent.querySelector('[data-record-id="evidence"] button'));
 assert.equal(f.parent.querySelector('img,script'),null);assert.match(f.parent.textContent,/材料已变化，待复核/);assert.match(f.parent.textContent,/判断依据：<script>rationale<\/script>/);assert.equal(f.parent.querySelectorAll('.project-evidence-column').length,1);assert.equal(f.parent.querySelector('.project-evidence-column h4').textContent,'支持');dispose();await tick();
});
await test('analysis updates keep unchanged evidence controls and focus, then release nested roots',async()=>{
 const f=analysisFixture(),dispose=f.showAnalysis();await waitFor(()=>f.parent.querySelector('[data-record-id="evidence"] button'));const row=f.parent.querySelector('[data-record-id="evidence"]'),button=row.querySelector('button');button.focus();f.showAnalysis();await tick();assert.equal(f.parent.querySelector('[data-record-id="evidence"]'),row);assert.equal(document.activeElement,button);dispose();await waitFor(()=>row.childNodes.length===0);
});
await test('analysis uses current claims and refuses removed or reassigned claims',async()=>{
 const f=analysisFixture(),dispose=f.showAnalysis();await waitFor(()=>f.button('评估结论'));const latest={...f.data.records[0],text:'Latest'};f.data.records[0]=latest;f.button('评估结论').click();assert.deepEqual(f.calls[0],['assess',f.topic,latest]);latest.questionId='other';f.button('评估结论').click();assert.deepEqual(f.calls[1],['notify','结论已变化，请刷新后重试']);f.data.questions=[];f.button('AI 分析此问题').click();assert.deepEqual(f.calls[2],['notify','研究问题已移除']);dispose();
});
await test('analysis prompt binds question and refreshes once with complete prompt',async()=>{
 const f=analysisFixture(),dispose=f.showAnalysis();await waitFor(()=>f.button('AI 分析此问题'));f.button('AI 分析此问题').click();assert.deepEqual(f.host.draftProjectChat,{id:'project',questionId:'question'});assert.equal(f.calls.filter(call=>call[0]==='refresh').length,1);assert.match(f.calls[1][1],/请分析当前研究问题的证据/);dispose();
});
await test('analysis actions respect navigation, session changes, busy state and AI blocking',async()=>{
 for(const change of [f=>f.host.projectPage='other',f=>f.host.projectTab='outputs',f=>f.host.route.view='library',f=>f.host.session.epoch++,f=>f.host.session.expired=true,f=>f.host.workspace.busy=true]){
  const f=analysisFixture(),dispose=f.showAnalysis();await waitFor(()=>f.button('评估结论'));change(f);f.button('评估结论').click();f.button('AI 分析项目证据').click();assert.deepEqual(f.calls,[]);dispose();
 }
 const f=analysisFixture(),dispose=f.showAnalysis();await waitFor(()=>f.button('AI 分析项目证据'));f.host.researchNavigationBlocked=()=>true;f.button('AI 分析项目证据').click();assert.deepEqual(f.calls,[]);dispose();
});
await test('analysis empty states and removal cleanup remain usable',async()=>{
 const f=analysisFixture();f.data.records=[];const dispose=f.showAnalysis();await waitFor(()=>f.parent.textContent.includes('暂无结论'));f.data.questions=[];f.showAnalysis();await waitFor(()=>f.parent.textContent.includes('尚无研究问题'));const root=f.parent.firstChild;f.parent.remove();await waitFor(()=>root.childNodes.length===0);dispose();
});
}finally{document.body.replaceChildren();await tick();await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
