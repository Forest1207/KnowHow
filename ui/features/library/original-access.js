import {renderOriginalAccess,disposeOriginalAccess} from './OriginalAccess.jsx';
export function oaCandidate(candidate){
 const ids=candidate.provenance?.identifiers||{};
 return {...Object.fromEntries(['doi','pmid','pmcid','arxiv','title'].map(key=>[key,String(candidate[key]||ids[key]||'').trim()])),pdfUrl:String(candidate.pdfUrl||candidate.provenance?.pdfUrl||''),url:String(candidate.url||''),oa:candidate.oa===true};
}
function identifier(candidate){const ids=oaCandidate(candidate);return ['doi','pmid','pmcid','arxiv','pdfUrl'].find(key=>ids[key])||(/\.pdf(?:[?#]|$)/i.test(ids.url)?'url':'')}
function pdfOf(item){return item?.attachments?.find(file=>file.kind!=='link'&&(file.mime==='application/pdf'||/\.pdf$/i.test(file.name||file.filename)))}
export function createOriginalAccessController(runtime){
 const jobs=new Map(),views=new Map();let queue=Promise.resolve(),cleanupScheduled=false;
 const sameSession=(owner,epoch)=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 const items=()=>runtime.workspace.data?.items||[];
 const itemOf=candidate=>{
  const ids=oaCandidate(candidate),live=items().filter(item=>!item.deletedAt);
  return live.find(item=>item===candidate||(candidate.id&&item.id===candidate.id))||live.find(item=>['doi','pmid','pmcid','arxiv'].some(key=>ids[key]&&oaCandidate(item)[key].toLowerCase()===ids[key].toLowerCase()));
 };
 const keyOf=(candidate,id)=>JSON.stringify([runtime.session.user?.id,runtime.session.epoch,id||[identifier(candidate),oaCandidate(candidate)[identifier(candidate)]]]);
 function dispose(box){if(!views.has(box))return;disposeOriginalAccess(box);views.delete(box);delete box.refreshOA}
 function refresh(){for(const [box,view] of views){if(!box.isConnected||!sameSession(view.owner,view.epoch))dispose(box);else view.paint()}}
 function run(candidate,itemId,download,owner=runtime.session.user?.id){
  const epoch=runtime.session.epoch,key=keyOf(candidate,itemId),record=()=>items().find(item=>item.id===itemId&&!item.deletedAt);
  if(!sameSession(owner,epoch)||jobs.get(key)?.pending||(itemId&&!record())||pdfOf(record()))return Promise.resolve(false);
  jobs.set(key,{pending:true,label:download?'等待下载':'正在查找'});refresh();
  const execute=async()=>{
   if(!sameSession(owner,epoch))return false;
   if(itemId&&(!record()||pdfOf(record()))){jobs.delete(key);refresh();return false}
   try{
    jobs.set(key,{pending:true,label:download?'正在获取全文':'正在查找'});refresh();
    const result=await runtime.api('/api/identifiers/attach',{method:'POST',body:JSON.stringify({itemId,candidate:oaCandidate(candidate),checkOnly:!download})});
    if(!sameSession(owner,epoch))return false;
    if(result.attached){
     if(!result.state||!Array.isArray(result.state.items)||!Number.isSafeInteger(result.revision)||result.revision<0)throw Error('附件保存响应不完整');
     if(result.revision>runtime.workspace.revision){runtime.workspace.data=result.state;runtime.workspace.revision=result.revision}
     jobs.delete(key);
    }else jobs.set(key,{status:result.status,url:result.url});
    return true;
   }catch(error){if(sameSession(owner,epoch))jobs.set(key,{status:'failed',error:error.message});return false}
   finally{if(sameSession(owner,epoch))refresh()}
  };
  if(download){queue=queue.then(execute,execute);return queue}return execute();
 }
 function oaControl(candidate){
  const box=runtime.el('span','attachment-actions'),owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  box.dataset.oaControl='';box.setAttribute('aria-live','polite');
  const current=()=>views.has(box)&&box.isConnected&&sameSession(owner,epoch);
  const bindLink=(node,url)=>{runtime.routeToBrowser(node,url);const navigate=node.onclick;node.onclick=event=>{if(!current()){event.preventDefault();return}return navigate?.call(node,event)}};
  const paint=()=>{
   const item=itemOf(candidate),pdf=pdfOf(item),job=jobs.get(keyOf(candidate,item?.id)),ids=oaCandidate(candidate);
   const publisher=runtime.safeURL(candidate.url)||runtime.safeURL(ids.doi?'https://doi.org/'+encodeURI(ids.doi):'');
   const save=Boolean(item&&(ids.pdfUrl||ids.arxiv||job?.status==='available'||job?.status==='failed'));
   renderOriginalAccess(box,{pdf,job,publisher,available:!item&&job?.status==='available'?runtime.safeURL(job.url):'',identifiable:Boolean(identifier(candidate)),save,bindLink,
    onRead:()=>{if(current()){const latest=pdfOf(itemOf(candidate));if(latest)runtime.previewAttachment(latest)}},
    onRun:()=>{if(current()){const latest=itemOf(candidate);if(item&&!latest)return;void run(candidate,latest?.id,save,owner)}}
   });
  };
  views.set(box,{owner,epoch,paint});box.refreshOA=paint;paint();
  if(!cleanupScheduled){cleanupScheduled=true;queueMicrotask(()=>{cleanupScheduled=false;for(const node of [...views.keys()])if(!node.isConnected)dispose(node)})}
  return box;
 }
 function attachIdentifierPdf(candidate,itemId,owner){return identifier(candidate)?run(candidate,itemId,true,owner):Promise.resolve(false)}
 function queueImportedOriginals(rows){for(const candidate of rows){const item=itemOf(candidate);if(item)void attachIdentifierPdf(candidate,item.id)}refresh()}
 function disposeViews(){for(const box of [...views.keys()])dispose(box)}
 function reset(){jobs.clear();disposeViews();queue=Promise.resolve()}
 return {oaControl,attachIdentifierPdf,queueImportedOriginals,refresh,dispose,disposeViews,reset};
}
