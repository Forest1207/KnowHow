import {act} from "react";
import {test} from 'node:test';import assert from 'node:assert/strict';import {Window} from 'happy-dom';
import {build} from 'esbuild';import {mkdtemp,rm} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
const window=new Window();globalThis.document=window.document;globalThis.window=window;globalThis.MutationObserver=window.MutationObserver;
const temp=await mkdtemp(new URL('../../.frontend-reader-',import.meta.url).pathname);await build({entryPoints:['ui/features/reader/tools.mjs'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic',external:['/papergraph/*']});const {readerTools}=await import(pathToFileURL(temp+'/tools.js'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
async function fixture(pdf){document.body.replaceChildren();const work=document.createElement('div'),stage=document.createElement('div'),textLayer=document.createElement('div'),marks=document.createElement('div');document.body.append(work);work.append(stage);stage.append(textLayer,marks);let pageNumber=1;const options={assist:async()=>({result:'Answer [S1]'}),userId:'user'},resource={pdf,controller:new AbortController(),lib:{TextLayer:class{constructor({container}){const span=document.createElement('span');span.textContent='Original source';container.append(span);this.textDivs=[span];this.textContentItemsStr=['Original source']}async render(){}cancel(){}}}},page={streamTextContent(){return {}},cleanup(){}};const tools=readerTools({work,stage,textLayer,marks,resource,attachment:{id:'file',name:'Paper.pdf'},options,currentPage:()=>pageNumber,go:n=>{pageNumber=n}});await tools.paintText(page,{},1);const question=work.querySelector('textarea');question.value='Question';question.dispatchEvent(new window.Event('input',{bubbles:true}));const button=label=>work.querySelector('[aria-label="'+label+'"]');return {tools,work,stage,options,resource,button,currentPage:()=>pageNumber,result:()=>[...work.querySelectorAll('.reader-assist-result')].at(-1),send:async value=>{if(value){question.value=value;question.dispatchEvent(new window.Event('input',{bubbles:true}))}button('发送阅读问题').click();await tick()}}}
try{
await test('reader omits idle instructions without removing the accessible composer',async()=>{
 const f=await fixture();
 assert.equal(f.work.querySelector('.reader-assist-source'),null);
 assert.doesNotMatch(f.work.textContent,/阅读范围|Enter 发送|和这篇文献聊聊|未选择时使用本页/);
 assert.ok(f.button('阅读问题'));assert.ok(f.button('发送阅读问题'));
 f.tools.dispose();
});
await test('guided reading uses real source anchors, keeps drafts and scopes follow-up to the step',async()=>{
 const f=await fixture(),requests=[]; let note;
 f.options.noteAction=body=>{note=body;return document.createElement('button')};
 f.options.assist=async payload=>{requests.push(payload);return {result:'问题｜要解释的现象 [S1]\n依据｜来自原文 [S1]'}};
 f.button('生成分步讲解').click();await tick();
 assert.equal(requests.length,1);assert.equal(requests[0].operation,'ask');
 assert.equal(f.work.querySelector('textarea').value,'Question');
 assert.match(note,/knowhow-source:/);assert.match(note,/> Original source/);
 const guide=f.work.querySelector('.reader-guide');
 assert.match(guide.textContent,/要解释的现象/);
 f.button('第 2 步 依据').click();await tick();
 assert.match(guide.textContent,/来自原文/);
 guide.querySelector('.reader-primary').click();await tick();
 assert.ok(f.button('取消本步追问'));await f.send();
 assert.equal(requests[1].question,'Question');
 assert.equal(requests[1].scope,'step');
 assert.match(requests[1].history[0].answer,/来自原文/);
 assert.deepEqual(requests[1].segments,[{id:'S1',text:'Original source',page:1}]);
 assert.equal(f.button('取消本步追问'),null);
 f.tools.dispose();
});
await test('guided narration advances through sources and stops on panel close',async()=>{
 const spoken=[];let cancelled=0;
 window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}};
 window.speechSynthesis={getVoices:()=>[{localService:true,lang:'zh-CN'}],speak:u=>spoken.push(u),cancel:()=>cancelled++};
 const f=await fixture();
 try{
  f.tools.aiButton.disabled=false;f.tools.aiButton.click();
  f.options.assist=async()=>({result:'问题｜原文问题 [S1]\n证据｜原文依据 [S1]'});
  f.button('生成分步讲解').click();await tick();
  const speak=[...f.work.querySelectorAll('.guide-row button')].find(b=>b.textContent.trim()==='朗读');
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;await act(async()=>speak.click());
  assert.equal(spoken[0].text,'问题。原文问题');
  await act(async()=>spoken[0].onend());assert.equal(spoken[1].text,'证据。原文依据');
  await act(async()=>{f.tools.closePanels()});
  assert.ok(cancelled);assert.equal(spoken[1].onend,null);
 }finally{delete globalThis.IS_REACT_ACT_ENVIRONMENT;f.tools.dispose();delete window.speechSynthesis;delete window.SpeechSynthesisUtterance}
});
await test('guided playback pauses for a draft, resumes, changes speed and stops when the PDF is suspended',async()=>{
 const spoken=[];
 window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}};
 const speech=window.speechSynthesis={
  getVoices:()=>[{localService:true,lang:'zh-Hans'}],speak:u=>spoken.push(u),cancel(){},
  pause(){this.paused=true},resume(){this.paused=false}
 };
 const f=await fixture();
 try{
  f.tools.aiButton.disabled=false;f.tools.aiButton.click();
  f.options.assist=async()=>({result:'问题｜问题 [S1]\n证据｜依据 [S1]'});
  f.options.noteAction=()=>document.createElement('button');
  f.button('生成分步讲解').click();await tick();
  f.button('专注讲解').click();
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const click=label=>act(async()=>f.button(label).click());
  await click('朗读');
  assert.equal(spoken[0].rate,1);
  await click('记录这一步');
  assert.equal(speech.paused,true);
  await click('继续朗读');
  assert.equal(speech.paused,false);
  assert.equal(spoken.length,1);
  await click('播放速度 1 倍');
  assert.equal(spoken[1].rate,1.25);
  assert.equal(spoken[0].onend,null);
  await act(async()=>f.tools.suspend());
  assert.equal(spoken[1].onend,null);
  assert.equal(f.work.querySelector('.is-presenting'),null);
  assert.ok(f.button('朗读'));
 }finally{delete globalThis.IS_REACT_ACT_ENVIRONMENT;f.tools.dispose();delete window.speechSynthesis;delete window.SpeechSynthesisUtterance}
});
await test('no offline voice uses timed captions and never sends text to a network voice',async()=>{
 const f=await fixture();
 let spoken=false;
 window.SpeechSynthesisUtterance=class {};
 window.speechSynthesis={getVoices:()=>[{localService:false,lang:'zh-CN'}],speak(){spoken=true}};
 try{
  f.tools.aiButton.disabled=false;f.tools.aiButton.click();
  f.options.assist=async()=>({result:'问题｜原文 [S1]\n第二步｜依据 [S1]'});
  f.button('生成分步讲解').click();await tick();
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  await act(async()=>f.button('朗读').click());
  assert.ok(f.button('暂停播放字幕'));
  assert.equal(spoken,false);
  await act(async()=>f.button('暂停播放字幕').click());
  assert.ok(f.button('继续播放字幕'));
  await act(async()=>f.tools.closePanels());
  assert.equal(f.button('继续播放字幕'),null);
 }finally{delete globalThis.IS_REACT_ACT_ENVIRONMENT;f.tools.dispose();delete window.speechSynthesis;delete window.SpeechSynthesisUtterance}
});
await test('scoped quick note retains its original anchor and does not activate the block editor on mousedown',async()=>{
 const {createMarkdownViewController}=await import('../../ui/features/notes/markdownView.js');
 const f=await fixture(),saved=[],opened=[];
 f.options.noteAction=body=>{
  const button=document.createElement('button');
  button.onclick=()=>saved.push(body);
  return button;
 };
 f.options.assist=async()=>({result:'问题｜原文 [S1]\n第二步｜依据 [S1]'});
 f.button('生成分步讲解').click();await tick();
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 await act(async()=>f.button('记录这一步').click());
 const input=f.button('本步笔记');
 await act(async()=>{input.value='我的想法';input.dispatchEvent(new window.Event('input',{bubbles:true}))});
 await act(async()=>input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true})));
 assert.equal(saved.length,1);
 assert.match(saved[0],/我的想法/);
 assert.doesNotMatch(saved[0],/第二步/);
 const markdown=createMarkdownViewController({
  el:tag=>document.createElement(tag),append:(parent,...nodes)=>parent.append(...nodes),
  findReaderAttachment:id=>({id}),previewAttachment:(file,anchor)=>opened.push([file,anchor])
 });
 const block=document.createElement('div');
 block.onmousedown=()=>assert.fail('block editor intercepted source link');
 block.append(...markdown.noteInline(saved[0].split('\n').find(line=>line.startsWith('原文'))));
 const link=block.querySelector('a');
 link.dispatchEvent(new window.MouseEvent('mousedown',{bubbles:true}));
 link.click();
 assert.deepEqual(opened,[[{id:'file'},{page:1,indices:[0]}]]);
 delete globalThis.IS_REACT_ACT_ENVIRONMENT;f.tools.dispose();
});
await test('free form guide responses remain readable without fabricated anchors',async()=>{
 const f=await fixture();f.options.assist=async()=>({result:'原文证据不足'});
 f.button('生成分步讲解').click();await tick();
 assert.equal(f.work.querySelector('.reader-guide'),null);assert.match(f.result().textContent,/原文证据不足/);
 f.tools.dispose();
});
await test('reader question passes source segments and renders only valid citation links',async()=>{const f=await fixture();let payload,note;f.options.assist=async value=>{payload=value;return {result:'Answer [S1] and unknown [S99]'}};f.options.noteAction=body=>{note=body;return document.createElement('button')};await f.send();assert.deepEqual(payload,{operation:'ask',question:'Question',scope:'page',history:[],segments:[{id:'S1',text:'Original source',page:1}]});assert.equal(f.result().querySelectorAll('.reader-citation').length,1);assert.match(f.result().textContent,/\[S99\]/);assert.match(note,/> Original source/);assert.match(note,/knowhow-source:/);f.tools.dispose()});
await test('reader suppresses duplicate requests while generating',async()=>{const f=await fixture(),wait=deferred();let calls=0;f.options.assist=()=>{calls++;return wait.promise};await f.send();await f.send();assert.equal(calls,1);wait.resolve({result:'Answer'});await tick();f.tools.dispose()});
await test('page navigation aborts generation and ignores its late result',async()=>{const f=await fixture(),wait=deferred();let signal;f.options.assist=(_,s)=>{signal=s;return wait.promise};await f.send();f.tools.navigate();assert.equal(signal.aborted,true);wait.resolve({result:'Old answer'});await tick();assert.match(f.result().textContent,/已停止/);f.tools.dispose()});
await test('suspending a reader retains the preceding answer and marks the cancelled entry',async()=>{const f=await fixture();await f.send();const previous=f.result().textContent,wait=deferred();f.options.assist=()=>wait.promise;await f.send('Next question');f.tools.suspend();assert.match(f.result().textContent,/已停止/);assert.equal(f.work.querySelector('.reader-assist-result').textContent,previous);wait.resolve({result:'Late answer'});await tick();assert.match(f.result().textContent,/已停止/);assert.equal(f.work.querySelector('.reader-assist-result').textContent,previous);f.tools.dispose()});
await test('disposed reader retry cannot start another request',async()=>{const f=await fixture();let calls=0;f.options.assist=async()=>{calls++;throw Error('temporary error')};await f.send();const retry=f.button('重新发送本次阅读请求');assert.ok(retry);f.tools.dispose();retry.click();await tick();assert.equal(calls,1)});
await test('disposing reader removes selection event listeners',async()=>{const f=await fixture(),removed=[];const remove=f.stage.removeEventListener.bind(f.stage);f.stage.removeEventListener=(type,listener)=>{removed.push(type);remove(type,listener)};f.tools.dispose();assert.deepEqual(removed,['pointerup','keyup'])});

await test('reader preserves each answer and its original citation after navigation',async()=>{
 const f=await fixture();await f.send();f.tools.locate({page:2});f.tools.navigate();
 await f.tools.paintText({streamTextContent(){return {}},cleanup(){}},{},2);await f.send('Question on page two');
 const entries=f.work.querySelectorAll('.reader-assist-entry');assert.equal(entries.length,2);
 assert.match(entries[0].textContent,/第 1 页/);assert.match(entries[1].textContent,/第 2 页/);
 entries[0].querySelector('.reader-citation').click();assert.equal(f.currentPage(),1);
 entries[1].querySelector('.reader-citation').click();assert.equal(f.currentPage(),2);
 assert.ok(f.work.querySelector('.reader-assist-conversation').compareDocumentPosition(f.work.querySelector('.reader-assist-footer'))&4);
 f.tools.dispose();
});
await test('reader resize supports keyboard bounds and Escape closes only assistant',async()=>{
 const f=await fixture();f.tools.aiButton.click();const handle=f.button('调整阅读助手宽度');
 handle.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));await tick();assert.equal(handle.getAttribute('aria-valuenow'),'384');
 for(let i=0;i<20;i++){handle.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await tick();}assert.equal(handle.getAttribute('aria-valuenow'),'300');
 let propagated=false;f.work.addEventListener('keydown',()=>{propagated=true});
 const escape=new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});f.work.querySelector('textarea').dispatchEvent(escape);assert.equal(escape.defaultPrevented,true);
 assert.equal(f.work.querySelector('.reader-assist').hidden,true);assert.equal(propagated,false);f.tools.dispose();
});

const {createReaderModelController}=await import('../../ui/features/reader/model-controller.js');
function modelFixture(){const runtime={session:{expired:false,user:{id:'user'},epoch:1},sessionRequestCurrent:(epoch,owner)=>epoch===runtime.session.epoch&&owner===runtime.session.user.id,readProviderConfig:async()=>({secureStorage:true,providers:[{id:'provider',active:true,hasKey:true}]}),providerSnapshot:p=>({expectedProviderId:p.id})};return {runtime,model:createReaderModelController(runtime),signal:new AbortController().signal}}
await test('reader model does not submit after account changes during provider lookup',async()=>{const {runtime,model,signal}=modelFixture(),wait=deferred();let calls=0;runtime.readProviderConfig=()=>wait.promise;runtime.api=()=>{calls++};const response=model.requestReaderAssist('user',1,{},signal);runtime.session.epoch++;wait.resolve({secureStorage:true,providers:[{active:true,hasKey:true}]});await assert.rejects(response,/账号已变化/);assert.equal(calls,0)});
await test('evidence graph stages retain attachment and provider binding',async()=>{const {runtime,model,signal}=modelFixture(),requests=[];runtime.api=async(path,options)=>{requests.push([path,JSON.parse(options.body)]);return {result:{nodes:[]}}};const call=await model.openPapergraphModel('user',1,'attachment',signal);await call('extract',{text:'Source'});assert.deepEqual(requests,[['/api/reader/papergraph',{attachmentId:'attachment',stage:'extract',payload:{text:'Source'},expectedProviderId:'provider'}]]);runtime.session.epoch++;await assert.rejects(call('synthesize',{}),/账号已变化/);assert.equal(requests.length,1)});
await test('reader and evidence graph reject malformed model results',async()=>{const {runtime,model,signal}=modelFixture();runtime.api=async()=>({result:[]});await assert.rejects(model.requestReaderAssist('user',1,{},signal),/有效文本/);const call=await model.openPapergraphModel('user',1,'file',signal);await assert.rejects(call('extract',{}),/有效的证据图/)});

await test('reader keeps draft focus and disclosure state across generation updates',async()=>{
 const f=await fixture(),input=f.work.querySelector('textarea'),details=f.work.querySelector('.reader-assist details');details.open=true;input.focus();const wait=deferred();f.options.assist=()=>wait.promise;await f.send();input.value='Next question';input.dispatchEvent(new window.Event('input',{bubbles:true}));wait.resolve({result:'Current answer [S1]'});await tick();assert.equal(f.work.querySelector('textarea'),input);assert.equal(input.value,'Next question');assert.equal(document.activeElement,input);assert.equal(details.open,true);f.tools.dispose();
});
await test('reader waits for IME completion before enabling a question',async()=>{
 const f=await fixture(),input=f.work.querySelector('textarea');let calls=0;f.options.assist=async()=>{calls++;return {result:'完成'}};input.dispatchEvent(new window.Event('compositionstart',{bubbles:true}));input.value='研究问题';input.dispatchEvent(new window.Event('input',{bubbles:true}));await f.send();assert.equal(calls,0);input.dispatchEvent(new window.Event('compositionend',{bubbles:true}));await f.send();assert.equal(calls,1);f.tools.dispose();
});
await test('reader cancel permits new question while ignoring the preceding answer',async()=>{
 const f=await fixture(),old=deferred(),next=deferred();let calls=0;f.options.assist=()=>++calls===1?old.promise:next.promise;await f.send();f.button('取消本次阅读请求').click();await f.send('Try again');old.resolve({result:'Old result'});await tick();assert.match(f.result().textContent,/处理中/);next.resolve({result:'New result [S1]'});await tick();assert.match(f.result().textContent,/New result/);assert.doesNotMatch(f.result().textContent,/Old result/);f.tools.dispose();
});
await test('reader translation preserves selected language, original source and safe text',async()=>{
 const f=await fixture(),language=f.work.querySelector('[aria-label="译文语言"]');let payload,note;f.options.noteAction=body=>{note=body;return document.createElement('button')};f.options.assist=async value=>{payload=value;return {result:'<img src=x> translation'}};language.value='en';language.dispatchEvent(new window.Event('change',{bubbles:true}));f.button('显示本页双语').click();await tick();assert.equal(payload.operation,'translate');assert.equal(payload.targetLanguage,'en');assert.equal(f.result().querySelector('img'),null);assert.match(f.result().querySelector('.reader-bilingual').textContent,/Original source/);assert.match(note,/knowhow-source:/);assert.equal(language.value,'en');f.tools.dispose();
});
await test('reader retries the failed payload even if draft input changes',async()=>{
 const f=await fixture(),payloads=[];f.options.assist=async value=>{payloads.push(value);if(payloads.length===1)throw Error('try again');return {result:'Recovered'}};await f.send();const input=f.work.querySelector('textarea');input.value='Another';input.dispatchEvent(new window.Event('input',{bubbles:true}));f.button('重新发送本次阅读请求').click();await tick();assert.equal(payloads[1].question,'Question');assert.match(f.result().textContent,/Recovered/);f.tools.dispose();
});
await test('reader abort removes assistant roots and stops late model results',async()=>{
 const f=await fixture(),wait=deferred();let signal;f.options.assist=(_,value)=>{signal=value;return wait.promise};await f.send();f.resource.controller.abort();assert.equal(signal.aborted,true);assert.equal(f.work.querySelector('.reader-assist').childNodes.length,0);wait.resolve({result:'Late'});await tick();assert.equal(f.work.querySelector('.reader-assist').childNodes.length,0);f.tools.dispose();
});
await test('reader detachment aborts work without waiting for the model',async()=>{
 const f=await fixture(),wait=deferred();let signal;f.options.assist=(_,value)=>{signal=value;return wait.promise};await f.send();f.work.remove();await tick();assert.equal(signal.aborted,true);wait.resolve({result:'Late'});await tick();assert.equal(f.work.querySelector('.reader-assist').childNodes.length,0);f.tools.dispose();
});

const pdfItem=(str,x=0,y=0)=>({str,transform:[10,0,0,10,x,y],width:Math.max(1,str.length)*5,hasEOL:true});
async function navigationFixture(overrides={}){const pdf={numPages:2,getPageLabels:async()=>['i','1'],getOutline:async()=>[],getPage:async n=>({getTextContent:async()=>({items:[pdfItem(n===1?'Alpha 中文 <img>':'Beta alpha')]})}),...overrides};const f=await fixture(pdf),counter=document.createElement('span');f.tools.start(counter);await tick();const input=f.work.querySelector('[aria-label="搜索 PDF 文本"]');return {...f,input,counter,search:async value=>{input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}));input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await tick()},hits:()=>[...f.work.querySelectorAll('.reader-hit-list button')]}}
await test('PDF search keeps focus and renders safe highlighted results with page labels',async()=>{
 const f=await navigationFixture();f.input.focus();await f.search('alpha');assert.equal(f.hits().length,2);assert.equal(f.hits()[0].querySelector('mark').textContent,'alpha');assert.match(f.hits()[0].textContent,/i（第 1 页）/);assert.equal(f.work.querySelector('.reader-hit-list img'),null);assert.equal(document.activeElement,f.input);const first=f.hits()[0];f.button('下一个搜索结果').click();assert.equal(f.hits()[0],first);assert.equal(first.getAttribute('aria-current'),'true');f.button('下一个搜索结果').click();assert.equal(f.currentPage(),2);f.button('下一个搜索结果').click();assert.equal(f.currentPage(),1);f.tools.dispose();
});
await test('PDF search does not run while IME is composing',async()=>{
 let reads=0;const f=await navigationFixture({getPage:async()=>{reads++;return {getTextContent:async()=>({items:[pdfItem('中文')]})}}});f.input.dispatchEvent(new window.Event('compositionstart',{bubbles:true}));await f.search('中文');await new Promise(r=>setTimeout(r,240));assert.equal(reads,0);f.input.dispatchEvent(new window.Event('compositionend',{bubbles:true}));f.input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await tick();assert.equal(f.hits().length,2);f.tools.dispose();
});
await test('PDF search ignores an old query response and clears results immediately on new input',async()=>{
 const old=deferred();let reads=0;const f=await navigationFixture({numPages:1,getPage:async()=>({getTextContent:()=>++reads===1?old.promise:Promise.resolve({items:[pdfItem('beta')]})})});await f.search('alpha');await f.search('beta');assert.equal(f.hits().length,1);old.resolve({items:[pdfItem('alpha')]});await tick();assert.equal(f.hits().length,1);assert.equal(f.hits()[0].querySelector('mark').textContent,'beta');f.input.value='';f.input.dispatchEvent(new window.Event('input',{bubbles:true}));assert.equal(f.hits().length,0);assert.equal(f.button('下一个搜索结果').disabled,true);f.tools.dispose();
});
await test('PDF search keeps column boundaries and supports normalized text',async()=>{
 const f=await navigationFixture({numPages:1,getPage:async()=>({getTextContent:async()=>({items:[{...pdfItem('Alpha',0),hasEOL:false},pdfItem('Beta',500),pdfItem('ＡＢＣ',0,30)]})})});await f.search('alpha beta');assert.equal(f.hits().length,0);await f.search('abc');assert.equal(f.hits().length,1);assert.equal(f.hits()[0].querySelector('mark').textContent,'abc');f.tools.dispose();
});
await test('PDF search reports unreadable pages and caps visible hits',async()=>{
 const f=await navigationFixture({numPages:7,getPage:async n=>{if(n===1)throw Error('unreadable');return {getTextContent:async()=>({items:[pdfItem(Array(40).fill('hit').join(' '))]})}}});await f.search('hit');assert.equal(f.hits().length,160);assert.match(f.work.querySelector('.reader-index [role=status]').textContent,/160\+ 处 · 1 页无法读取/);f.tools.dispose();
});
await test('PDF outline ignores an earlier destination after a newer click',async()=>{
 const old=deferred();const f=await navigationFixture({getOutline:async()=>[{title:'First <img>',dest:'slow'},{title:'Second',dest:[1]}],getDestination:()=>old.promise});assert.equal(f.work.querySelector('.reader-outline img'),null);f.button('跳转 First <img>').click();f.button('跳转 Second').click();assert.equal(f.currentPage(),2);old.resolve([0]);await tick();assert.equal(f.currentPage(),2);f.tools.dispose();
});
await test('PDF outline limits oversized nesting and late results cannot recreate a closed panel',async()=>{
 const f=await navigationFixture({getOutline:async()=>Array.from({length:450},(_,i)=>({title:'Entry '+i,dest:[0]}))});assert.equal(f.work.querySelectorAll('.reader-outline-entry').length,400);const delayed=deferred();f.resource.pdf.getOutline=()=>delayed.promise;f.tools.start(f.counter);f.tools.dispose();delayed.resolve([{title:'Late',dest:[0]}]);await tick();assert.equal(f.work.querySelector('.reader-index').childNodes.length,0);
});

}finally{document.body.replaceChildren();await tick();await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
