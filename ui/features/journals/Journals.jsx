import {useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
function Configurations({runtime,actions,current}){
 const invoke=(action,id)=>{if(!current()||runtime.workspace.busy)return;const sub=id?runtime.workspace.data.subscriptions.find(s=>s.id===id):null;if(id&&!sub)return;action(sub)};
 return <><div className="panel-actions"><button type="button" className="primary" disabled={runtime.workspace.busy} onClick={()=>invoke(()=>actions.edit())}>＋ 新建检索</button></div>{!runtime.workspace.data.subscriptions.length&&<div className="empty"><h2>还没有检索配置</h2></div>}{runtime.workspace.data.subscriptions.map(sub=><article className="panel subscription-card" key={sub.id}><h2>{sub.name}</h2><p>{[sub.journalIssn,sub.query].filter(Boolean).join(' · ')}</p><p className="hint">{sub.fromDate||'不限'} 至 {sub.untilDate||'至今'}</p><div className="panel-actions"><button type="button" className="primary" disabled={runtime.workspace.busy} onClick={()=>invoke(value=>actions.search(value.id),sub.id)}>{actions.label(sub)}</button><button type="button" disabled={runtime.workspace.busy} onClick={()=>invoke(actions.edit,sub.id)}>编辑配置</button></div></article>)}</>;
}
function Fields({sub,current,fromDate}){
 const issn=useRef(null);
 return <><label className="wide">名称<input name="name" defaultValue={sub?.name||''} required/></label><label>期刊<select aria-label="期刊预设" defaultValue={['0028-0836','0036-8075'].includes(sub?.journalIssn)?sub.journalIssn:''} onChange={e=>{if(current())issn.current.value=e.currentTarget.value}}><option value="">自定义 / 不限</option><option value="0028-0836">Nature</option><option value="0036-8075">Science</option></select></label><label>ISSN<input name="journalIssn" ref={issn} defaultValue={sub?.journalIssn||''}/></label><label className="wide">关键词<input name="query" defaultValue={sub?.query||''}/></label><label>起始日期<input name="fromDate" type="date" defaultValue={fromDate} required/></label><label>结束日期<input name="untilDate" type="date" defaultValue={sub?.untilDate||''}/></label><label>文献范围<select name="typePolicy" defaultValue={sub?(sub.typePolicy||''):'article_review'}><option value="">全部类型</option><option value="article_review">研究论文 / 综述</option></select></label><label>计划频率（未连接）<select name="cadence" defaultValue={sub?.cadence||'weekly'}><option value="daily">每天</option><option value="weekly">每周</option></select></label></>;
}
export function createJournalsComponents(runtime,actions){
 let active=null,form=null;
 const sessionCurrent=(owner,epoch)=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 function disposePage(){if(!active)return;const view=active;active=null;view.observer.disconnect();view.unmount?.()}
 function disposeForm(){if(!form)return;const view=form;form=null;view.observer.disconnect();view.dialog.removeEventListener('close',view.close);view.unmount?.()}
 function render(parent){
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  if(active&&(active.parent!==parent||!active.node.isConnected||active.owner!==owner||active.epoch!==epoch))disposePage();
  if(!active){parent.append(runtime.topJournalPanel());const node=runtime.el('div','journal-configurations');node.style.display='contents';parent.append(node);const view={parent,node,owner,epoch};view.current=()=>active===view&&node.isConnected&&sessionCurrent(owner,epoch)&&runtime.route.view==='journals';view.observer=new MutationObserver(()=>{if(!node.isConnected&&active===view)disposePage()});view.observer.observe(document.body,{childList:true,subtree:true});active=view;runtime.mountDiscovery(parent)}
  if(active.current())active.unmount=mountReact(active.node,<Configurations runtime={runtime} actions={actions} current={active.current}/>);
 }
 function fields(sub,current){
  disposeForm();const parent=runtime.$('#fields'),dialog=runtime.$('#editor'),node=runtime.el('div');node.style.display='contents';parent.append(node);
  const view={node,dialog};view.close=()=>{if(form===view&&!dialog.open)disposeForm()};view.observer=new MutationObserver(()=>{if(!node.isConnected&&form===view)disposeForm()});view.observer.observe(document.body,{childList:true,subtree:true});dialog.addEventListener('close',view.close);form=view;flushSync(()=>{view.unmount=mountReact(node,<Fields sub={sub} fromDate={sub?.fromDate||new Date(Date.now()-30*864e5).toISOString().slice(0,10)} current={current}/>)});
 }
 return {render,fields,dispose:()=>{disposePage();disposeForm()}};
}
