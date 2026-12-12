import {useState} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
const statuses=['待处理','重要更新','可能相关','待读','已保存','已忽略','疑似转载','全部'];
function Link({url,children,runtime,current}){return runtime.safeURL(url)?<a href={url} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!current())e.preventDefault()}}>{children}</a>:null}
function Wechat({runtime,actions,current,state,onFilter}){
 const [filter,setFilter]=useState(state.filter),box=actions.data(),entries=box.entries.filter(e=>filter==='全部'||(filter==='待处理'?!['已保存','已忽略','疑似转载'].includes(e.status):e.status===filter));
 return <>
  <div className="titleline"><h1>内容源追踪</h1><div className="panel-actions"><button type="button" className="primary" onClick={()=>{if(current())actions.addSource()}}>添加内容源</button><button type="button" className="outline" onClick={()=>{if(current())actions.addArticle()}}>导入文章链接</button></div></div>
  <div className="detailblock"><h3>内容源</h3>{box.sources.map(source=>{const id=source.id||source.url,info=[source.format,source.lastSuccess?'上次成功 '+new Date(source.lastSuccess).toLocaleString():null,source.lastAdded!=null?'本次新增 '+source.lastAdded+' 篇':null,source.failures?'连续失败 '+source.failures+' 次':null];return <article className="panel" key={id}><h3>{source.name||source.url}</h3><p>{source.status||'等待首次检测'}</p><p className="hint">{info.filter(Boolean).join(' · ')}</p><button type="button" className="text-btn" disabled={actions.busy('sync',{url:source.url})} onClick={()=>{if(current())actions.sync(id)}}>检查更新</button><button type="button" className="text-btn" onClick={()=>{if(current())actions.editSource(id)}}>编辑</button><button type="button" className="text-btn" disabled={actions.busy('remove-source',{id:source.id,url:source.url})} onClick={()=>{if(current())actions.removeSource(id)}}>移除来源</button></article>})}</div>
  <div className="detailblock"><h3>公众号收件箱</h3><select aria-label="收件箱状态" value={filter} onChange={e=>{if(current()){onFilter(e.currentTarget.value);setFilter(e.currentTarget.value)}}}>{statuses.map(status=><option key={status} value={status}>{status}</option>)}</select><div className="wechat-feed-list">
   {entries.map(entry=>{const projects=runtime.workspace.data.topics.filter(t=>(entry.domains||[]).includes(t.id));return <article className="panel" key={entry.id}><h3>{entry.title}</h3><p className="hint">{[entry.account,entry.date,entry.kind,entry.status].filter(Boolean).join(' · ')}</p>{entry.summary&&<p>{entry.summary}</p>}<p>{entry.reason}</p>{!!projects.length&&<p className="hint">{projects.map(t=>t.title).join(' · ')}</p>}{!!entry.refs?.length&&<div className="detailblock"><h3>原始来源线索</h3>{entry.refs.map((ref,index)=><Link key={ref.url+':'+index} url={ref.url} runtime={runtime} current={current}>{ref.label}</Link>)}</div>}<Link url={entry.url} runtime={runtime} current={current}>查看原文</Link>{entry.status!=='已保存'&&<button type="button" className="outline" onClick={()=>{if(current())actions.saveEntry(entry.id)}}>确认入库</button>}{!['已保存','已忽略'].includes(entry.status)&&<button type="button" className="text-btn" disabled={actions.busy('review',{id:entry.id,decision:'ignore'})} onClick={()=>{if(current())actions.ignoreEntry(entry.id)}}>忽略</button>}</article>})}
   {!entries.length&&<p className="hint">暂无此状态的文章</p>}
  </div></div>
 </>;
}
export function createWechatComponents(runtime,actions){
 let active=null,state={filter:'待处理'},owner,epoch;
 function dispose(view=active){if(!view||view.disposed)return;view.disposed=true;view.observer.disconnect();view.unmount?.();if(active===view)active=null}
 function paint(){if(active?.current())active.unmount=mountReact(active.page,<Wechat runtime={runtime} actions={actions} current={active.current} state={state} onFilter={value=>{state.filter=value}}/>)}
 function renderWechat(parent){
  if(owner!==runtime.session?.user?.id||epoch!==runtime.session?.epoch){dispose();owner=runtime.session?.user?.id;epoch=runtime.session?.epoch;state={filter:'待处理'}}
  if(active&&(active.parent!==parent||!active.page.isConnected))dispose();
  if(!active){const page=runtime.el('div','wechat-page');page.style.display='contents';parent.append(page);const view={page,parent,disposed:false,owner,epoch};view.current=()=>active===view&&!view.disposed&&page.isConnected&&!runtime.session?.expired&&runtime.session?.user?.id===view.owner&&runtime.session?.epoch===view.epoch&&(!runtime.route||runtime.route.view==='wechat');view.observer=new MutationObserver(()=>{if(!page.isConnected)dispose(view)});view.observer.observe(document.body,{childList:true,subtree:true});active=view}
  paint();
 }
 return {renderWechat,paint,dispose};
}
export function mountWechatDomains(runtime,parent,selected=[],current=()=>true,title=''){
 const topics=runtime.projectTopics(),node=runtime.el('div','wide');parent.append(node);let disposed=false,unmount;
 const dialog=parent.closest('dialog'),dispose=()=>{if(disposed)return;disposed=true;observer.disconnect();dialog?.removeEventListener('close',dispose);unmount?.()};
 const observer=new MutationObserver(()=>{if(!node.isConnected)dispose()});observer.observe(document.body,{childList:true,subtree:true});dialog?.addEventListener('close',dispose);
 flushSync(()=>{unmount=mountReact(node,<>{title&&<p>{title}</p>}{!!topics.length&&<fieldset><legend>关联研究项目</legend>{topics.map(topic=><label key={topic.id}><input type="checkbox" value={topic.id} defaultChecked={selected.includes(topic.id)} onClick={e=>{if(!current())e.preventDefault()}}/>{topic.title}</label>)}</fieldset>}</>)});
 return ()=>disposed?[]:[...node.querySelectorAll('input:checked')].map(input=>input.value).filter(id=>runtime.projectTopics().some(topic=>topic.id===id));
}
