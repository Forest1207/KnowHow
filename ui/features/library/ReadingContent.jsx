import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
import {bulletinEditorial} from '../bulletin/model.mjs';
function NoteContent({text,noteLines,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{const node=ref.current;node.replaceChildren(...noteLines(text));return ()=>node.replaceChildren()},[text,noteLines]);
 return <div ref={ref} onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}/>;
}
function ReadingContent({item,noteLines,current}){
 const editorial=bulletinEditorial(item.note),abstract=String(item.abstract||'').trim();
 const comparable=value=>String(value||'').replace(/\s+/g,' ').trim();
 const showAbstract=abstract&&item.provenance?.source!=='wechat'&&(!editorial||comparable(abstract)!==comparable(editorial['中文摘要']));
 return <>{showAbstract&&<div className="detailblock"><h3>摘要</h3><p>{abstract}</p></div>}
  {editorial?['中文摘要','核心发现','简评','适合读者'].filter(heading=>editorial[heading]).map(heading=><div className="detailblock" key={heading}><h3>{heading}</h3><p>{editorial[heading]}</p></div>):item.note&&<div className="detailblock"><h3>我的笔记</h3><NoteContent text={item.note} noteLines={noteLines} current={current}/></div>}
 </>;
}
export function renderVersionHistory(container,versions){return mountReact(container,<>{versions.map((version,index)=><p key={index} className="hint">{typeof version==='string'?version:JSON.stringify(version)}</p>)}</>)}
export const disposeVersionHistory=unmountReact;
export function createReadingContentController(runtime){
 const views=new Map();
 function renderReadingContent(parent,item){
  let view=views.get(parent);
  if(view&&(view.id!==item.id||view.owner!==runtime.session.user?.id||view.epoch!==runtime.session.epoch)){view.dispose();view=null}
  if(!view){
   const root=runtime.el('div','library-reading-content'),owner=runtime.session.user?.id,epoch=runtime.session.epoch;parent.append(root);
   view={root,id:item.id,owner,epoch};views.set(parent,view);
   const sameSession=()=>views.get(parent)===view&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
   const current=()=>sameSession()&&root.isConnected;
   const paint=item=>mountReact(root,<ReadingContent item={item} noteLines={runtime.noteLines} current={current}/>);
   view.update=item=>{if(current()&&item.id===view.id)paint(item)};
   view.dispose=()=>{if(views.get(parent)!==view)return;unmountReact(root);root.remove();views.delete(parent)};
   paint(item);
  }else view.update(item);
  return view;
 }
 function disposeViews(){for(const view of [...views.values()])view.dispose()}
 return {renderReadingContent,disposeViews};
}
