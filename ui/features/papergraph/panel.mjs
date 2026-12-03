import {extract,workerValidate,generateEvidenceGraph} from './generation.mjs';
import {graphViewer} from './viewer.mjs';
import {storedGraph,downloadGraphFile} from './storage.mjs';
import {createPapergraphPanel} from './Panel.jsx';
const defaults={extract,workerValidate,generateEvidenceGraph,graphViewer,storedGraph,downloadGraphFile};
export function attachPapergraph({work,resource,attachment,owner,openModel,locate},services={}){
 const {storedGraph,extract,workerValidate,graphViewer,generateEvidenceGraph,downloadGraphFile}={...defaults,...services};
 const panel=document.createElement('section');panel.className='papergraph-panel';panel.hidden=true;panel.setAttribute('aria-label','论文证据图');work.append(panel);
 const trigger=document.createElement('button');trigger.type='button';trigger.className='reader-tool-button';trigger.textContent='证据图';trigger.setAttribute('aria-expanded','false');
 let saved=null,controller=null,loaded=false,disposed=false,status='';
 const key=JSON.stringify([owner,attachment.id,resource.pdf?.fingerprints?.[0]||null]);
 const available=()=>!disposed&&!resource.controller?.signal.aborted&&panel.isConnected;
 const current=job=>available()&&controller===job&&!job.signal.aborted;
 const hide=()=>{panel.hidden=true;trigger.setAttribute('aria-expanded','false')};
 const refresh=()=>{if(!disposed)view.paint({saved,status,busy:!!controller,canGenerate:!!openModel})};
 const progress=(job,message)=>{if(current(job)){status=message;refresh()}};
 function cancel(){const old=controller;controller=null;old?.abort();status=saved?'':'已取消';refresh()}
 function show(bundle){saved=bundle;loaded=true;status=bundle.localeError||'';refresh()}
 function locateEvidence(e,bundle){
  if(!available()||!saved||saved!==bundle||!Number.isInteger(e.page)||e.page<1||e.page>resource.pdf.numPages||!Array.isArray(e.source_span_ids))return;
  const indices=[...new Set(e.source_span_ids.flatMap(id=>{const row=saved.locations[id];return row?.page===e.page?row.indices:[]}))];
  hide();locate({page:e.page,indices});
 }
 const view=createPapergraphPanel(panel,{attachment,viewer:graphViewer,locate:locateEvidence,actions:{hide,run:operation=>void run(operation),cancel}});
 trigger.onclick=async()=>{
  if(!available())return;if(!panel.hidden){hide();return}panel.hidden=false;trigger.setAttribute('aria-expanded','true');
  if(loaded||controller)return;
  const job=new AbortController();controller=job;refresh();
  try{
   const old=await storedGraph(key);if(!current(job))return;
   if(old?.graph&&old?.coverage){
    progress(job,'核对本机保存的证据图…');
    const read=await extract(resource.pdf,job.signal,()=>{});if(!current(job))return;
    const report=await workerValidate({...old,source:read.source},'validate',job.signal);if(!current(job))return;
    if(report.valid)show({...old,source:read.source,locations:read.locations,localization:report.locales?.['zh-CN']||null});
    else status='本机证据图和当前 PDF 不一致，请重新生成。';
   }
   loaded=true;
  }catch(error){if(current(job))status=error.message||'无法读取本机证据图'}
  finally{if(controller===job){controller=null;refresh()}}
 };
 async function run(operation='generate'){
  if(!available()||controller||!['generate','export','package'].includes(operation)||(operation==='generate'?!openModel:!saved))return;
  let phase=operation==='generate'?'准备生成':'导出';const job=new AbortController(),{signal}=job;controller=job;status=phase;refresh();
  try{
   if(operation==='package'||operation==='export'){
    progress(job,'正在导出…');const value=await workerValidate(saved,operation,signal);if(!current(job))return;
    if(operation==='package'){
     if(typeof value!=='string'||!value.startsWith('UEsD'))throw Error('证据图未通过导出校验');
     downloadGraphFile('papergraph.zip',Uint8Array.from(atob(value),c=>c.charCodeAt(0)),'application/zip');
    }else{
     if(typeof value!=='string'||!value.startsWith('<!doctype html>'))throw Error('证据图未通过导出校验');
     downloadGraphFile('papergraph.html',value,'text/html');
    }
    status='';return;
   }
   const bundle=await generateEvidenceGraph({pdf:resource.pdf,attachment,signal,openModel,progress:detail=>{if(current(job)){phase=detail;progress(job,detail)}}});
   if(!current(job))return;show(bundle);
   const {source,locations,...small}=bundle;
   try{await storedGraph(key,small)}catch{if(current(job))status='已生成，未能保存到本机。可导出保留。'}
  }catch(error){if(current(job))status=phase+'失败：'+(error.message||'请重试')}
  finally{if(controller===job){controller=null;refresh()}}
 }
 function dispose(){if(disposed)return;disposed=true;controller?.abort();controller=null;observer.disconnect();resource.controller?.signal.removeEventListener('abort',dispose);view.dispose();panel.remove();trigger.remove()}
 const observer=new MutationObserver(()=>{if(!panel.isConnected)dispose()});observer.observe(document.body,{childList:true,subtree:true});resource.controller?.signal.addEventListener('abort',dispose,{once:true});
 refresh();if(resource.controller?.signal.aborted)dispose();
 return {trigger,dispose};
}
