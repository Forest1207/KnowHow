import {researchProcessSteps} from './process-model.mjs';
export function createProcessView(host){
function researchProcessQueries(queries){
 const rows=(Array.isArray(queries)?queries:[]).filter(row=>row&&typeof row.name==='string'&&typeof row.query==='string'&&row.query.trim());if(!rows.length)return null;
 const detail=host.el('details','research-source-step');detail.append(host.el('summary','','查询计划'));
 for(const query of rows)detail.append(host.el('div','',query.name),host.el('p','research-source-query',query.query));return detail;
}
function researchProcessList(steps,citations=[]){
 const list=host.el('ol','research-process-list'),statuses={running:'进行中',waiting:'等待回执',done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认'};
 const row=(label,text)=>{const item=host.el('li');item.append(host.el('strong','',label));if(text)item.append(host.el('p','',text));list.append(item);return item};
 for(const step of steps){
  const status=['model-','search','agent'].some(key=>step.key.startsWith(key))?statuses[step.state]||'':'';
  const item=row(step.label,[status,step.summary].filter(Boolean).join(' · '));
  const queries=researchProcessQueries(step.queries);if(queries)item.append(queries);
  if(step.question)row('检索问题',step.question);
  if(step.sources?.length){const sources=row('各来源结果','');for(const source of step.sources){const detail=host.el('details','research-source-step');detail.append(host.el('summary','',source.name+' · '+source.status+(source.count!==null?' · '+source.count+' 条记录':'')));if(source.query)detail.append(host.el('p','research-source-query',source.query));if(source.error)detail.append(host.el('p','research-source-error',source.error+(source.httpStatus!==null?' · HTTP '+source.httpStatus:'')));sources.append(detail)}}
  if(step.tools?.length){const detail=host.el('details','research-source-step');detail.append(host.el('summary','','工具调用记录'));const tools=host.el('ul','research-process-tools');for(const tool of step.tools)tools.append(host.el('li','',tool.label+'（'+tool.name+'） · '+tool.count+' 次记录'));detail.append(tools);item.append(detail)}
  if(step.key==='citations'){const sources=(Array.isArray(citations)?citations:[]).filter(c=>c&&typeof c.title==='string'&&typeof c.url==='string'&&host.safeURL(c.url));if(sources.length){const detail=host.el('details','research-source-step');detail.append(host.el('summary','','查看关联来源'));const links=host.el('ul','research-process-links');for(const source of sources){const entry=host.el('li');entry.append(host.webLink(source.title,source.url));links.append(entry)}detail.append(links);item.append(detail)}}
 }
 return list;
}
function researchProcessLiveList(steps){
 const list=host.el('ol','research-live-list'),active=steps.findLastIndex(step=>step.state==='running');
 const labels={done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认',waiting:'等待回执'};
 if(!steps.length)steps=[{label:'等待处理回执…',state:'waiting',summary:''}];
 steps.forEach((step,index)=>{
  const state=step.state==='running'&&index!==active?'waiting':step.state,item=host.el('li','research-live-step is-'+state),mark=host.el('span','research-live-mark',state==='done'?'✓':['failed','partial','cancelled'].includes(state)?'!':state==='unknown'?'?':'');mark.setAttribute('aria-hidden','true');
  const copy=host.el('div','research-live-copy');copy.append(host.el('span','',step.label+(labels[step.state]&&step.key?' · '+labels[step.state]:'')));
  if(step.summary)copy.append(host.el('small','',step.summary));
  const queries=researchProcessQueries(step.queries);if(queries)copy.append(queries);
  if(step.sources?.length)copy.append(host.el('small','',step.sources.map(source=>source.name+' · '+source.status+(source.count!==null?' '+source.count+' 条记录':'')).join('；')));
  item.append(mark,copy);list.append(item);
 });return list;
}
function researchProcessPanel(process,{live=false,citations=[],key=''}={}){
 const p=process?.version===1?process:null;if(!p&&!live)return null;
 const labels={running:'进行中',complete:'已完成',empty:'查询完成，无可用结果',partial:'部分完成',failed:'检索未完成',error:'未完成',interrupted:'已中断，结果未确认',unknown:'结果未确认',cancelled:'已取消'};
 const jobStatus=p?.search?.agentJob?.status,status=jobStatus==='unknown'?'结果未确认':jobStatus==='failed'?'检索未完成':jobStatus==='cancelled'?'已取消':p?labels[p.status]||'状态未确认':'等待回执';
 const seconds=live&&host.researchLiveStarted>0?Math.max(0,Math.round((Date.now()-host.researchLiveStarted)/1000)):null;
 const duration=seconds!==null?'已用 '+seconds+' 秒':Number.isFinite(p?.durationMs)&&p.durationMs>=0?(p.durationMs/1000).toFixed(1)+' 秒':'';
 const box=researchStep('',live);box.classList.add('research-process-panel',live?'research-live':'research-process');
 const head=box.querySelector('summary');
 if(live){head.classList.add('research-live-head');const state=host.el('span','',status==='进行中'?'处理中':status);state.setAttribute('role','status');state.setAttribute('aria-live','polite');state.setAttribute('aria-atomic','true');head.append(state);if(duration)head.append(host.el('span','',' · '+duration))}
 else head.textContent='处理过程 · '+status+(duration?' · '+duration:'');
 const steps=researchProcessSteps(p,live,host.researchSourceNames);
 if(live)box.append(researchProcessLiveList(steps));
 else{const body=host.el('div','research-step-body');if(steps.length)body.append(researchProcessList(steps,citations));else body.append(host.el('p','','暂无可展示的过程记录。'));box.append(body)}
 if(key){box.dataset.researchKey=key;head.id='research-process-'+key;box.querySelectorAll('details').forEach((detail,index)=>{detail.dataset.researchKey=key+':'+index;detail.querySelector('summary').id='research-process-'+key+':'+index})}
 return box;
}
function researchLiveView(){return researchProcessPanel(host.researchLive,{live:true,key:'live:'+(host.researchRetry?.requestId||host.researchLiveStarted)})}
function researchStep(label,open=false){const step=host.el('details','research-step');step.open=open;step.append(host.el('summary','',label));return step}
return {researchProcessQueries,researchProcessList,researchProcessLiveList,researchProcessPanel,researchLiveView,researchStep};
}

/** Polling must not collapse expanded details or replace the user's focused control. */
export function updateLiveProcess(previous,next){
 if(!previous?.isConnected||previous.contains(document.activeElement))return false;
 next.open=previous.open;
 const expanded=new Map([...previous.querySelectorAll('details[data-research-key]')].map(node=>[node.dataset.researchKey,node.open]));
 for(const detail of next.querySelectorAll('details[data-research-key]'))if(expanded.has(detail.dataset.researchKey))detail.open=expanded.get(detail.dataset.researchKey);
 previous.replaceWith(next);return true;
}
