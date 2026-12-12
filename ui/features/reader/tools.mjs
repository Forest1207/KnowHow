import {readerIcon} from './icons.mjs';
import {collectPaperContext} from './paper-context.mjs';
import {guideLocation,guideSteps} from './Guide.jsx';
import {createReaderNavigation} from './Navigation.jsx';
import {createReaderAssistant} from './Assistant.jsx';
import {node,button} from './dom.mjs';
import {quoteSpanIndices} from '../../pdf-quote.mjs';
export function readerTools({work,stage,textLayer,marks,resource,attachment,options,go,currentPage}){
 const index=node('aside',undefined,'reader-index'),aid=node('aside',undefined,'reader-assist');
 index.hidden=aid.hidden=true;work.prepend(index);work.append(aid);
 const indexButton=button('','目录和全文搜索',()=>toggle(index,indexButton));
 const aiButton=button('','选文翻译和问答',()=>{capture();toggle(aid,aiButton)});
 for(const [control,icon,label] of [[indexButton,'navigation','导航'],[aiButton,'ask','阅读助手']]){
  control.append(readerIcon(icon));
  control.title=label;
  control.className='reader-icon-control';
  control.disabled=true;
  control.setAttribute('aria-expanded','false');
 }
 function stopReading(){aid.dispatchEvent(new window.Event('reader-stop'))}
 let presentation=null;
 function present(model){
  presentation=model;
  work.classList.toggle('reader-presenting',!!model);
  updateControls();
 }
 function stopPresentation(){
  stopReading();
  if(presentation)present(null);
 }
 function toggle(panel,trigger){stopPresentation();const other=panel===index?aid:index;if(!panel.hidden){panel.hidden=true}else{if(!other.hidden){other.hidden=true;(other===index?indexButton:aiButton).setAttribute('aria-expanded','false')}panel.hidden=false}trigger.setAttribute('aria-expanded',String(!panel.hidden))}
 let disposed=false,scan=0,inputTimer=0,labels=null,layer=null,layerNonce=0,painted=null,selection=null,anchor=null,anchorJump=false,job=null;
 const pageLabel=n=>labels?.[n-1]&&labels[n-1]!==String(n)?labels[n-1]+'（第 '+n+' 页）':'第 '+n+' 页';
 const pageCount=n=>((labels?.[n-1]&&labels[n-1]!==String(n))?labels[n-1]+' ':'')+'/ '+resource.pdf.numPages;
 const normalized=t=>String(t).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
 let searchQuery='',searchComposing=false,searchStatus='',outlineItems=[],outlineStatus='',outlineSeq=0,outlineLoad=0;
 const question={value:'',composing:false},language={value:'zh'},excerptNotes=new Map();
 let fullPaper=true;
 const multi=()=>resource.pdf?.numPages>1;
 const scope=()=>fullPaper&&multi()?'document':'page';
 let follow=null;const entries=[];let entrySequence=0;let selectionMessage='';
 function saveExcerptNote(){if(!selection||!options.noteAction)return;const target=sourceTarget(selection);const body='# '+(attachment.name||attachment.filename||'PDF 摘录')+'\n\n'+selection.text.split('\n').map(l=>'> '+l).join('\n')+'\n\n[第 '+selection.page+' 页]('+target+')';let action=excerptNotes.get(body);if(!action){action=options.noteAction(body);excerptNotes.set(body,action)}if(!entries.some(entry=>entry.model?.note===action)){entries.push({id:++entrySequence,title:'摘录笔记',page:selection.page,model:{kind:'note',note:action}});updateControls()}if(!action.disabled&&action.dataset.noteSaved!=='true')action.click()}
 let hits=[],hitIndex=-1,notedSearch='',pageCache=new Map();
 const sessionSignal=resource.controller.signal;
 const waiting=()=>disposed||sessionSignal.aborted||!work.isConnected;
 const navigation=createReaderNavigation(index,{input:searchInput,composition:(value,text)=>{searchComposing=value;searchInput(text??searchQuery)},enter:shift=>{if(searchComposing)return;if(normalized(searchQuery)===notedSearch&&hits.length)jump(shift?-1:1);else{clearTimeout(inputTimer);void find(++scan)}},jump,choose:(i,hit)=>{if(hits[i]===hit)choose(i)},outline:openOutline,pageLabel},()=>!waiting());
 function renderNavigation(){if(!disposed)navigation.paint({query:searchQuery,composing:searchComposing,status:searchStatus,hits,hitIndex,outline:outlineItems,outlineStatus})}
 function searchInput(value){searchQuery=value;clearTimeout(inputTimer);const seq=++scan;hits=[];hitIndex=-1;searchStatus='';if(anchor?.searchRanges){anchor=null;anchorJump=false;drawMarks()}renderNavigation();if(!searchComposing&&normalized(value))inputTimer=setTimeout(()=>void find(seq),220)}
 renderNavigation();
 const assistant=createReaderAssistant(aid,{
  present,
  toggleScope:()=>{if(!job){fullPaper=!fullPaper;updateControls()}},
  close:()=>{if(presentation){stopPresentation();return}if(!aid.hidden)toggle(aid,aiButton);aiButton.focus()},clear:()=>{setSelection(null);selectButton.hidden=true},
  copy:()=>copyText(selection?.text),quote:()=>{if(selection)void copyText('“'+selection.text+'”\n'+(attachment.name||attachment.filename||'PDF')+' · '+pageLabel(selection.page))},
  evidence:()=>{if(selection&&selection.text.length<=2000)options.saveExcerpt?.({...selection})},note:saveExcerptNote,
  question:value=>{question.value=value;updateControls()},composition:value=>{question.composing=value;updateControls()},language:value=>{language.value=value;updateControls()},
  guide:()=>{stopReading();void askText(true)},
  noteStep:(step,thought)=>{
   const title=[attachment.name||attachment.filename||'PDF',pageLabel(step.sources[0].page),step.title].join(' · ');
   const explanation=linkCitations(step.text,step.sources);
   return keepAnswer(title,thought.trim()?thought.trim()+'\n\n## 讲解\n\n'+explanation:explanation,step.unanchored?[]:step.sources);
  },
  follow:step=>{stopPresentation();follow=step;updateControls();aid.querySelector('.reader-chat-composer textarea')?.focus()},
  resetFollow:()=>{follow=null;updateControls()},
  ask:()=>void askText(),translate:all=>void translateText(all),cancel:suspend,locate,pageLabel,resultCurrent:model=>entries.some(entry=>entry.model===model)
 },()=>!waiting());
 function setResult(model){if(job)job.entry.model=model;updateControls()}
 async function copyText(t){if(!t)return;const original=selection;try{await navigator.clipboard.writeText(t);if(!waiting()&&selection===original){selectionMessage='已复制';updateControls()}}catch{if(!waiting()&&selection===original){selectionMessage='无法复制，请使用系统复制';updateControls()}}}
 function setSelection(value){follow=null;selection=value;selectionMessage=value?value.text:'';if(value?.text.length>18000)selectionMessage+=' · 翻译或问答请缩短选文';updateControls()}
 function updateControls(){if(disposed)return;const hasText=painted?.page===currentPage()&&painted.spans?.length,supportedSelection=selection&&selection.text.length<=18000;assistant.paint({question,language,follow,presentation,scope:scope(),multi:multi(),busy:!!job,entries:[...entries],selectionMessage,page:currentPage(),sourceLabel:selection?pageLabel(selection.page)+' · 选文':'',controls:{guide:!!options.assist&&!!(selection?supportedSelection:hasText)&&!job,tooLong:selection?.text.length>2000,selection:!!selection,note:!!selection&&!!options.noteAction,evidence:!!selection&&selection.text.length<=2000&&!!options.saveExcerpt,translate:!!options.assist&&!!supportedSelection&&!job,bilingual:!!options.assist&&!!hasText&&!job,ask:!!options.assist&&!!(follow||(selection?supportedSelection:hasText||scope()==='document'))&&!!question.value.trim()&&!job&&!question.composing}})}
 updateControls();
 const selectButton=node('div',undefined,'reader-selection-button');selectButton.setAttribute('role','toolbar');selectButton.setAttribute('aria-label','选文操作');
 for(const [title,action] of [['解释',()=>{question.value='解释选中原文';void askText()}],['翻译',()=>void translateText(false)],['摘录',()=>{const details=aid.querySelector('[data-excerpts]');details.open=true;details.querySelector('button')?.focus()}]])selectButton.append(button(title,title+'选中原文',()=>{if(aid.hidden)toggle(aid,aiButton);else if(presentation)stopPresentation();action()}));
 selectButton.hidden=true;work.append(selectButton);
 function capture(){
  if(waiting()||!painted||painted.page!==currentPage())return;
  const active=document.getSelection?.();if(!active||!active.rangeCount||active.isCollapsed||!textLayer.contains(active.anchorNode)||!textLayer.contains(active.focusNode))return;
  const range=active.getRangeAt(0),text=active.toString().trim();if(!text||text.length>24000)return;
  const base=marks.getBoundingClientRect(),vp=painted.viewport;
  const rects=[...range.getClientRects()].slice(0,100).filter(r=>r.width>0&&r.height>0).map(r=>[...vp.convertToPdfPoint(r.left-base.left,r.top-base.top),...vp.convertToPdfPoint(r.right-base.left,r.bottom-base.top)]);
  setSelection({page:painted.page,text,rects});selectButton.hidden=false;
  const box=range.getBoundingClientRect(),bounds=work.getBoundingClientRect();selectButton.style.left=Math.max(8,Math.min(box.left-bounds.left,work.clientWidth-200))+'px';selectButton.style.top=Math.max(8,Math.min(box.bottom-bounds.top+8,work.clientHeight-48))+'px';
 }
 const captureAfterPointer=()=>queueMicrotask(capture);
 stage.addEventListener('pointerup',captureAfterPointer);stage.addEventListener('keyup',capture);
 function clearLayer(){++layerNonce;layer?.cancel();layer=null;painted=null;textLayer.replaceChildren();marks.replaceChildren();selectButton.hidden=true;updateControls()}
 function suspend(){stopPresentation();if(job){const old=job;job=null;old.controller.abort();old.entry.model={kind:'stopped'};updateControls()}}
 function navigate(){++outlineSeq;if(anchor?.page!==currentPage())anchorJump=false;clearLayer();suspend();setSelection(null)}
 async function paintText(page,viewport,n){
  if(waiting()||n!==currentPage())return;const nonce=layerNonce;
  try{
   const local=new resource.lib.TextLayer({textContentSource:page.streamTextContent({includeMarkedContent:true}),container:textLayer,viewport});
   layer=local;await local.render();
   if(waiting()||nonce!==layerNonce||n!==currentPage())return;
   painted={page:n,viewport,spans:local.textDivs,strings:local.textContentItemsStr};
   drawMarks(anchorJump||!!presentation);updateControls();
  }catch{if(!waiting()&&nonce===layerNonce){textLayer.replaceChildren();marks.replaceChildren();updateControls()}}
  finally{try{page.cleanup()}catch{}}
 }
 function markRect(x,y,w,h,first=false){if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return null;const box=node('div',undefined,'reader-mark'+(anchor?.searchRanges?' reader-search-mark':'')+(first?' is-primary':''));Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});marks.append(box);return box}
 function drawMarks(scroll=false){
  marks.replaceChildren();if(!painted||!anchor||anchor.page!==painted.page)return;const base=marks.getBoundingClientRect();if(!base.width||!base.height)return;
  if(anchor.quote&&!anchor.indices)anchor={...anchor,indices:quoteSpanIndices(painted.strings,anchor.quote)};
  let first=null;
  if(anchor.rects?.length){for(const [a,b,c,d] of anchor.rects){const [x1,y1]=painted.viewport.convertToViewportPoint(a,b),[x2,y2]=painted.viewport.convertToViewportPoint(c,d);const box=markRect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1),!first);first||=box}}
  else if(Array.isArray(anchor.indices)){for(const i of anchor.indices){
   const span=painted.spans[i],match=anchor.searchRanges?.find(hit=>hit.index===i);if(!span)continue;
   let rects=[];
   if(match&&span.textContent===match.text&&span.firstChild?.nodeType===3&&span.firstChild.length===match.text.length){const range=document.createRange();range.setStart(span.firstChild,match.start);range.setEnd(span.firstChild,match.end);rects=[...range.getClientRects()].filter(r=>r.width&&r.height)}
   if(!rects.length)rects=[span.getBoundingClientRect()];
   for(const r of rects){const box=markRect(r.left-base.left,r.top-base.top,r.width,r.height,!first);first||=box}
  }}
  if(scroll&&first){anchorJump=false;const r=first.getBoundingClientRect(),s=stage.getBoundingClientRect();stage.scrollTop+=r.top-s.top-stage.clientHeight/3;stage.scrollLeft+=r.left-s.left-stage.clientWidth/4}
 }
 function locate(value){++outlineSeq;anchor=value;anchorJump=true;if(currentPage()!==value.page)go(value.page);else drawMarks(true)}
 function renderHits(){renderNavigation()}
 function choose(i){if(waiting()||!hits.length)return;hitIndex=(i+hits.length)%hits.length;locate(hits[hitIndex]);renderHits()}
 function jump(delta){choose(hitIndex<0?(delta<0?hits.length-1:0):hitIndex+delta)}
 async function pageData(n){
  if(pageCache.has(n))return pageCache.get(n);const page=await resource.pdf.getPage(n),content=await page.getTextContent();
  const items=content.items.filter(item=>typeof item.str==='string');
  if(!waiting()&&pageCache.size<60&&items.length<3000)pageCache.set(n,items);return items;
 }
 function pdfSearchOffsets(original,folded){
  const map=[];let start=0,pending=null;
  for(const part of original.match(/\P{M}\p{M}*|\p{M}+/gu)||[]){
   const end=start+part.length;
   for(const ch of part.normalize('NFKC').toLowerCase()){
    if(/\s/u.test(ch)){if(map.length)pending=pending?[pending[0],end]:[start,end];continue}
    if(pending){map.push(pending);pending=null}
    for(let n=ch.length;n>0;n--)map.push([start,end]);
   }
   start=end;
  }
  return map.length===folded.length?map:null;
 }
 function matching(items,key,page){
  const found=[];let flat='',mapping=[],runs=[],prev=null;
  function flush(){
   for(let i=0;(i=flat.indexOf(key,i))>=0&&found.length<36;i+=Math.max(1,key.length)){
    const indices=[...new Set(mapping.slice(i,i+key.length).filter(Number.isInteger))];
    if(indices.length){const previewStart=Math.max(0,i-22),searchRanges=[];
     for(const run of runs){const start=Math.max(0,i-run.start),end=Math.min(run.value.length,i+key.length-run.start);if(start>=end)continue;const offsets=pdfSearchOffsets(run.text,run.value);if(offsets)searchRanges.push({index:run.index,text:run.text,start:offsets[start][0],end:offsets[end-1][1]})}
     found.push({page,indices,searchRanges,preview:flat.slice(previewStart,i+key.length+48),previewOffset:i-previewStart,previewLength:key.length});
    }
   }
   flat='';mapping=[];runs=[];
  }
  for(const [index,item] of items.entries()){
   const [a,b,,,x,y]=item.transform||[],sameLine=prev&&Math.abs(y-prev.y)<=Math.max(2,Math.abs(a||b||2)*.45);
   // Never match across a column gap or across lines of uncertain reading order.
   if(prev&&(!sameLine||x<prev.x-2||x>prev.end+Math.max(12,Math.abs(a||b||0)*1.2)))flush();
   const v=normalized(item.str);if(v){if(flat){flat+=' ';mapping.push(index)}runs.push({index,start:flat.length,value:v,text:item.str});flat+=v;for(let z=0;z<v.length;z++)mapping.push(index)}
   prev={x,y,end:x+(item.width||0)};if(item.hasEOL)flush();
  }
  flush();return found;
 }
 async function find(seq){
  if(waiting()||seq!==scan||searchComposing)return;hits=[];hitIndex=-1;anchor=null;anchorJump=false;drawMarks();
  const key=normalized(searchQuery).slice(0,180);notedSearch=key;if(!key){searchStatus='';renderNavigation();return}
  searchStatus='搜索中…';renderNavigation();let missing=0,capped=false;const pdf=resource.pdf,found=[];
  for(let n=1;n<=pdf.numPages;n++){
   if(waiting()||seq!==scan)return;
   try{const items=await pageData(n);if(waiting()||seq!==scan)return;found.push(...matching(items,key,n));if(found.length>=160){found.length=160;capped=true;break}}
   catch{if(waiting()||seq!==scan)return;missing++}
   if(n%12===0){searchStatus='已查 '+n+' / '+pdf.numPages+' 页';renderNavigation();await new Promise(resolve=>setTimeout(resolve,0))}
  }
  if(waiting()||seq!==scan)return;hits=found;searchStatus=hits.length+(capped?'+':'')+' 处'+(missing?' · '+missing+' 页无法读取':'');renderNavigation();
 }
 function prepareOutline(entries){let budget=400;const visit=(items,depth=0,path='')=>{if(depth>7||!Array.isArray(items))return [];const rows=[];for(const [i,entry] of items.entries()){if(budget--<=0)break;const key=path+':'+i;rows.push({key,title:String(entry.title||'未命名小节'),dest:entry.dest,items:visit(entry.items,depth+1,key)})}return rows};return visit(entries)}
 async function openOutline(entry){
  const seq=++outlineSeq;try{const pdf=resource.pdf,dest=typeof entry.dest==='string'?await pdf.getDestination(entry.dest):entry.dest;if(waiting()||seq!==outlineSeq||!Array.isArray(dest))return;const n=Number.isInteger(dest[0])?dest[0]:await pdf.getPageIndex(dest[0]);if(!waiting()&&seq===outlineSeq&&Number.isInteger(n)&&n>=0&&n<pdf.numPages){anchor=null;anchorJump=false;go(n+1);stage.scrollTop=0}}catch{}
 }
 function start(pageCounter){
  if(waiting())return;indexButton.disabled=aiButton.disabled=false;
  const pdf=resource.pdf,seq=++outlineLoad;
  void pdf.getPageLabels().then(values=>{if(waiting()||seq!==outlineLoad||!Array.isArray(values))return;labels=values;pageCounter.textContent=pageCount(currentPage());renderNavigation()}).catch(()=>{});
  void pdf.getOutline().then(entries=>{if(waiting()||seq!==outlineLoad)return;outlineItems=prepareOutline(entries);outlineStatus=outlineItems.length?'':'没有内嵌目录';renderNavigation()}).catch(()=>{if(!waiting()&&seq===outlineLoad){outlineItems=[];outlineStatus='无法读取目录';renderNavigation()}});
 }
 function spansForPage(guide=false){
  const segments=[];
  if(!painted||painted.page!==currentPage())return {segments,partial:false};
  const strings=painted.strings;let group=[],parts=[],len=0,total=0,partial=false;
  // A line break inside a paragraph is not a new source. Prefer the gap between PDF text blocks.
  const size=guide?strings.reduce((n,text)=>n+(text?.trim().length||0)+1,0):0;
  const target=guide?Math.max(160,Math.ceil(Math.min(17500,size)/16)):1350;
  function startsPassage(index){
   if(!guide)return len>=target;
   if(len>=target*1.5)return true;
   if(len<target*.75)return false;
   const before=painted.spans[group.at(-1)]?.getBoundingClientRect();
   const next=painted.spans[index]?.getBoundingClientRect();
   if(before?.height&&next?.height&&(next.top-before.bottom>before.height*.9||next.bottom<before.top))return true;
   return len>=target&&/[。！？.!?]["'”’）)]?$/.test(parts.at(-1));
  }
  function flush(){if(!group.length)return;segments.push({id:'S'+(segments.length+1),text:parts.join(' '),page:painted.page,indices:group});group=[];parts=[];len=0}
  for(let i=0;i<strings.length;i++){
   const t=String(strings[i]||'').trim();if(!t)continue;
   for(let cursor=0;cursor<t.length;){
    if(total>=17500||segments.length>=24){partial=true;break}
    if(startsPassage(i))flush();
    if(segments.length>=24){partial=true;break}
    const limit=Math.min(t.length-cursor,17500-total,1500-len-(parts.length?1:0));
    if(limit<=0){flush();continue}
    parts.push(t.slice(cursor,cursor+limit));group.push(i);len+=limit+1;total+=limit+1;cursor+=limit;
   }
   if(partial)break;
  }
  flush();return {segments,partial};
 }
 const excerpt=()=>selection&&selection.text.length<=18000?[{id:'S1',text:selection.text,page:selection.page,rects:selection.rects}]:[];
 async function request(payload,source,show,title,page=currentPage()){
  if(waiting()||!options.assist||job)return;
  const controller=new AbortController(),entry={id:++entrySequence,title:title||payload.question||'翻译原文',page,model:null};
  const id={controller,entry};
  entries.push(entry);job=id;setResult({kind:'loading'});
  const active=()=>!waiting()&&job===id;
  try{
   const data=typeof source==='function'?await source(controller.signal,(n,count)=>{
    if(active()&&n%10===0&&n<count)setResult({kind:'loading',progress:'读取文档 '+n+' / '+count});
   }):source;
   if(!active())return;
   const {segments,partial}=data;
   if(!segments.length)throw Error('未读到可用文字，扫描件需要先做 OCR。');
   if(entry.model.progress)setResult({kind:'loading'});
   const reply=await options.assist({...payload,segments:segments.map(({id,text,page})=>({id,text,page}))},controller.signal);
   if(!active())return;
   const out=typeof reply?.result==='string'?reply.result.trim():'';
   if(!out)throw Error('模型没有返回正文');
   show(out,segments,partial);
  }catch(error){
   if(active())setResult({kind:'error',message:error.message||'请求未完成',retry:()=>request(payload,source,show,title,page)});
  }finally{if(job===id){job=null;updateControls()}}
 }
 function sourceTarget(source){
  const anchor={id:attachment.id,page:source.page,...(source.rects?{rects:source.rects}:{indices:source.indices})};
  return 'knowhow-source:'+encodeURIComponent(JSON.stringify(anchor)).replace(/[()]/g,c=>'%'+c.charCodeAt(0).toString(16));
 }
 function linkCitations(text,sources){
  return text.replace(/\[(S\d+)\]/g,(label,id)=>{
   const source=sources.find(s=>s.id===id);
   return source?'[第 '+source.page+' 页'+(sources.length>1?' · '+id:'')+']('+sourceTarget(source)+')':label;
  });
 }
 function keepAnswer(title,out,sources){
  if(!options.noteAction)return;
  const sections=sources.map(s=>{
   const target=sourceTarget(s);
   return '['+s.id+' · 第 '+s.page+' 页]('+target+')\n\n'+s.text.split('\n').map(line=>'> '+line).join('\n');
  });
  const body=['# '+title,out,...(sections.length?['## '+(attachment.name||attachment.filename||'来源文档'),...sections]:[])].join('\n\n');
  return options.noteAction(body);
 }
 async function translateText(all){
  const {segments:parts,partial}=all?spansForPage():{segments:excerpt(),partial:false};if(!parts.length)return;
  const text=parts.map(s=>s.text).join('\n\n').slice(0,18000),location={...parts[0],indices:all?parts.flatMap(s=>s.indices):parts[0].indices};
  await request({operation:'translate',targetLanguage:language.value},{segments:[{id:'S1',text,page:location.page}]},out=>{
   setResult({kind:'translation',location,partial,all,text,out,note:keepAnswer('译文',out,[{...location,id:'S1',text}])});
  });
 }
 function previousTurns(range,key){
  const history=[];let remaining=24000;
  for(let i=entries.length-1;i>=0&&history.length<12;i--){
   const m=entries[i].model;
   if(m?.kind!=='answer'||m.scope!==range||m.key!==key)continue;
   const budget=remaining-m.question.length;
   if(budget<1)break;
   const answer=m.out.slice(0,budget);
   history.unshift({question:m.question,answer});remaining=budget-answer.length;
  }
  return history;
 }
 async function askText(guide=false){
  const q=guide?(selection?'讲解选文':'讲解本页'):question.value.trim();
  if(!q||question.composing||job||waiting())return;
  const context=guide?null:follow,page=currentPage();
  const range=context?'step':selection?'selection':guide?'page':scope();
  const key=context||selection||(range==='page'?page:'document');
  const history=guide?[]:previousTurns(range,key);
  if(context&&!history.length)history.push({question:context.title.slice(0,2000),answer:context.text.slice(0,21000)});
  const preferredPages=range==='document'?entries.findLast(e=>e.model?.scope==='document')?.model.citedPages:[];
  const source=range==='document'
   ?(signal,onProgress)=>collectPaperContext({pageCount:resource.pdf.numPages,pageData,currentPage:page,question:q,history,signal,onProgress,preferredPages})
   :context?{segments:context.sources}:selection?{segments:excerpt()}:spansForPage(guide);
  const title=guide?(selection?'选文讲解':'本页讲解'):q;
  if(!guide){follow=null;question.value=''}
  await request({operation:'ask',question:q,scope:range,history},source,(out,segments,partial)=>{
   const cited=new Set([...out.matchAll(/\[(S[1-9]\d{0,2})\]/g)].map(m=>m[1]));
   const valid=segments.filter(s=>cited.has(s.id));
   const citedPages=[...new Set(valid.map(s=>s.page))];
   const steps=guide?guideSteps(out,segments):null;
   const noteTitle=guide?[attachment.name||attachment.filename||'PDF',pageLabel(segments[0].page),title].join(' · '):title;
   const noteBody=steps?steps.map((step,i)=>'## '+(i+1)+'. '+step.title+'\n\n'+linkCitations(step.text,step.sources)).join('\n\n'):out;
   if(steps&&!aid.hidden)locate(guideLocation(steps[0]));
   setResult({kind:'answer',steps,out,question:q,scope:range,key,segments,partial,citedPages,note:keepAnswer(noteTitle,noteBody,valid)});
  },title,page);
 }
 function focusSearch(){if(waiting()||indexButton.disabled)return;if(index.hidden)toggle(index,indexButton);const input=index.querySelector('input');input?.focus();input?.select()}
 function closePanels(){if(presentation){stopPresentation();return true}stopReading();let closed=false;for(const [panel,trigger] of [[index,indexButton],[aid,aiButton]]){if(!panel.hidden){panel.hidden=true;trigger.setAttribute('aria-expanded','false');trigger.focus();closed=true}}return closed}
 function dispose(){if(disposed)return;disposed=true;observer.disconnect();sessionSignal.removeEventListener('abort',dispose);assistant.dispose();navigation.dispose();stage.removeEventListener('pointerup',captureAfterPointer);stage.removeEventListener('keyup',capture);++scan;clearTimeout(inputTimer);job?.controller.abort();job=null;pageCache.clear();clearLayer();indexButton.disabled=aiButton.disabled=true}
 const observer=new MutationObserver(()=>{if(!work.isConnected)dispose()});observer.observe(document.body,{childList:true,subtree:true});sessionSignal.addEventListener('abort',dispose,{once:true});if(sessionSignal.aborted)dispose();
 return {indexButton,aiButton,locate,clearLayer,navigate,start,paintText,pageLabel,pageCount,dispose,suspend,focusSearch,closePanels};
}
