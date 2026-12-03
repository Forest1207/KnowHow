export function researchProcessState(value,live=false){
 if(['complete','completed','ok','success','empty'].includes(value))return 'done';
 if(['error','failed','fail','unavailable'].includes(value))return 'failed';
 if(value==='cancelled')return 'cancelled';
 if(['partial','truncated','unsure'].includes(value))return 'partial';
 if(value==='running')return live?'running':'unknown';
 if(value==='submitting')return live?'waiting':'unknown';
 return 'unknown';
}
export function researchProcessSteps(process,live=false,sourceNames={}){
 const steps=[],p=process?.version===1?process:null;if(!p)return steps;
 const object=value=>value&&typeof value==='object'&&!Array.isArray(value),count=value=>Number.isSafeInteger(value)&&value>=0;
 const running=live&&p.status==='running'&&!['unknown','failed','cancelled'].includes(p.search?.agentJob?.status),state=value=>researchProcessState(value,running),sourceName=value=>sourceNames[value]||'文献来源';
 const calls=Array.isArray(p.modelCalls)?p.modelCalls:[];
 const modelRow=(call,index)=>{if(!object(call)||!['response','synthesis'].includes(call.stage))return;
  steps.push({key:'model-'+index,label:call.stage==='synthesis'?'整理检索结果':'模型响应',state:state(call.status),
   summary:[typeof call.model==='string'?call.model:'',Number.isFinite(call.durationMs)&&call.durationMs>=0?(call.durationMs/1000).toFixed(1)+' 秒':''].filter(Boolean).join(' · ')});
 };
 calls.forEach((call,index)=>{if(call?.stage!=='synthesis')modelRow(call,index)});
 const search=object(p.search)?p.search:null;
 if(search){
  const plan=object(search.plan)?search.plan:{},sources=(Array.isArray(search.sources)?search.sources:[]).filter(object);
  const row={key:'search',label:'文献检索',state:state(search.status),summary:count(search.availablePapers)?search.availablePapers+' 篇可用结果':'',
   question:typeof search.question==='string'?search.question:'',queries:[],sources:[]};
  for(const source of Array.isArray(plan.sources)?plan.sources:[]){const query=plan.queries?.[source];if(Object.hasOwn(sourceNames,source)&&typeof query==='string'&&query.trim())row.queries.push({name:sourceName(source),query})}
  for(const source of sources){
   const label=['error','failed','unavailable'].includes(source.status)?'未完成':source.status==='partial'?'部分查询未完成':source.truncated?'部分结果':source.status==='empty'||(['ok','complete'].includes(source.status)&&source.retrieved===0)?'查询完成，无结果':['complete','ok'].includes(source.status)?'已返回':'结果未确认';
   row.sources.push({name:(source.engine==='agent'?'扩展检索 · ':'内置检索 · ')+sourceName(source.source),status:label,
    count:count(source.retrieved)?source.retrieved:null,query:typeof source.query==='string'?source.query:'',error:typeof source.error==='string'?source.error:'',httpStatus:Number.isInteger(source.httpStatus)&&source.httpStatus>=100&&source.httpStatus<=599?source.httpStatus:null});
  }
  steps.push(row);
  const job=object(search.agentJob)?search.agentJob:null,agent=object(search.agent)?search.agent:null;
  if(job||agent?.method||search.stage==='agent'||sources.some(source=>source.engine==='agent')){
   const progress=job?.progress,labels={planning:'制定文献研究计划',researching:'查找文献并阅读证据',reviewing:'核对证据与引用',supplementing:'补充查找缺失证据',complete:'等待研究结果返回'};
   const valid=progress?.version===1&&Object.hasOwn(labels,progress.stage)&&[1,2].includes(progress.round)&&['sequence','completedObjectives','totalObjectives','papersRead'].every(key=>count(progress[key]))&&progress.completedObjectives<=progress.totalObjectives;
   const terminal=['completed','failed','cancelled','unknown'].includes(job?.status);
   let label=!terminal&&valid?labels[progress.stage]:'扩展检索并阅读文献';
   if(job?.status==='unknown')label='原检索任务状态未确认';
   if(job?.status==='failed')label='文献研究未完成';
   if(job?.status==='cancelled')label='文献研究已取消';
   const summary=[];if(job?.status==='completed')summary.push('任务已返回');
   if(valid){summary.push('第 '+progress.round+' 轮');if(progress.papersRead>0)summary.push('已读取 '+progress.papersRead+' 篇材料');if(progress.totalObjectives>0)summary.push('证据覆盖 '+progress.completedObjectives+'/'+progress.totalObjectives+' 个目标')}
   if(job?.status==='unknown')summary.push('可恢复查看原任务结果');
   const tools=[],names={paper_search:'检索文献',read_papers:'读取文献材料',citation_search:'查找引用文献',gather_evidence:'提取证据',gen_answer:'生成回答',reset:'重置研究上下文',complete:'结束研究任务'};
   for(const group of Array.isArray(agent?.toolHistory)?agent.toolHistory:[])for(const name of Array.isArray(group)?group:[])if(typeof name==='string'&&Object.hasOwn(names,name)){const existing=tools.find(tool=>tool.name===name);if(existing)existing.count++;else tools.push({name,label:names[name],count:1})}
   const agentState=job?.status==='completed'&&agent?.status?state(agent.status):job?state(job.status):agent?.status?state(agent.status):running&&search.stage==='agent'?'running':'unknown';
   steps.push({key:'agent',label,state:agentState,summary:summary.join(' · '),tools});
  }
 }
 if(object(p.web)){const rows=(Array.isArray(p.web.sources)?p.web.sources:[]).filter(object);steps.push({key:'search-web',label:'网页检索',state:p.web.status==='unavailable'?'failed':state(p.web.status),sources:rows.map(source=>({name:String(source.source||'网页'),status:source.status==='ok'?'已返回':source.status==='empty'?'没有返回条目':'未完成',count:count(source.count)?source.count:null}))})}
 const evidence=p.evidence;if(object(evidence)&&count(evidence.providedPapers)&&evidence.providedPapers>0)steps.push({key:'evidence',label:'本轮材料',state:'recorded',summary:
  [evidence.providedPapers+' 篇文献',count(evidence.fullText)&&evidence.fullText>0?evidence.fullText+' 篇附原文':'',count(evidence.abstracts)?evidence.abstracts+' 篇摘要':'',count(evidence.metadataOnly)?evidence.metadataOnly+' 篇书目信息':''].filter(Boolean).join(' · ')});
 if(p.attachmentExcerpt===true)steps.push({key:'attachment',label:'附件材料',state:'recorded',summary:'提取的文字摘录'});
 calls.forEach((call,index)=>{if(call?.stage==='synthesis')modelRow(call,index)});
 if(count(p.citationCount)&&p.citationCount>0)steps.push({key:'citations',label:'关联来源',state:'done',summary:p.citationCount+' 个引用已关联到本轮'+(p.web?'网页来源':'文献')});
 if(typeof p.error==='string'&&p.error)steps.push({key:'error',label:'未完成原因',state:p.status==='unknown'||p.status==='interrupted'?'unknown':'failed',summary:p.error});
 return steps;
}
