import {extract,workerValidate,generateEvidenceGraph} from './generation.mjs';
import {graphViewer} from './viewer.mjs';
import {storedGraph,downloadGraphFile} from './storage.mjs';
const defaults={extract,workerValidate,generateEvidenceGraph,graphViewer,storedGraph,downloadGraphFile};
export function attachPapergraph({work,resource,attachment,owner,openModel,locate},services={}){
 const {storedGraph,extract,workerValidate,graphViewer,generateEvidenceGraph,downloadGraphFile}={...defaults,...services};
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
 const action=(text,fn)=>{const b=make('button',text,'reader-tool-button');b.type='button';b.onclick=fn;return b};
 const panel=make('section','','papergraph-panel');panel.hidden=true;panel.setAttribute('aria-label','论文证据图');
 const toolbar=make('div','','papergraph-actions'), status=make('span','','papergraph-status'), host=make('div','','papergraph-host');
 status.setAttribute('role','status');panel.append(toolbar,status,host);work.append(panel);
 let saved=null, controller=null, removeViewer=null, loaded=false, disposed=false;
 const key=()=>JSON.stringify([owner,attachment.id,resource.pdf?.fingerprints?.[0]||null]);
 const hide=()=>{panel.hidden=true;trigger.setAttribute('aria-expanded','false')};
 const trigger=action('证据图',async()=>{
  if(disposed)return;
  if(!panel.hidden){hide();return}
  panel.hidden=false;trigger.setAttribute('aria-expanded','true');
  if(loaded||controller)return;
  loaded=true;const current=new AbortController();controller=current;refresh();
  try{
   const old=await storedGraph(key());current.signal.throwIfAborted();
   if(old?.graph&&old?.coverage){
    status.textContent='核对本机保存的证据图…';
    const read=await extract(resource.pdf,current.signal,()=>{});
    const report=await workerValidate({...old,source:read.source},'validate',current.signal);
    current.signal.throwIfAborted();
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
