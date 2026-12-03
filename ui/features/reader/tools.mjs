import {node,button} from './dom.mjs';
import {quoteSpanIndices} from '../../pdf-quote.mjs';
export function readerTools({work,stage,textLayer,marks,resource,attachment,options,go,currentPage}){
 const index=node('aside',undefined,'reader-index'),aid=node('aside',undefined,'reader-assist');
 index.hidden=aid.hidden=true;work.prepend(index);work.append(aid);
 const indexButton=button('导航','目录和全文搜索',()=>toggle(index,indexButton));
 const aiButton=button('阅读助手','选文翻译和问答',()=>{capture();toggle(aid,aiButton)});
 let graphUI=null;
 const graphButton=button('证据图','PaperGraph 论文证据图',async()=>{
  if(waiting()||graphUI||graphButton.disabled)return;
  graphButton.disabled=true;
  try{
   const {attachPapergraph}=await import('/papergraph/reader.mjs');
   if(waiting())return;
   graphUI=attachPapergraph({work,resource,attachment,owner:options.userId,openModel:options.papergraph,locate});
   graphButton.replaceWith(graphUI.trigger);graphUI.trigger.click();
  }catch{if(!waiting()){graphButton.disabled=false;graphButton.title='无法载入证据图，点击重试'}}
 });
 graphButton.className='reader-tool-button';graphButton.hidden=true;graphButton.disabled=true;
 for(const b of [indexButton,aiButton]){b.className='reader-tool-button';b.disabled=true;b.setAttribute('aria-expanded','false')}
 function toggle(panel,trigger){const other=panel===index?aid:index;if(!panel.hidden){panel.hidden=true}else{if(!other.hidden){other.hidden=true;(other===index?indexButton:aiButton).setAttribute('aria-expanded','false')}panel.hidden=false}trigger.setAttribute('aria-expanded',String(!panel.hidden))}
 let disposed=false,scan=0,inputTimer=0,labels=null,layer=null,layerNonce=0,painted=null,selection=null,anchor=null,anchorJump=false,job=null;
 const pageLabel=n=>labels?.[n-1]&&labels[n-1]!==String(n)?labels[n-1]+'（第 '+n+' 页）':'第 '+n+' 页';
 const normalized=t=>String(t).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
 const hint=(message,cls='reader-hint')=>node('p',message,cls);
 const search=node('input');search.type='search';search.placeholder='搜索全文';search.setAttribute('aria-label','搜索 PDF 文本');
 const findStatus=hint('');findStatus.setAttribute('role','status');const hitList=node('div',undefined,'reader-hit-list'),outline=node('div',undefined,'reader-outline');
 const previous=button('↑','上一个搜索结果',()=>jump(-1)),next=button('↓','下一个搜索结果',()=>jump(1));previous.disabled=next.disabled=true;
 const searchbar=node('div',undefined,'reader-searchbar');searchbar.append(search,previous,next);index.append(searchbar,findStatus,hitList,node('strong','目录'),outline);
 const selectionBox=hint('选中文字可围绕选文提问，未选择时使用本页。');const clearSelection=button('清除选文','清除选文，改用本页',()=>{setSelection(null);selectButton.hidden=true});const copy=button('复制原文','复制选中文字',()=>copyText(selection?.text));
 const quote=button('复制引文','复制原文出处',()=>{if(selection)void copyText('“'+selection.text+'”\n'+(attachment.name||attachment.filename||'PDF')+' · '+pageLabel(selection.page))});
 const excerptNotes=new Map();
 const evidence=button('保存为项目证据','将选文关联到研究问题',()=>{if(selection)options.saveExcerpt?.({...selection})});
 const excerptNote=button('保存摘录笔记','保留原文与页码',()=>{if(!selection||!options.noteAction)return;const target='knowhow-source:'+encodeURIComponent(JSON.stringify({id:attachment.id,page:selection.page,rects:selection.rects})).replace(/[()]/g,c=>'%'+c.charCodeAt(0).toString(16));const body='# '+(attachment.name||attachment.filename||'PDF 摘录')+'\n\n'+selection.text.split('\n').map(l=>'> '+l).join('\n')+'\n\n[第 '+selection.page+' 页]('+target+')';let action=excerptNotes.get(body);if(!action){action=options.noteAction(body);excerptNotes.set(body,action)}result.replaceChildren(action);if(!action.disabled)action.click()});
 const translate=button('翻译选文','翻译选中文字',()=>void translateText(false));
 const bilingual=button('翻译本页','显示本页双语',()=>void translateText(true));
 const language=node('select');language.setAttribute('aria-label','译文语言');for(const [value,label] of [['zh','简体中文'],['en','English']]){const opt=node('option',label);opt.value=value;language.append(opt)}
 const question=node('textarea');question.rows=2;question.maxLength=1000;question.placeholder='问选文或本页';question.setAttribute('aria-label','阅读问题');
 const ask=button('提问','基于选文或本页提问',()=>void askText());
 const result=node('div',undefined,'reader-assist-result');result.setAttribute('aria-live','polite');
 const heading=node('div',undefined,'reader-assist-heading');
 const closeAssistant=button('×','关闭阅读助手',()=>{if(!aid.hidden)toggle(aid,aiButton);aiButton.focus()});
 heading.append(node('strong','阅读助手'),closeAssistant);
 const source=node('section',undefined,'reader-assist-source');
 const sourceHeading=node('div',undefined,'reader-assist-heading');sourceHeading.append(node('span','阅读范围'),clearSelection);source.append(sourceHeading,selectionBox);
 const composer=node('section',undefined,'reader-assist-section');composer.append(node('strong','理解原文'),question,ask);ask.classList.add('reader-primary');
 const translation=node('details',undefined,'reader-assist-section');translation.append(node('summary','翻译'));
 const translateActions=node('div',undefined,'reader-assist-actions');translateActions.append(language,translate,bilingual);translation.append(translateActions);
 const excerpts=node('details',undefined,'reader-assist-section');excerpts.append(node('summary','摘录与引用'));
 const actions=node('div',undefined,'reader-assist-actions');actions.append(excerptNote,evidence,copy,quote);excerpts.append(actions);
 aid.append(heading,source,composer,translation,excerpts,result);
 let hits=[],hitIndex=-1,notedSearch='',pageCache=new Map();
 const sessionSignal=resource.controller.signal;
 const waiting=()=>disposed||sessionSignal.aborted;
 async function copyText(t){if(!t)return;try{await navigator.clipboard.writeText(t);if(!disposed)selectionBox.textContent='已复制'}catch{if(!disposed)selectionBox.textContent='无法复制，请使用系统复制'}}
 function setSelection(value){selection=value;selectionBox.textContent=value?value.text.slice(0,220)+(value.text.length>220?'…':''):'选中文字可围绕选文提问，未选择时使用本页。';if(value?.text.length>18000)selectionBox.append(document.createTextNode(' · 翻译或问答请缩短选文'));updateControls()}
 function updateControls(){const hasText=painted?.page===currentPage()&&painted.spans?.length,supportedSelection=selection&&selection.text.length<=18000;copy.disabled=quote.disabled=clearSelection.disabled=!selection;excerptNote.disabled=!selection||!options.noteAction;evidence.disabled=!selection||selection.text.length>2000||!options.saveExcerpt;translate.disabled=!options.assist||!supportedSelection||!!job;bilingual.disabled=!options.assist||!hasText||!!job;ask.disabled=!options.assist||!(selection?supportedSelection:hasText)||!question.value.trim()||!!job}
 question.oninput=updateControls;updateControls();
 const selectButton=button('选文','打开选中文本工具',()=>{capture();if(aid.hidden)toggle(aid,aiButton)});selectButton.className='reader-selection-button';selectButton.hidden=true;work.append(selectButton);
 function capture(){
  if(waiting()||!painted||painted.page!==currentPage())return;
  const active=document.getSelection?.();if(!active||!active.rangeCount||active.isCollapsed||!textLayer.contains(active.anchorNode)||!textLayer.contains(active.focusNode))return;
  const range=active.getRangeAt(0),text=active.toString().trim();if(!text||text.length>24000)return;
  const base=marks.getBoundingClientRect(),vp=painted.viewport;
  const rects=[...range.getClientRects()].slice(0,100).filter(r=>r.width>0&&r.height>0).map(r=>[...vp.convertToPdfPoint(r.left-base.left,r.top-base.top),...vp.convertToPdfPoint(r.right-base.left,r.bottom-base.top)]);
  setSelection({page:painted.page,text,rects});selectButton.hidden=false;
 }
 const captureAfterPointer=()=>queueMicrotask(capture);
 stage.addEventListener('pointerup',captureAfterPointer);stage.addEventListener('keyup',capture);
 function clearLayer(){++layerNonce;layer?.cancel();layer=null;painted=null;textLayer.replaceChildren();marks.replaceChildren();selectButton.hidden=true;updateControls()}
 function suspend(){if(job){const old=job;job=null;old.controller.abort();result.replaceChildren(...old.previous);updateControls()}}
 function navigate(){if(anchor?.page!==currentPage())anchorJump=false;clearLayer();suspend();setSelection(null);result.replaceChildren()}
 async function paintText(page,viewport,n){
  if(waiting()||n!==currentPage())return;const nonce=layerNonce;
  try{
   const local=new resource.lib.TextLayer({textContentSource:page.streamTextContent({includeMarkedContent:true}),container:textLayer,viewport});
   layer=local;await local.render();
   if(waiting()||nonce!==layerNonce||n!==currentPage())return;
   painted={page:n,viewport,spans:local.textDivs,strings:local.textContentItemsStr};
   drawMarks(anchorJump);updateControls();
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
 function locate(value){anchor=value;anchorJump=true;if(currentPage()!==value.page)go(value.page);else drawMarks(true)}
 function renderHits(){
  hitList.replaceChildren();previous.disabled=next.disabled=!hits.length;
  for(const [i,h] of hits.slice(0,160).entries()){const b=button(pageLabel(h.page)+' · '+h.preview,'跳转搜索结果',()=>choose(i));const offset=h.previewOffset;b.replaceChildren(document.createTextNode(pageLabel(h.page)+' · '+h.preview.slice(0,offset)),node('mark',h.preview.slice(offset,offset+h.previewLength),'reader-search-hit'),document.createTextNode(h.preview.slice(offset+h.previewLength)));b.setAttribute('aria-current',String(i===hitIndex));hitList.append(b)}
 }
 function choose(i){if(!hits.length)return;hitIndex=(i+hits.length)%hits.length;locate(hits[hitIndex]);renderHits()}
 function jump(delta){choose(hitIndex<0?(delta<0?hits.length-1:0):hitIndex+delta)}
 search.oninput=()=>{clearTimeout(inputTimer);const seq=++scan;inputTimer=setTimeout(()=>void find(seq),220)};
 search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(normalized(search.value)===notedSearch&&hits.length)jump(e.shiftKey?-1:1);else{clearTimeout(inputTimer);void find(++scan)}}};
 async function pageData(n){
  if(pageCache.has(n))return pageCache.get(n);const page=await resource.pdf.getPage(n),content=await page.getTextContent();
  const items=content.items.filter(item=>typeof item.str==='string');
  if(pageCache.size<60&&items.length<3000)pageCache.set(n,items);return items;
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
  if(waiting()||seq!==scan)return;hits=[];hitIndex=-1;anchor=null;anchorJump=false;drawMarks();renderHits();
  const key=normalized(search.value).slice(0,180);notedSearch=key;if(!key){findStatus.textContent='';return}
  findStatus.textContent='搜索中…';let missing=0,capped=false;const pdf=resource.pdf;
  for(let n=1;n<=pdf.numPages;n++){
   if(waiting()||seq!==scan)return;
   try{const items=await pageData(n);if(waiting()||seq!==scan)return;hits.push(...matching(items,key,n));if(hits.length>=160){hits=hits.slice(0,160);capped=true;break}}
   catch{missing++}
   if(n%12===0){findStatus.textContent='已查 '+n+' / '+pdf.numPages+' 页';await new Promise(resolve=>setTimeout(resolve,0))}
  }
  if(waiting()||seq!==scan)return;findStatus.textContent=hits.length+(capped?'+':'')+' 处'+(missing?' · '+missing+' 页无法读取':'');renderHits();
 }
 let outlineBudget=400;function renderOutline(entries,parent,depth=0){if(depth>7)return;for(const entry of entries){if(outlineBudget--<=0)return;
  const row=node('div',undefined,'reader-outline-entry');
  if(entry.dest){const b=button(entry.title||'未命名小节','跳转 '+(entry.title||'小节'),async()=>{try{const pdf=resource.pdf,dest=typeof entry.dest==='string'?await pdf.getDestination(entry.dest):entry.dest;if(waiting()||!Array.isArray(dest))return;const index=Number.isInteger(dest[0])?dest[0]:await pdf.getPageIndex(dest[0]);if(!waiting()){anchor=null;anchorJump=false;go(index+1);stage.scrollTop=0}}catch{}});row.append(b)}
  else row.append(node('span',entry.title||'未命名小节'));
  if(entry.items?.length)renderOutline(entry.items,row,depth+1);parent.append(row);
 }}
 function start(pageCounter){
  indexButton.disabled=aiButton.disabled=graphButton.disabled=false;graphButton.hidden=!options.papergraph;
  const pdf=resource.pdf;
  void pdf.getPageLabels().then(values=>{if(waiting()||!Array.isArray(values))return;labels=values;pageCounter.textContent=pageLabel(currentPage())+' / '+pdf.numPages;if(hits.length)renderHits()}).catch(()=>{});
  void pdf.getOutline().then(entries=>{if(waiting())return;if(entries?.length)renderOutline(entries,outline);else outline.append(hint('没有内嵌目录'))}).catch(()=>{if(!waiting())outline.append(hint('无法读取目录'))});
 }
 function spansForPage(){
  const segments=[];
  if(!painted||painted.page!==currentPage())return {segments,partial:false};
  const strings=painted.strings;let group=[],parts=[],len=0,total=0,partial=false;
  function flush(){if(!group.length)return;segments.push({id:'S'+(segments.length+1),text:parts.join(' '),page:painted.page,indices:group});group=[];parts=[];len=0}
  for(let i=0;i<strings.length;i++){
   const t=String(strings[i]||'').trim();if(!t)continue;
   for(let cursor=0;cursor<t.length;){
    if(total>=17500||segments.length>=24){partial=true;break}
    if(len>=1350)flush();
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
 async function request(payload,segments,show){
  if(waiting()||!options.assist||job||!segments.length)return;const controller=new AbortController(),id={controller,previous:[...result.childNodes]};job=id;updateControls();result.replaceChildren(hint('处理中…'),button('取消','取消本次阅读请求',suspend));
  try{const reply=await options.assist({...payload,segments:segments.map(({id,text})=>({id,text}))},controller.signal);
   if(waiting()||job!==id)return;const out=typeof reply?.result==='string'?reply.result.trim():'';if(!out)throw Error('模型没有返回正文');show(out);
  }catch(error){if(!waiting()&&job===id)result.replaceChildren(hint(error.message||'请求未完成','reader-hint reader-assist-error'),button('重试','重新发送本次阅读请求',()=>request(payload,segments,show)))}
  finally{if(job===id){job=null;updateControls()}}
 }
 function keepAnswer(title,out,sources){
  if(!options.noteAction)return;
  const sections=sources.map(s=>{
   const anchor={page:s.page,...(s.rects?{rects:s.rects}:{indices:s.indices})};
   const target='knowhow-source:'+encodeURIComponent(JSON.stringify({id:attachment.id,...anchor})).replace(/[()]/g,c=>'%'+c.charCodeAt(0).toString(16));
   return '['+s.id+' · 第 '+s.page+' 页]('+target+')\n\n'+s.text.split('\n').map(line=>'> '+line).join('\n');
  });
  const body=['# '+title,out,'## '+(attachment.name||attachment.filename||'来源文档'),...sections].join('\n\n');
  result.append(options.noteAction(body));
 }
 async function translateText(all){
  const {segments:parts,partial}=all?spansForPage():{segments:excerpt(),partial:false};if(!parts.length)return;
  const text=parts.map(s=>s.text).join('\n\n').slice(0,18000),location={...parts[0],indices:all?parts.flatMap(s=>s.indices):parts[0].indices};
  await request({operation:'translate',targetLanguage:language.value},[{id:'S1',text}],out=>{
   const header=button(pageLabel(location.page),'定位译文原文',()=>locate(location)),pairs=node('div',undefined,'reader-bilingual');
   for(const [title,value] of [[partial?'本页原文节选':all?'本页原文':'选文原文',text],['译文',out]]){const pane=node('section');pane.append(node('strong',title),node('p',value));pairs.append(pane)}
   result.replaceChildren(header,...(partial?[hint('本页文字较多，只翻译了可传入的前段')]:[]),pairs);keepAnswer('译文',out,[{...location,id:'S1',text}]);
  });
 }
 async function askText(){
  const q=question.value.trim();if(!q)return;const {segments,partial}=selection?{segments:excerpt(),partial:false}:spansForPage();
  await request({operation:'ask',question:q},segments,out=>{
   const text=node('div',undefined,'reader-reply'),re=/\[(S[1-9]\d{0,2})\]/g;let last=0;
   for(const m of out.matchAll(re)){text.append(document.createTextNode(out.slice(last,m.index)));const source=segments.find(s=>s.id===m[1]);if(source){const b=button('['+source.id+']','定位证据：'+pageLabel(source.page),()=>locate(source));b.className='reader-citation';text.append(b)}else text.append(document.createTextNode(m[0]));last=m.index+m[0].length}
   text.append(document.createTextNode(out.slice(last)));result.replaceChildren(...(partial?[hint('本页文字较多，回答仅依据前段')]:[]),text);
   const cited=new Set([...out.matchAll(/\[(S[1-9]\d{0,2})\]/g)].map(m=>m[1]));
   const valid=segments.filter(s=>cited.has(s.id));
   if(!valid.length)result.append(hint('回答未标注可定位的原文片段'));
   keepAnswer(q,valid.length?out:out+'\n\n本回答未标注可定位的原文片段。',valid);
  });
 }
 function dispose(){disposed=true;stage.removeEventListener('pointerup',captureAfterPointer);stage.removeEventListener('keyup',capture);graphUI?.dispose();++scan;clearTimeout(inputTimer);job?.controller.abort();job=null;pageCache.clear();clearLayer();indexButton.disabled=aiButton.disabled=true}
 return {indexButton,aiButton,graphButton,locate,clearLayer,navigate,start,paintText,pageLabel,dispose,suspend};
}
