const maxSource=320000, maxSynthesis=177000;
const root=new URL('./',import.meta.url);
const getId=x=>x?.span_id;
const jsonSize=x=>JSON.stringify(x).length;
const active=signal=>signal.throwIfAborted();
const limit=(message)=>{throw Error(message)};
export function pageSpans(items,page){
 const spans=[], locations={};let parts=[],indices=[],joined='',prev=null;
 const finish=()=>{
  const text=joined.trim();if(text){const span_id='p'+page+'-s'+(spans.length+1);spans.push({span_id,text}); locations[span_id]={page,indices:[...indices]};}
  parts=[];indices=[];joined='';prev=null;
 };
 for(const [index,item] of items.entries()){
  if(typeof item.str!=='string')continue;
  const [a,b,c,d,x,y]=item.transform||[], scale=Math.max(1,Math.hypot(a||0,b||0),Math.hypot(c||0,d||0));
  const source=item.str, trailing=/\s$/u.test(source), leading=/^\s/u.test(source);
  if(prev&&(![x,y,prev.x,prev.y].every(Number.isFinite)||Math.abs(y-prev.y)>Math.max(1.1,scale*.24)||x<prev.x-2||x>prev.end+Math.max(14,scale*1.4)))finish();
  if(source.trim()){
   if(parts.length&&(prev?.trailing||leading||(Number.isFinite(x)&&x-prev.end>Math.max(0.7,scale*.15))))joined+=' ';
   joined+=source.trim();parts.push(source);indices.push(index);
   prev={x,y,end:x+(item.width||0),trailing};
  }else if(prev&&source)prev.trailing=true;
  if(item.hasEOL)finish();
 }
 finish();return {spans,locations};
}
async function extract(pdf,signal,progress){
 const pages=[],locations={}, unreadable=[];let total=0;
 for(let page=1;page<=pdf.numPages;page++){
  active(signal);progress('读取 PDF '+page+' / '+pdf.numPages);
  let content;try{content=await (await pdf.getPage(page)).getTextContent()}catch{unreadable.push(page);continue}
  active(signal);
  const normalized=pageSpans(content.items.filter(x=>typeof x.str==='string'),page);
  if(!normalized.spans.length){unreadable.push(page);continue}
  pages.push({page,spans:normalized.spans});Object.assign(locations,normalized.locations);total+=jsonSize(normalized.spans);
  if(total>maxSource)limit('这份 PDF 的文本超过一次分析上限。请拆分正文和补充材料后分别生成。');
 }
 if(!pages.length)limit('这份 PDF 没有可提取的文字。请先 OCR，再打开带文字层的版本。');
 return {source:{pages},locations,unreadable};
}
export function batchesOf(source,size=30000){
 const batches=[];let entries=[], used=0;
 for(const p of source.pages)for(const span of p.spans){
  const entry={page:p.page,...span}, length=jsonSize(entry)+1;
  if(length>size)limit('PDF 中有一个文本区块超过处理上限');
  if(entries.length&&used+length>size){batches.push(entries);entries=[];used=0}
  entries.push(entry);used+=length;
 }
 if(entries.length)batches.push(entries);return batches;
}
const arr=v=>Array.isArray(v)?v:[];
export function freezeCoverage(plans,paper_id,validIDs){
 const coverage={format_version:'paper-evidence-coverage/0.1',paper_id,frozen_before_graph:true,headline_locations:[],headline_obligations:[],result_regions:[]};
 const location=new Map(), regions=new Map(), obligations=new Set();
 const unique=(a,b=[])=>[...new Set([...a,...b])];
 function ids(ids){if(!Array.isArray(ids)||ids.some(id=>!validIDs.has(id)))limit('覆盖计划引用了不存在的原文位置');return unique(ids)}
 const extras=['condition_label_audit','structure_candidates','configuration_families','route_obligations','ambiguity_probes','later_discoveries'];
 for(const plan of plans){
  if(plan?.format_version!==coverage.format_version||plan?.paper_id!==paper_id||!['headline_locations','headline_obligations','result_regions'].every(k=>Array.isArray(plan[k])))limit('模型没有返回有效的 PaperGraph 覆盖计划');
  for(const row of plan.headline_locations){if(!row?.locator)limit('覆盖计划缺少主张出处');const prior=location.get(row.locator)||[];location.set(row.locator,unique(prior,ids(row.source_span_ids)))}
  for(const row of plan.headline_obligations){if(typeof row?.id!=='string'||typeof row?.statement!=='string'||obligations.has(row.id))limit('覆盖计划中的主张编号重复或无效');obligations.add(row.id);coverage.headline_obligations.push({...row,source_span_ids:ids(row.source_span_ids)})}
  for(const row of plan.result_regions){
   if(!row?.locator||!Array.isArray(row.unit_labels)||row.unit_labels.some(x=>typeof x!=='string'||!x.trim())||row.count_matches_unit_labels!==true||row.expected_unit_count!==null&&row.expected_unit_count!==row.unit_labels.length||new Set(row.unit_labels).size!==row.unit_labels.length)limit('覆盖计划中表格行数与条件名单不一致');
   const existing=regions.get(row.locator), rowIDs=ids(row.source_span_ids||[]);
   if(!existing){regions.set(row.locator,{...row,source_span_ids:rowIDs});continue}
   const labels=unique(existing.unit_labels,row.unit_labels);
   regions.set(row.locator,{...existing,unit_labels:labels,expected_unit_count:existing.expected_unit_count===null||row.expected_unit_count===null?null:labels.length,source_span_ids:unique(existing.source_span_ids,rowIDs),must_capture:unique(arr(existing.must_capture),arr(row.must_capture)),derived_regions:unique(arr(existing.derived_regions),arr(row.derived_regions))});
  }
  for(const key of extras)if(Array.isArray(plan[key])&&plan[key].length)coverage[key]=[...arr(coverage[key]),...plan[key]];
 }
 coverage.headline_locations=[...location].map(([locator,source_span_ids])=>({locator,source_span_ids}));
 coverage.result_regions=[...regions.values()];return coverage;
}
export function workerValidate(bundle,operation,signal,url=new URL('validate-worker.js',root)){
 active(signal);
 return new Promise((resolve,reject)=>{
  const worker=new Worker(url);
  const dispose=()=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',abort)};
  const abort=()=>{dispose();reject(signal.reason||new DOMException('Aborted','AbortError'))};
  const timer=setTimeout(()=>{dispose();reject(Error('PaperGraph 校验器加载超时'))},55000);
  signal.addEventListener('abort',abort,{once:true});
  worker.onerror=()=>{dispose();reject(Error('无法启动 PaperGraph 校验器'))};
  worker.onmessage=({data})=>{dispose();if(data.error){reject(Error('PaperGraph 校验失败：'+data.error));return}try{resolve(operation==='validate'?JSON.parse(data.value):data.value)}catch{reject(Error('无法读取 PaperGraph 校验结果'))}};
  try{worker.postMessage({bundle,operation})}catch(error){dispose();reject(error)}
 });
}
const ID=/^p[1-9]\d*-s[1-9]\d*$/;
const collectRefs=(input,out)=>{if(typeof input==='string'){if(ID.test(input))out.add(input)}else if(Array.isArray(input))for(const entry of input)collectRefs(entry,out);else if(input&&typeof input==='object')for(const entry of Object.values(input))collectRefs(entry,out)};
export async function generateEvidenceGraph({pdf,attachment,signal,progress,openModel,validate=workerValidate}){
 const {source,locations,unreadable}=await extract(pdf,signal,progress);
 const pdfId=String(pdf.fingerprints?.[0]||attachment.id).replace(/[^a-zA-Z0-9_-]/g,'_');
 const paper_id='pdf_'+pdfId,title=(attachment.name||attachment.filename||'Paper').replace(/\.pdf$/i,'').slice(0,500);
 const chunks=batchesOf(source), all=chunks.flat(), validIDs=new Set(all.map(getId));const known=new Set(), plans=[], inventories=[];
 const limitations=['Extracted from the PDF text layer; images, figure marks, and complex table layout were not independently extracted.'];
 if(unreadable.length)limitations.push('Pages without extractable text: '+unreadable.join(', '));
 progress('连接 AI 服务');
 const model=await openModel(signal);
 for(const [i,entries] of chunks.entries()){
  active(signal);progress('梳理覆盖范围 '+(i+1)+' / '+chunks.length);
  const draft=await model('inventory',{paper_id,title,batch:i+1,batch_count:chunks.length,spans:entries});
  if(!draft?.coverage||!draft.inventory||typeof draft.inventory!=='object')limit('模型没有返回论文覆盖计划和独立清单');
  plans.push(draft.coverage);inventories.push(draft.inventory);
 }
 const coverage=freezeCoverage(plans,paper_id,validIDs);
 collectRefs(coverage,known);collectRefs(inventories,known);
 let spans=all;
 let payload={paper_id,title,limitations,coverage,inventories,spans};
 if(jsonSize(payload)>maxSynthesis){
  spans=all.filter(s=>known.has(s.span_id));
  limitations.push('The synthesis used the cited passages retained by the page-by-page inventories, not every raw text span.');
  payload={...payload,spans};
 }
 if(!spans.length||jsonSize(payload)>maxSynthesis)limit('证据清单过大，无法在不丢失有效出处的情况下合并。请分开分析正文与补充材料。');
 const allowed=new Set(spans.map(getId));
 function verifyGraph(graph){
  const errors=[];
  const problem=(code,path,message)=>errors.push({code,path,message});
  if(!graph||typeof graph!=='object'||Array.isArray(graph))return {valid:false,errors:[{code:'graph_object_required',path:'$',message:'Return the complete graph as a JSON object.'}]};
  if(graph.paper?.paper_id!==paper_id)problem('paper_id_mismatch','paper.paper_id','Use the supplied paper_id: '+paper_id);
  for(const key of ['evidence_spans','nodes','edges','gaps','provenance_routes','contribution_groups','headline_scan','result_region_scan']){
   if(!Array.isArray(graph[key]))problem('collection_required',key,'Expected an array of objects.');
   else graph[key].forEach((row,i)=>{if(!row||typeof row!=='object'||Array.isArray(row))problem('object_required',key+'['+i+']','Expected an object, not null or a primitive.');});
  }
  if(errors.length)return {valid:false,errors};
  const problems=graph.evidence_spans.filter(e=>arr(e?.source_span_ids).some(id=>!allowed.has(id)));
  if(problems.length)return {valid:false,errors:problems.map(e=>({code:'source_not_in_synthesis',path:String(e.id),message:'Citation references evidence not supplied to the synthesis stage.'}))};
  if(graph.extraction&&typeof graph.extraction==='object'){
   graph.extraction.status='complete_with_source_limitations';
   graph.extraction.limitations=[...new Set([...arr(graph.extraction.limitations),...limitations])];
  }
  return validate({graph,coverage,source},'validate',signal);
 }
 progress('连接主张、结果与证据');let graph=await model('graph',payload);
 active(signal);progress('核对出处和结构');let report=await verifyGraph(graph);
 if(!report.valid){
  const repair={...payload,inventories:undefined,graph,errors:arr(report.errors).slice(0,45)};
  if(jsonSize(repair)<=228000){progress('修正未通过的证据链接');graph=await model('review',repair);active(signal);report=await verifyGraph(graph)}
 }
 if(!report.valid)limit('证据图未通过 PaperGraph 校验：'+arr(report.errors).slice(0,4).map(e=>e.code+' '+e.path).join('；'));
 let localization=null,localeError='';
 progress('生成中文显示文本');
 try{
  const fields={paper:graph.paper.title,nodes:graph.nodes.map(({id,kind,label,statement,measurements})=>({id,kind,label,statement,measurements:arr(measurements).map(({id,label,qualifier})=>({id,label,qualifier}))})),
   groups:arr(graph.contribution_groups).map(({id,title})=>({id,title})),gaps:arr(graph.gaps).map(({id,question,missing_content})=>({id,question,missing_content}))};
  const translated=await model('localize',fields);
  active(signal);const localized=await validate({graph,coverage,source,localization:translated},'validate',signal);
  localization=localized.locales?.['zh-CN']||null;
 }catch(error){active(signal);localeError='中文显示文本未生成，仍可查看英文证据图。'}
 return {graph,coverage,source,locations,localization,localeError};
}
export function graphViewer(host,bundle,onLocate){
 const frame=document.createElement('iframe');frame.className='papergraph-frame';frame.title='PaperGraph 论文证据图';
 frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
 const {graph,coverage,localization}=bundle;
 const known=new Map(graph.evidence_spans.map(e=>[e.id,e]));
 const onMessage=event=>{
  if(event.source!==frame.contentWindow||event.origin!=='null')return;
  if(event.data?.type==='knowhow:papergraph-ready'){
   frame.contentWindow.postMessage({type:'knowhow:papergraph-data',payload:{graph,coverage,source:null,locales:localization?{'zh-CN':localization}:{}}},'*');
  }else if(event.data?.type==='knowhow:papergraph-evidence'){
   const e=known.get(event.data.evidenceId);
   if(e)onLocate(e);
  }
 };
 window.addEventListener('message',onMessage);
 const viewerUrl=new URL('viewer/embedded.html',root);viewerUrl.searchParams.set('theme',document.documentElement.dataset.theme==='dark'?'dark':'light');frame.src=viewerUrl.href;host.append(frame);
 return ()=>{window.removeEventListener('message',onMessage);frame.remove()};
}
const dbName='knowhow-papergraph-v1', storeName='graphs';
export function storedGraph(key,bundle){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(dbName,1);
  req.onupgradeneeded=()=>req.result.createObjectStore(storeName);
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const db=req.result, write=bundle!==undefined;
   try{const tx=db.transaction(storeName,write?'readwrite':'readonly'),store=tx.objectStore(storeName),r=write?store.put(bundle,key):store.get(key);
    tx.oncomplete=()=>{db.close();resolve(write?undefined:r.result)};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('本机存储不可用'))};
   }catch(error){db.close();reject(error)}
  };
 });
}
export function downloadGraphFile(fileName,content,mime){
 const url=URL.createObjectURL(new Blob([content],{type:mime})), a=document.createElement('a');a.href=url;a.download=fileName;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function attachPapergraph({work,resource,attachment,owner,openModel,locate}){
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
 const action=(text,fn)=>{const b=make('button',text,'reader-tool-button');b.type='button';b.onclick=fn;return b};
 const panel=make('section','','papergraph-panel');panel.hidden=true;panel.setAttribute('aria-label','论文证据图');
 const toolbar=make('div','','papergraph-actions'), status=make('span','','papergraph-status'), host=make('div','','papergraph-host');
 status.setAttribute('role','status');panel.append(toolbar,status,host);work.append(panel);
 let saved=null, controller=null, removeViewer=null, loaded=false, disposed=false;
 const key=()=>JSON.stringify([owner,attachment.id,resource.pdf?.fingerprints?.[0]||null]);
 const hide=()=>{panel.hidden=true;trigger.setAttribute('aria-expanded','false')};
 const trigger=action('证据图',async()=>{
  if(!panel.hidden){hide();return}
  panel.hidden=false;trigger.setAttribute('aria-expanded','true');
  if(loaded||controller)return;
  loaded=true;const current=new AbortController();controller=current;
  try{
   const old=await storedGraph(key());current.signal.throwIfAborted();
   if(old?.graph&&old?.coverage){
    status.textContent='核对本机保存的证据图…';
    const read=await extract(resource.pdf,current.signal,()=>{});
    const report=await workerValidate({...old,source:read.source},'validate',current.signal);
    if(report.valid)show({...old,source:read.source,locations:read.locations,localization:report.locales?.['zh-CN']||null});
    else status.textContent='本机证据图和当前 PDF 不一致，请重新生成。';
   }
  }catch(error){if(!current.signal.aborted)status.textContent=error.message||'无法读取本机证据图'}
  finally{if(controller===current)controller=null;refresh()}
 });
 trigger.setAttribute('aria-expanded','false');
 const back=action('返回 PDF',hide);
 const generate=action('生成证据图',()=>void run());
 const cancel=action('取消',()=>{controller?.abort();status.textContent=saved?'':'已取消'});
 const exportHtml=action('离线 HTML',()=>void run('export'));
 const exportJson=action('导出证据包',()=>void run('package'));
 exportJson.title='下载图、覆盖计划、校验报告和 PDF 提取文字';
 function refresh(){const busy=!!controller;exports.hidden=!saved;exports.open=busy?false:exports.open;panel.setAttribute('aria-busy',String(busy));generate.disabled=busy||!openModel;cancel.hidden=!busy;exportHtml.hidden=exportJson.hidden=!saved;exportHtml.disabled=exportJson.disabled=busy}
 function show(bundle){
  removeViewer?.();saved=bundle;generate.textContent='重新生成';
  removeViewer=graphViewer(host,bundle,e=>{
   if(!Number.isInteger(e.page)||e.page<1||e.page>resource.pdf.numPages)return;
   const indices=[...new Set(e.source_span_ids.flatMap(id=>{const row=bundle.locations[id];return row?.page===e.page?row.indices:[]}))];
   hide();locate({page:e.page,indices});
  });
  status.textContent=bundle.localeError||'';
 }
 async function run(operation='generate'){
  if(controller||disposed)return;
  let phase=operation==='generate'?'准备生成':'导出';
  const current=new AbortController(), {signal}=current;controller=current;refresh();
  try{
   if(operation==='package'){
    status.textContent='正在导出…';
    const packed=await workerValidate(saved,'package',signal);signal.throwIfAborted();
    if(typeof packed!=='string'||!packed.startsWith('UEsD'))throw Error('证据图未通过导出校验');
    downloadGraphFile('papergraph.zip',Uint8Array.from(atob(packed),c=>c.charCodeAt(0)),'application/zip');status.textContent='';return;
   }
   if(operation==='export'){
    status.textContent='正在导出…';
    const html=await workerValidate(saved,'export',signal);signal.throwIfAborted();
    if(typeof html!=='string'||!html.startsWith('<!doctype html>'))throw Error('证据图未通过导出校验');
    downloadGraphFile('papergraph.html',html,'text/html');status.textContent='';return;
   }
   const bundle=await generateEvidenceGraph({pdf:resource.pdf,attachment,signal,openModel,progress:detail=>{phase=detail;status.textContent=detail}});
   signal.throwIfAborted();show(bundle);
   const {source,locations,...small}=bundle;
   try{await storedGraph(key(),small)}catch{if(!signal.aborted)status.textContent='已生成，未能保存到本机。可导出保留。'}
  }catch(error){if(!signal.aborted)status.textContent=phase+'失败：'+(error.message||'请重试')}
  finally{if(controller===current)controller=null;refresh()}
 }
 const title=make('div','','papergraph-title');title.append(make('strong','证据图'),make('span',attachment.name||attachment.filename||'当前文献'));
 const exports=make('details','','papergraph-exports');exports.append(make('summary','导出'),exportHtml,exportJson);
 generate.classList.add('reader-primary');toolbar.append(back,title,generate,cancel,exports);
 const blank=make('div','','papergraph-empty');
 blank.append(make('span','主张 · 证据 · 原文','papergraph-eyebrow'),make('h2','看清文献的论证脉络'),make('p','从核心主张出发，查看研究结果、证据关联与待解问题。点击证据可返回 PDF 原文。'),make('p','点击上方“生成证据图”开始。','reader-hint'));
 host.append(blank);
 const wait=new MutationObserver(()=>blank.hidden=!!host.querySelector('iframe'));wait.observe(host,{childList:true});
 refresh();
 return {trigger,dispose(){disposed=true;controller?.abort();removeViewer?.();wait.disconnect();panel.remove();trigger.remove()}};
}
