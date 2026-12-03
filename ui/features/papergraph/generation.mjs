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
export async function extract(pdf,signal,progress){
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
 active(signal);
 if(!report.valid)limit('证据图未通过 PaperGraph 校验：'+arr(report.errors).slice(0,4).map(e=>e.code+' '+e.path).join('；'));
 let localization=null,localeError='';
 progress('生成中文显示文本');
 try{
  const fields={paper:graph.paper.title,nodes:graph.nodes.map(({id,kind,label,statement,measurements})=>({id,kind,label,statement,measurements:arr(measurements).map(({id,label,qualifier})=>({id,label,qualifier}))})),
   groups:arr(graph.contribution_groups).map(({id,title})=>({id,title})),gaps:arr(graph.gaps).map(({id,question,missing_content})=>({id,question,missing_content}))};
  const translated=await model('localize',fields);
  active(signal);const localized=await validate({graph,coverage,source,localization:translated},'validate',signal);
  active(signal);localization=localized.locales?.['zh-CN']||null;
 }catch(error){active(signal);localeError='中文显示文本未生成，仍可查看英文证据图。'}
 return {graph,coverage,source,locations,localization,localeError};
}
