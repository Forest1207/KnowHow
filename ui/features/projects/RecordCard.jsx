import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';

function Sources({sources,host}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{
  const cleanups=sources.map(source=>host.projectSourceView(ref.current,source));
  return ()=>{queueMicrotask(()=>cleanups.forEach(dispose=>dispose?.()))};
 },[sources,host]);
 return <div className="project-record-sources" ref={ref}/>;
}
export function OriginalAccess({item,host}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{
  const control=host.oaControl(item);ref.current.append(control);
  return ()=>{control.remove();queueMicrotask(()=>host.disposeOriginalAccess(control))};
 },[item,host]);
 return <span ref={ref}/>;
}
function RecordCard({record,title,item,reading,assessment,overdue,compact,host,current,act}) {
 const linked=['item','note'].includes(record.kind);
 return <div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}>
  <strong>{host.projectKinds[record.kind]}</strong>
  {linked?<div className="project-record-source-title"><button type="button" className="text-btn" onClick={()=>act('source')}>{title}</button>
   {record.kind==='item'&&(item?<><OriginalAccess item={item} host={host}/><button type="button" className="outline" onClick={()=>act('reading')}>{reading}</button></>:<span className="hint">原资料不可用</span>)}
  </div>:<p className="project-record-text">{record.text}</p>}
  {record.kind==='task'&&<div className="project-record-task"><span className="pill">{record.status}</span>{record.dueDate&&<span className={overdue?'project-overdue':'hint'}>截止 {record.dueDate}</span>}</div>}
  {!compact&&record.sources?.length>0&&<Sources sources={record.sources} host={host}/>}
  {assessment&&<p className="hint">{assessment}</p>}
  <div className="project-actions">
   {['claim','evidence'].includes(record.kind)&&<button type="button" className="text-btn" onClick={()=>act('assess')}>评估</button>}
   <button type="button" className="text-btn" onClick={()=>act('pin')}>添加到画布</button>
   {!linked&&<button type="button" className="text-btn" onClick={()=>act('edit')}>编辑</button>}
   <button type="button" className="text-btn" onClick={()=>act('delete')}>{linked?'解除关联':'删除'}</button>
  </div>
 </div>;
}
export function renderRecordCard(root,props){return mountReact(root,<RecordCard {...props}/>)}
export const disposeRecordCard=unmountReact;
