import {useLayoutEffect,useRef,useState} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
import {OriginalAccess} from './RecordCard.jsx';
function ProjectSources({items,notes,reading,stats,host,act}) {
 return <>
  <p className="hint">已读 {stats.read}/{stats.total} 篇；同一文献跨问题只统计一次。</p>
  {items.map(item=><article className="panel" key={item.id}><button type="button" className="text-btn" onClick={()=>act('item',item.id)}>{item.title}</button><button type="button" className="outline" onClick={()=>act('reading',item.id)}>{reading.find(entry=>entry.itemId===item.id)?.status||'未读'}</button><OriginalAccess item={item} host={host}/></article>)}
  {notes.map(({record,title})=><article className="panel" key={record.sourceId}><strong>笔记</strong><button type="button" className="text-btn" onClick={()=>act('note',record.sourceId)}>{title}</button></article>)}
  {!items.length&&!notes.length&&<div className="empty"><h3>暂无关联资料</h3><p>在研究问题下关联文献或笔记。</p></div>}
 </>;
}
function Task({topic,question,record,renderRecord}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{const node=ref.current,dispose=renderRecord(node,topic,question,record);return ()=>{node.replaceChildren();queueMicrotask(()=>dispose?.())}},[topic,question,record,renderRecord]);
 return <div><p className="hint">{question?.text||''}</p><div ref={ref}/></div>;
}
function ProjectTasks({topic,data,statuses,today,initialFilter,renderRecord,act}) {
 const [filter,setFilter]=useState(initialFilter);
 return <><select aria-label="任务筛选" value={filter} onChange={event=>{const next=event.target.value;if(act('filter',next))setFilter(next)}}><option value="all">全部任务</option><option value="open">未完成</option><option value="overdue">已逾期</option></select>
  {statuses.map(status=>{
   const records=data.records.filter(record=>record.kind==='task'&&record.status===status&&(filter==='all'||(!['已完成','已取消'].includes(record.status)&&(filter!=='overdue'||record.dueDate&&record.dueDate<today)))).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
   return <section className="detailblock" key={status}><h3>{status}</h3>{records.map(record=><Task key={record.id} topic={topic} question={data.questions.find(question=>question.id===record.questionId)} record={record} renderRecord={renderRecord}/>)}{!records.length&&<p className="hint">暂无任务</p>}</section>;
  })}
 </>;
}
export function renderCollection(root,kind,props,current){const Component=kind==='sources'?ProjectSources:ProjectTasks;return mountReact(root,<div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}><Component {...props}/></div>)}
export const disposeCollection=unmountReact;
