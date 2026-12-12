import {Fragment,useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
import {researchProcessSteps} from './process-model.mjs';

const states={running:'进行中',waiting:'等待回执',done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认'};
const panels=new WeakMap();

function Queries({queries,detailKey}){
 const rows=(Array.isArray(queries)?queries:[]).filter(row=>row&&typeof row.name==='string'&&typeof row.query==='string'&&row.query.trim());
 if(!rows.length)return null;
 return <details className="research-source-step" data-research-key={detailKey}><summary>查询计划</summary>{rows.map((query,index)=><Fragment key={query.name+':'+index}><div>{query.name}</div><p className="research-source-query">{query.query}</p></Fragment>)}</details>;
}
function SourceLink({source,host,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{const link=host.webLink(source.title,source.url);const guard=e=>{if(!current()){e.preventDefault();e.stopImmediatePropagation()}};link.addEventListener('click',guard,true);ref.current.append(link);return()=>{link.removeEventListener('click',guard,true);link.remove()}},[source.title,source.url,host,current]);
 return <li ref={ref}/>;
}
function ProcessList({steps,citations,host,current,panelKey}){
 const sources=(Array.isArray(citations)?citations:[]).filter(c=>c&&typeof c.title==='string'&&typeof c.url==='string'&&host.safeURL(c.url));
 return <ol className="research-process-list">{steps.map(step=>{
  const status=['model-','search','agent'].some(key=>step.key.startsWith(key))?states[step.state]||'':'';
  const summary=[status,step.summary].filter(Boolean).join(' · '),key=panelKey+':'+step.key;
  return <Fragment key={step.key}>
   <li><strong>{step.label}</strong>{summary&&<p>{summary}</p>}<Queries queries={step.queries} detailKey={key+':queries'}/>
    {!!step.tools?.length&&<details className="research-source-step" data-research-key={key+':tools'}><summary>工具调用记录</summary><ul className="research-process-tools">{step.tools.map((tool,index)=><li key={tool.name+':'+index}>{tool.label}（{tool.name}） · {tool.count} 次记录</li>)}</ul></details>}
    {step.key==='citations'&&!!sources.length&&<details className="research-source-step" data-research-key={key+':citations'}><summary>查看关联来源</summary><ul className="research-process-links">{sources.map((source,index)=><SourceLink key={source.url+':'+index} source={source} host={host} current={current}/>)}</ul></details>}
   </li>
   {step.question&&<li><strong>检索问题</strong><p>{step.question}</p></li>}
   {!!step.sources?.length&&<li><strong>各来源结果</strong>{step.sources.map((source,index)=><details key={source.name+':'+index} className="research-source-step" data-research-key={key+':source:'+index}><summary>{source.name} · {source.status}{source.count!==null?' · '+source.count+' 条记录':''}</summary>{source.query&&<p className="research-source-query">{source.query}</p>}{source.error&&<p className="research-source-error">{source.error}{source.httpStatus!==null?' · HTTP '+source.httpStatus:''}</p>}</details>)}</li>}
  </Fragment>;
 })}</ol>;
}
function LiveList({steps,panelKey}){
 const active=steps.findLastIndex(step=>step.state==='running');
 const rows=steps.length?steps:[{key:'waiting',label:'等待处理回执…',state:'waiting',summary:''}];
 return <ol className="research-live-list">{rows.map((step,index)=>{
  const state=step.state==='running'&&index!==active?'waiting':step.state;
  return <li key={step.key} className={'research-live-step is-'+state}>
   <span className="research-live-mark" aria-hidden="true">{state==='done'?'✓':['failed','partial','cancelled'].includes(state)?'!':state==='unknown'?'?':''}</span>
   <div className="research-live-copy"><span>{step.label}{steps.length&&state!=='running'&&states[state]?' · '+states[state]:''}</span>{step.summary&&<small>{step.summary}</small>}<Queries queries={step.queries} detailKey={panelKey+':'+step.key+':queries'}/>{!!step.sources?.length&&<small>{step.sources.map(source=>source.name+' · '+source.status+(source.count!==null?' '+source.count+' 条记录':'')).join('；')}</small>}</div>
  </li>;
 })}</ol>;
}
function Process({process,live,citations,panelKey,host,current,now}){
 const labels={running:'进行中',complete:'已完成',empty:'查询完成，无可用结果',partial:'部分完成',failed:'检索未完成',error:'未完成',interrupted:'已中断，结果未确认',unknown:'结果未确认',cancelled:'已取消'};
 const jobStatus=process?.search?.agentJob?.status,status=jobStatus==='unknown'?'结果未确认':jobStatus==='failed'?'检索未完成':jobStatus==='cancelled'?'已取消':process?labels[process.status]||'状态未确认':'等待回执';
 const seconds=live&&host.researchLiveStarted>0?Math.max(0,Math.round((now-host.researchLiveStarted)/1000)):null;
 const duration=seconds!==null?'已用 '+seconds+' 秒':Number.isFinite(process?.durationMs)&&process.durationMs>=0?(process.durationMs/1000).toFixed(1)+' 秒':'';
 const steps=researchProcessSteps(process,live,host.researchSourceNames);
 return <>
  <summary className={live?'research-live-head':undefined} id={panelKey?'research-process-'+panelKey:undefined}>{live?<><span role="status" aria-live="polite" aria-atomic="true">{status==='进行中'?'处理中':status}</span>{duration&&<span> · {duration}</span>}</>:'处理过程 · '+status+(duration?' · '+duration:'')}</summary>
  {live?<LiveList steps={steps} panelKey={panelKey}/>:<div className="research-step-body">{steps.length?<ProcessList steps={steps} citations={citations} host={host} current={current} panelKey={panelKey}/>:<p>暂无可展示的过程记录。</p>}</div>}
 </>;
}
export function mountProcess(box,props){
 const {host}=props,owner=host.session?.user?.id,epoch=host.session?.epoch,researchEpoch=host.researchEpoch,conversation=host.researchConversation?.id;
 let disposed=false,connected=false,unmount;
 const current=()=>!disposed&&box.isConnected&&!host.session?.expired&&host.session?.user?.id===owner&&host.session?.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchConversation?.id===conversation&&(!host.route||(host.route.view==='subscriptions'||host.researchInlineOpen));
 const record={props,current,update(next){record.props=next;flushSync(()=>{unmount=mountReact(box,<Process {...next} now={Date.now()} current={current}/>)});},dispose(){if(disposed)return;disposed=true;observer.disconnect();panels.delete(box);unmount?.()}};
 const observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node===box||node.contains?.(box))))connected=true;if(box.isConnected){connected=true;return}if(connected)record.dispose()});
 observer.observe(document.body,{childList:true,subtree:true});
 panels.set(box,record);record.update(props);
}

/** Reuse the mounted root; polling must preserve expanded details and focus. */
export function updateLiveProcess(previous,next){
 const old=panels.get(previous),incoming=panels.get(next);
 if(!previous?.isConnected||previous.contains(document.activeElement)||old&&!old.current()){
  incoming?.dispose();return false;
 }
 if(old&&incoming){
  // A late response must not update a different conversation or job panel.
  if(old.props.host!==incoming.props.host||old.props.panelKey!==incoming.props.panelKey){incoming.dispose();return false}
  old.update(incoming.props);incoming.dispose();return true;
 }
 next.open=previous.open;
 const expanded=new Map([...previous.querySelectorAll('details[data-research-key]')].map(node=>[node.dataset.researchKey,node.open]));
 for(const detail of next.querySelectorAll('details[data-research-key]'))if(expanded.has(detail.dataset.researchKey))detail.open=expanded.get(detail.dataset.researchKey);
 previous.replaceWith(next);return true;
}
