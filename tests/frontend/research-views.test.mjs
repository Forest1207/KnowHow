import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';


const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const temp=await mkdtemp(new URL('../../.frontend-composer-',import.meta.url).pathname);
await build({entryPoints:['ui/features/research/composer.js','ui/features/research/messages.js','ui/features/research/candidates.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const {createResearchComposer}=await import(pathToFileURL(temp+'/composer.js'));
const {createResearchMessages}=await import(pathToFileURL(temp+'/messages.js'));
const {createResearchCandidates}=await import(pathToFileURL(temp+'/candidates.js'));

function fixture(){
 document.body.innerHTML='<main id="content"></main>';
 const calls={send:0,stop:0,queued:0};
 const host={...dom,session:{user:{id:'user'},expired:false},workspace:{data:{topics:[{id:'project',title:'研究项目',project:{questions:[{id:'question',text:'核心问题'}]}}],items:[]},revision:1,busy:false},researchEpoch:1,researchQuestion:'',researchAnswerStyle:'auto',researchProviders:[],researchFocus:new Set(),researchSelection:new Set(['paper']),researchTypes:{paper:'article'},researchConsent:true,researchSession:{id:'search',candidates:[{id:'paper',doi:'10.1/example'}]},researchConversation:{id:'chat',projectBinding:{id:'project',questionId:'question'},turns:[]},researchNavigationBlocked:()=>false,projectRequest:()=>({}),researchRefresh(){},render(){},notify(message){calls.notice=message},doiKey:value=>String(value||'').toLowerCase(),lock(value){host.workspace.busy=value},queueImportedOriginals(){calls.queued++}};
 const ports={aiResearchSearch(){calls.send++},stopResearchJob(){calls.stop++},loadResearchProviders(){},researchCurrent:(epoch,owner)=>host.researchEpoch===epoch&&host.session.user.id===owner};
 return {host,ports,calls};
}
try{
await test('composer displays the bound project and question from workspace data',()=>{const {host,ports}=fixture();document.body.append(createResearchComposer(host,ports).renderComposer());assert.match(document.querySelector('.research-focus-summary').textContent,/研究项目 · 核心问题/);assert.equal(document.querySelector('#aiResearchSearch').disabled,true)});
await test('composer Enter respects IME composition and Shift; stop dispatches cancellation',()=>{const {host,ports,calls}=fixture();host.researchQuestion='draft';host.researchActiveJob={id:'job'};document.body.append(createResearchComposer(host,ports).renderComposer());const input=document.querySelector('textarea');for(const options of [{isComposing:true},{shiftKey:true}])input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,...options}));assert.equal(calls.send,0);input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.equal(calls.send,1);document.querySelector('#aiResearchSearch').click();assert.equal(calls.stop,1);assert.equal(calls.send,1)});
await test('composer input cannot enable send while conversation is loading',()=>{const {host,ports}=fixture();host.researchLoading=true;document.body.append(createResearchComposer(host,ports).renderComposer());const input=document.querySelector('textarea');input.value='draft';input.dispatchEvent(new window.Event('input',{bubbles:true}));assert.equal(host.researchQuestion,'draft');assert.equal(document.querySelector('#aiResearchSearch').disabled,true)});
await test('followup uses only the current last completed turn and preserves drafts',()=>{const {host,ports,calls}=fixture();const turn={id:'turn',status:'complete',answer:{followUps:['Next?']}};host.researchConversation.turns=[turn];const view=createResearchMessages(host,ports),context={epoch:1,owner:'user',conversationId:'chat'};host.researchQuestion='my draft';assert.equal(view.selectResearchFollowup('turn','Next?',context),false);assert.equal(host.researchQuestion,'my draft');assert.ok(calls.notice);host.researchQuestion='';host.researchEpoch++;assert.equal(view.selectResearchFollowup('turn','Next?',context),false);host.researchEpoch--;assert.equal(view.selectResearchFollowup('turn','Next?',context),true);assert.equal(host.researchQuestion,'Next?');host.researchQuestion='';host.researchConversation.turns.push({id:'new',status:'complete'});assert.equal(view.selectResearchFollowup('turn','Next?',context),false)});
await test('saved answer retains citation URL and original excerpts',()=>{const {host,ports}=fixture();let saved;Object.assign(host,{evidenceSearchTerms:()=>[],researchNoteAction(text){saved=text;return dom.el('button')},saveProjectAnswer(){}});Object.assign(ports,{researchProcessPanel:()=>null,researchCitation:c=>dom.el('p','',c.title),researchAnswerBody:text=>dom.el('div','',text)});createResearchMessages(host,ports).researchTurnView({id:'turn',question:'Question',status:'complete',answer:{text:'Answer [1]',citations:[{number:1,title:'Paper',url:'https://example.org/paper',passages:[{excerpt:'Original\npassage'}]}]}});assert.match(saved,/https:\/\/example.org\/paper/);assert.match(saved,/> Original\n> passage/)});
await test('candidate import requires consent and type, excluding duplicates',()=>{const {host}=fixture(),view=createResearchCandidates(host,{});assert.equal(view.researchImportReady(),true);host.researchConsent=false;assert.equal(view.researchImportReady(),false);host.researchConsent=true;host.researchTypes.paper='unknown';assert.equal(view.researchImportReady(),false);host.researchTypes.paper='article';host.workspace.data.items=[{doi:'10.1/EXAMPLE'}];assert.equal(view.researchImportReady(),false);assert.equal(view.researchChosen().length,0)});
await test('candidate import adopts verified state and queues originals exactly once',async()=>{const {host,calls}=fixture(),state={items:[{id:'imported'}],topics:[]},paths=[];host.api=async(path,options)=>{paths.push(path);if(options?.body){const body=JSON.parse(options.body);assert.equal(body.revision,1);assert.deepEqual(body.typeConfirmations,{paper:'article'})}return {state,revision:2,result:{added:1}}};await createResearchCandidates(host,{}).importResearchSelection();assert.deepEqual(paths,['/api/research/import','/api/state']);assert.equal(host.workspace.data,state);assert.equal(host.workspace.revision,2);assert.equal(calls.queued,1);assert.equal(host.workspace.busy,false);assert.equal(host.researchPending,false)});
await test('candidate import readback mismatch preserves local state and reports committed uncertainty',async()=>{const {host,calls}=fixture(),original=host.workspace.data;host.api=async path=>({state:{items:[]},revision:path==='/api/state'?3:2});await createResearchCandidates(host,{}).importResearchSelection();assert.equal(host.workspace.data,original);assert.equal(host.workspace.revision,1);assert.equal(calls.queued,0);assert.match(host.researchError,/入库已提交，但尚未验证/);assert.equal(host.workspace.busy,false)});
await test('candidate import ignores a response after research context changes',async()=>{const {host,calls}=fixture(),original=host.workspace.data;let resolve;host.api=()=>new Promise(r=>{resolve=r});const pending=createResearchCandidates(host,{}).importResearchSelection();host.researchEpoch++;resolve({state:{items:[]},revision:2});await pending;assert.equal(host.workspace.data,original);assert.equal(calls.queued,0)});

await test('composer ignores controls from a previous session or conversation',()=>{
 for(const change of [h=>h.session.epoch=2,h=>h.researchEpoch++,h=>h.researchConversation={id:'other'},h=>h.session.expired=true]){
  const {host,ports,calls}=fixture();host.researchQuestion='draft';const node=createResearchComposer(host,ports).renderComposer();document.body.append(node);change(host);node.querySelector('#aiResearchSearch').click();const input=node.querySelector('textarea');input.value='stale';input.dispatchEvent(new window.Event('input',{bubbles:true}));assert.equal(calls.send,0);assert.equal(host.researchQuestion,'draft');
 }
});
await test('opening attachment options preserves the input and composition blocks submission',async()=>{
 const {host,ports,calls}=fixture();const node=createResearchComposer(host,ports).renderComposer();document.body.append(node);const input=node.querySelector('textarea');input.focus();input.value='草稿';input.dispatchEvent(new window.Event('input',{bubbles:true}));input.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.equal(calls.send,0);node.querySelector('#researchAdd').click();await new Promise(r=>setTimeout(r,20));assert.equal(node.querySelector('textarea'),input);assert.equal(input.value,'草稿');assert.ok(node.querySelector('#researchUpload'));
});
await test('removed composer releases its root and ignores retained controls',async()=>{
 const {host,ports,calls}=fixture();host.researchQuestion='draft';const node=createResearchComposer(host,ports).renderComposer();document.body.append(node);const send=node.querySelector('#aiResearchSearch');await new Promise(r=>setTimeout(r,0));node.remove();for(let i=0;i<100&&node.childNodes.length;i++)await new Promise(r=>setTimeout(r,10));assert.equal(node.childNodes.length,0);send.click();assert.equal(calls.send,0);
});
await test('unknown answer style falls back to automatic display',()=>{
 const {host,ports}=fixture();host.researchAnswerStyle='obsolete';document.body.append(createResearchComposer(host,ports).renderComposer());assert.equal(document.querySelector('#researchAnswerStyle').textContent,'自动');
});
function messageFixture(){
 const f=fixture();f.host.session.epoch=1;f.host.route={view:'subscriptions'};f.host.researchFollowupsOpen=true;
 f.turn={id:'turn',question:'Question',status:'complete',answer:{text:'Answer',followUps:['Next?'],citations:[]}};f.host.researchConversation.turns=[f.turn];
 Object.assign(f.host,{evidenceSearchTerms:()=>[],researchNoteAction(){const b=dom.btn('Save note',()=>{f.calls.note=(f.calls.note||0)+1});return b},saveProjectAnswer(turn,citations){f.calls.saved={turn,citations}}});
 Object.assign(f.ports,{researchProcessPanel:()=>null,researchCitation:c=>dom.el('details','research-evidence',c.title),researchAnswerBody:text=>dom.el('div','research-answer-text',text),researchReviseTurn(turn,edit){f.calls.revised={turn,edit}},researchSelectBranch:async id=>{f.calls.branch=id}});
 f.view=createResearchMessages(f.host,f.ports);f.mount=()=>{const node=f.view.researchTurnView(f.turn);document.body.append(node);return node};return f;
}
await test('stream updates retain text nodes and only follow when near the bottom',()=>{
 const f=messageFixture(),scroll=dom.el('div');scroll.id='researchScroll';Object.defineProperties(scroll,{scrollHeight:{value:1000},clientHeight:{value:200}});document.body.append(scroll);f.host.researchActiveJob={id:'job',text:'first',phase:'生成中'};const box=f.view.researchJobView();scroll.append(box);const text=box.querySelector('#researchStreamingText');scroll.scrollTop=800;f.host.researchActiveJob.text='first second';f.view.updateResearchJobView();assert.equal(box.querySelector('#researchStreamingText'),text);assert.equal(text.textContent,'first second');assert.equal(scroll.scrollTop,1000);scroll.scrollTop=10;f.host.researchActiveJob.phase='正在续接';f.view.updateResearchJobView();assert.equal(scroll.scrollTop,10);assert.equal(box.querySelector('[role=status]').textContent,'正在续接');
 f.host.researchActiveJob={id:'new-job',text:'wrong'};f.view.updateResearchJobView();assert.equal(text.textContent,'first second');box.querySelector('button').click();assert.equal(scroll.scrollTop,10);
});
await test('branch actions resolve the latest turn and deepest selected child',()=>{
 const f=messageFixture();f.host.researchConversation.branches=[{id:'turn',parentId:null,question:'First'},{id:'other',parentId:null,question:'Other'},{id:'child',parentId:'other',question:'Child'}];const node=f.mount();const latest={...f.turn,question:'Latest',answer:{text:'Updated',citations:[{number:1,title:'New'}]}};f.host.researchConversation.turns=[latest];[...node.querySelectorAll('button')].find(b=>b.textContent==='编辑问题').click();assert.equal(f.calls.revised.turn,latest);assert.equal(f.calls.revised.edit,true);[...node.querySelectorAll('button')].find(b=>b.textContent==='保存到研究项目').click();assert.equal(f.calls.saved.turn,latest);assert.equal(f.calls.saved.citations,latest.answer.citations);const select=node.querySelector('select');select.value='other';select.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(f.calls.branch,'child');
});
await test('stale message controls and native note actions cannot mutate another session',()=>{
 for(const change of [h=>h.session.epoch++,h=>h.researchEpoch++,h=>h.researchConversation={id:'other',turns:[]},h=>h.route.view='library']){
  const f=messageFixture(),node=f.mount();change(f.host);for(const button of node.querySelectorAll('button'))button.click();assert.equal(f.calls.note,undefined);assert.equal(f.calls.revised,undefined);assert.equal(f.calls.saved,undefined);assert.equal(f.host.researchQuestion,'');
 }
});
await test('followup disclosure updates locally and keeps answer DOM and selection',async()=>{
 const f=messageFixture(),node=f.mount(),answer=node.querySelector('.research-answer-text'),head=node.querySelector('.research-followups-head');head.focus();head.click();for(let i=0;i<100&&!node.querySelector('.research-followup-list').hidden;i++)await new Promise(r=>setTimeout(r,10));assert.equal(node.querySelector('.research-followup-list').hidden,true);assert.equal(node.querySelector('.research-answer-text'),answer);assert.equal(document.activeElement,head);head.click();for(let i=0;i<100&&node.querySelector('.research-followup-list').hidden;i++)await new Promise(r=>setTimeout(r,10));node.querySelector('.research-followup').click();assert.equal(f.host.researchQuestion,'Next?');
});
await test('removed turns cannot be regenerated or saved through retained controls',()=>{
 const f=messageFixture(),node=f.mount();f.host.researchConversation.turns=[];for(const label of ['编辑问题','重新生成','保存到研究项目'])[...node.querySelectorAll('button')].find(b=>b.textContent===label).click();assert.equal(f.calls.saved,undefined);assert.equal(f.calls.revised,undefined);
});
await test('message roots are released after their host is removed',async()=>{
 const f=messageFixture(),node=f.mount();await new Promise(r=>setTimeout(r,0));node.remove();for(let i=0;i<100&&node.childNodes.length;i++)await new Promise(r=>setTimeout(r,10));assert.equal(node.childNodes.length,0);
});
await test('silent turns render only question and process without answer actions',()=>{
 const f=messageFixture();f.turn.answer.silent=true;f.ports.researchProcessPanel=()=>dom.el('details','research-process-panel','Process');const node=f.mount();assert.equal(node.querySelector('.research-bubble').textContent,'Question');assert.ok(node.querySelector('.research-process-panel'));assert.equal(node.querySelector('.research-reply'),null);assert.equal(node.querySelector('button'),null);
});
async function waitCandidate(predicate){for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10))}assert.ok(predicate(),'Candidate UI did not settle')}
function candidateFixture(){const f=fixture();f.host.session.epoch=1;f.host.route={view:'subscriptions'};f.host.workspace.data.collections=[{id:'collection',name:'Collection'}];f.host.researchSession.candidates=[{id:'paper',title:'Paper',doi:'10.1/example',source:'pubmed',abstract:'Abstract',passages:[]}];Object.assign(f.host,{researchSourceNames:{pubmed:'PubMed'},researchCollection:'',researchTopic:'',researchRelation:'补充',evidenceSearchTerms:()=>[],searchHitSnippet:()=>'',researchRefresh(){f.calls.refresh=(f.calls.refresh||0)+1},oaControl:()=>dom.btn('Original',()=>{f.calls.original=(f.calls.original||0)+1}),disposeOriginalAccess(){f.calls.disposed=(f.calls.disposed||0)+1}});f.view=createResearchCandidates(f.host,{researchSourceText:value=>String(value||'')});f.mount=()=>{f.view.renderResearchResults(document.querySelector('#content'));return document.querySelector('#researchResults')};return f}
await test('candidate selection and destination changes preserve rows and require renewed consent',async()=>{
 const f=candidateFixture(),panel=f.mount(),row=panel.querySelector('article'),details=row.querySelector('details');details.open=true;const select=panel.querySelector('#researchCollection');select.focus();select.value='collection';select.dispatchEvent(new window.Event('change',{bubbles:true}));await waitCandidate(()=>panel.querySelector('#importResearch').disabled);assert.equal(f.host.researchCollection,'collection');assert.equal(f.host.researchConsent,false);assert.equal(panel.querySelector('article'),row);assert.equal(details.open,true);assert.equal(document.activeElement,select);assert.equal(f.calls.refresh,undefined);
 panel.querySelector('[aria-label="确认入库所选文献"]').click();await waitCandidate(()=>!panel.querySelector('#importResearch').disabled);const type=panel.querySelector('#researchType_paper');type.value='review';type.dispatchEvent(new window.Event('change',{bubbles:true}));await waitCandidate(()=>panel.querySelector('#importResearch').disabled);assert.equal(f.host.researchTypes.paper,'review');assert.equal(f.host.researchConsent,false);assert.equal(f.calls.refresh,undefined);
 const check=panel.querySelector('[aria-label="选择文献 Paper"]');check.click();await waitCandidate(()=>!panel.querySelector('#importResearch'));assert.equal(f.host.researchSelection.has('paper'),false);assert.equal(panel.querySelector('article'),row);assert.equal(details.open,true);check.click();await waitCandidate(()=>panel.querySelector('#importResearch'));assert.equal(f.host.researchSelection.has('paper'),true);
});
await test('candidate focus limit and introduction preserve the intended context',()=>{
 const f=candidateFixture();f.host.researchFocus=new Set(Array.from({length:8},(_,i)=>'other'+i));const panel=f.mount(),buttons=[...panel.querySelectorAll('button')];buttons.find(b=>b.textContent==='关注此文献').click();assert.equal(f.host.researchFocus.size,8);assert.match(f.calls.notice,/8/);buttons.find(b=>b.textContent==='介绍这篇').click();assert.deepEqual([...f.host.researchFocus],['paper']);assert.match(f.host.researchQuestion,/请介绍这篇文献/);assert.equal(f.host.researchMode,'answer');assert.equal(f.calls.refresh,1);
});
await test('duplicate candidates cannot be selected or submitted',()=>{
 const f=candidateFixture();f.host.workspace.data.items=[{doi:'10.1/example'}];const panel=f.mount();assert.equal(panel.querySelector('[aria-label="选择文献 Paper"]').disabled,true);assert.match(panel.textContent,/已在资料库/);assert.equal(panel.querySelector('#importResearch'),null);assert.equal(f.view.researchImportReady(),false);
});
await test('candidate controls reject replaced sessions and stale original-access clicks',()=>{
 for(const change of [h=>h.session.epoch++,h=>h.researchEpoch++,h=>h.researchSession={...h.researchSession},h=>h.route.view='library']){
  const f=candidateFixture(),panel=f.mount();change(f.host);panel.querySelector('[aria-label="选择文献 Paper"]').click();[...panel.querySelectorAll('button')].find(b=>b.textContent==='Original').click();[...panel.querySelectorAll('button')].find(b=>b.textContent==='介绍这篇').click();assert.equal(f.host.researchSelection.has('paper'),true);assert.equal(f.calls.original,undefined);assert.equal(f.host.researchQuestion,'');
 }
});
await test('candidate import completion cannot unlock or alter a later login session',async()=>{
 for(const fail of [false,true]){const f=fixture();f.host.session.epoch=1;let resolve,reject;f.host.api=()=>new Promise((a,b)=>{resolve=a;reject=b});const pending=createResearchCandidates(f.host,{}).importResearchSelection();assert.equal(f.host.workspace.busy,true);f.host.session.epoch=2;f.host.researchPending=true;if(fail)reject(Error('late'));else resolve({state:{items:[]},revision:2});await pending;assert.equal(f.host.workspace.busy,true);assert.equal(f.host.researchPending,true);assert.equal(f.host.workspace.revision,1);assert.equal(f.calls.queued,0)}
});
await test('candidate import does not roll back a newer workspace revision',async()=>{
 const f=fixture(),original=f.host.workspace.data;f.host.api=async path=>{if(path==='/api/state')f.host.workspace.revision=3;return {state:{items:[]},revision:2}};await createResearchCandidates(f.host,{}).importResearchSelection();assert.equal(f.host.workspace.revision,3);assert.equal(f.host.workspace.data,original);assert.equal(f.calls.queued,0);assert.match(f.host.researchError,/尚未验证/);
});
await test('removing candidate results releases React and original-access controls',async()=>{
 const f=candidateFixture(),panel=f.mount();await new Promise(r=>setTimeout(r,0));panel.remove();await waitCandidate(()=>!panel.childNodes.length&&f.calls.disposed===1);assert.equal(panel.childNodes.length,0);
});
}finally{document.body.replaceChildren();await new Promise(r=>setTimeout(r,20));await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
