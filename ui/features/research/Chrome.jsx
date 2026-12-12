import {useLayoutEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
import {createConversationManagement} from './conversation-management.js';

function Toolbar({host,management,current,togglePapers}){
 const [busy,setBusy]=useState(false),conversation=host.researchConversation;
 const manage=async kind=>{if(!current()||busy)return;setBusy(true);try{await management[kind](current)}finally{if(current())setBusy(false)}};
 return <><button type="button" className="icon-button research-sidebar-toggle" aria-label="展开对话记录" onClick={()=>{if(current())host.$('#menuToggle')?.click()}}>☰</button><div><h2>{conversation?.title||'新对话'}</h2></div>
  {conversation&&<details className="research-conversation-menu" data-research-key={'conversation-menu:'+conversation.id}><summary aria-label="对话操作" title="对话操作">···</summary><button type="button" className="text-btn" disabled={busy||host.researchPending||host.researchLoading} onClick={()=>void manage('rename')}>重命名</button>{[['markdown','导出 Markdown'],['json','导出完整会话 JSON']].map(([format,label])=><a key={format} className="text-btn" href={'/api/research/conversations/'+encodeURIComponent(conversation.id)+'/export?format='+format} download={'conversation.'+(format==='json'?'json':'md')} onClick={e=>{if(!current())e.preventDefault()}}>{label}</a>)}<button type="button" className="text-btn" disabled={busy||host.researchPending||host.researchLoading} onClick={()=>void manage('remove')}>删除对话</button></details>}
  {host.researchSession&&<button type="button" className="research-papers-toggle" aria-expanded={!!host.researchPapersOpen} onClick={()=>{if(!current())return;togglePapers()}}>文献 · {host.researchSession.candidates?.length||0}</button>}
 </>;
}
function NativeProcess({node}){const ref=useRef(null);useLayoutEffect(()=>{if(node)ref.current.append(node);return()=>node?.remove()},[node]);return node?<div ref={ref} style={{display:'contents'}}/>:null}
function Pending({host,ports,current,process}){
 const id=host.researchConversation.id,requestId=host.researchConversation.pending.requestId;
 const valid=()=>current()&&!host.researchLoading&&host.researchConversation?.pending?.requestId===requestId;
 const run=action=>{if(valid())void Promise.resolve().then(()=>{if(valid())return action()}).catch(error=>{if(current())host.notify(error.message,true)})};
 return <><p className="hint">{host.researchObserver?'正在恢复结果…':'正在处理上一条消息'}</p><button type="button" className="outline" disabled={host.researchLoading} onClick={()=>run(()=>ports.restoreResearchConversation(id))}>刷新结果</button><NativeProcess node={process}/>{ports.researchPendingIsStale()&&<button type="button" className="outline" disabled={host.researchLoading||Boolean(host.researchObserver)} onClick={()=>run(()=>ports.recoverResearchPending())}>恢复结果</button>}</>;
}
export function createResearchChrome(host,ports){
 const management=createConversationManagement(host),roots=new Map();let observer=null;
 function mount(tag,className,render){
  const node=host.el(tag,className),owner=host.session.user?.id,epoch=host.session.epoch,researchEpoch=host.researchEpoch,conversation=host.researchConversation?.id;
  const view={connected:false,disposed:false,current:()=>!view.disposed&&node.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchConversation?.id===conversation&&(host.route.view==='subscriptions'||host.researchInlineOpen),dispose(){if(view.disposed)return;view.disposed=true;roots.delete(node);view.unmount?.();if(!roots.size){observer?.disconnect();observer=null}}};
  roots.set(node,view);if(!observer){observer=new MutationObserver(records=>{for(const [node,view] of roots){if(records.some(record=>[...record.addedNodes].some(added=>added===node||added.contains?.(node))))view.connected=true;if(node.isConnected)view.connected=true;else if(view.connected)view.dispose()}});observer.observe(document.body,{childList:true,subtree:true})}
  flushSync(()=>{view.unmount=mountReact(node,render(view.current))});return node;
 }
 return {
  toolbar:()=>mount('div','research-toolbar',current=><Toolbar host={host} togglePapers={()=>{host.researchPapersOpen=!host.researchPapersOpen;host.researchRefresh();if(host.researchPapersOpen)host.$('#researchPapers')?.focus({preventScroll:true})}} management={management} current={current}/>),
  hero:()=>mount('div','research-hero',()=> <h2>你想研究什么问题？</h2>),
  status(){const node=mount('p','research-status',()=>host.researchLoading?'正在恢复对话…':host.researchStage==='reading'?'正在提取附件文字…':host.researchStage==='importing'?'正在入库…':host.researchMode==='search'?'正在检索并整理文献…':'正在回复…');node.setAttribute('role','status');node.setAttribute('aria-live','polite');return node},
  pending(){const process=host.researchObserver&&host.researchConversation.pending.process?ports.researchProcessPanel(host.researchConversation.pending.process,{live:true,key:'pending:'+host.researchConversation.pending.requestId}):null;return mount('div','research-pending',current=><Pending host={host} ports={ports} current={current} process={process}/>)},
  error(){const id=host.researchUncertainId||host.researchConversation?.id;const node=mount('div','research-error',current=><><p>{host.researchError}</p><button type="button" className="text-btn" onClick={()=>{if(current())window.openSettingsPanel?.('ai')}}>管理 AI 服务</button>{id&&<button type="button" className="text-btn" onClick={()=>{if(current())void Promise.resolve().then(()=>{if(current())return ports.restoreResearchConversation(id)}).catch(error=>{if(current())host.notify(error.message,true)})}}>刷新结果</button>}</>);node.setAttribute('role','alert');return node},
  paperHeader:()=>mount('div','research-papers-head',current=><><strong>文献 · {host.researchSession.candidates?.length||0} 篇</strong><button type="button" className="icon-button" aria-label="关闭文献面板" onClick={()=>{if(current()){host.researchPapersOpen=false;host.researchRefresh()}}}>×</button></>),
  dispose(){for(const view of [...roots.values()])view.dispose()}
 };
}
