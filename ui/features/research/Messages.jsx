import {useLayoutEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';

function NativeNodes({nodes,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{ref.current.append(...nodes.filter(Boolean));return()=>{for(const node of nodes)node?.remove()}},[nodes]);
 return <div ref={ref} style={{display:'contents'}} onClickCapture={e=>{if(!current()){e.preventDefault();e.stopPropagation()}}}/>;
}
export function Bubble({text,file}){return <div className="research-user">{file&&<div className="research-file research-file-sent">{file}</div>}<div className="research-bubble">{text}</div></div>}
function Bulb(){return <svg viewBox="0 0 24 24" className="research-followups-icon" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>}
function Followups({host,turn,select,current,onToggle}){
 const [open,setOpen]=useState(host.researchFollowupsOpen);
 const context=useRef({conversationId:host.researchConversation?.id,epoch:host.researchEpoch,sessionEpoch:host.session.epoch,owner:host.session.user?.id}).current;
 const answers=[...new Set(turn.answer.followUps.filter(text=>typeof text==='string'&&text.trim()&&!/[<>]|\[\d+\]/.test(text)&&text.trim().length<=180).map(text=>text.trim()))].slice(0,3);
 if(!answers.length)return null;
 return <div className="research-followups"><button type="button" className="research-followups-head" aria-expanded={!!open} onClick={()=>{if(!current())return;onToggle(!open);setOpen(!open)}}><Bulb/><span>后续问题</span><span className="research-followups-chevron">{open?'⌃':'⌄'}</span></button><div className="research-followup-list" hidden={!open}>{answers.map(text=><button type="button" key={text} className="research-followup" disabled={host.workspace.busy||host.session.expired||host.researchPending||host.researchLoading||Boolean(host.researchUncertainId||host.researchConversation?.pending)} onClick={()=>{if(current())select(turn.id,text,context)}}><span className="research-followup-arrow">↳</span>{text}</button>)}</div></div>;
}
function BranchActions({host,turn,actions}){
 const branches=host.researchConversation?.branches||[],parent=branches.find(x=>x.id===turn.id)?.parentId||null,siblings=branches.filter(b=>b.parentId===parent);
 return <div className="research-turn-actions">{siblings.length>1&&<select aria-label="回答分支" defaultValue={turn.id} disabled={host.researchPending} onChange={e=>actions.branch(e.currentTarget.value)}>{siblings.map((b,i)=><option key={b.id} value={b.id}>{i+1} / {siblings.length} · {b.question.slice(0,25)}</option>)}</select>}{[['编辑问题',true],[turn.status==='error'?'重试':'重新生成',false]].map(([label,edit])=><button type="button" key={label} className="text-btn" disabled={host.researchPending} onClick={()=>actions.revise(edit)}>{label}</button>)}</div>;
}
function Turn({host,turn,process,answerBody,evidence,note,select,current,actions,onToggle}){
 if(turn.answer?.silent===true)return <><Bubble text={turn.question} file={turn.fileName}/><NativeNodes nodes={[process]} current={current}/></>;
 const citations=Array.isArray(turn.answer?.citations)?turn.answer.citations:[];
 return <><Bubble text={turn.question} file={turn.fileName}/><div className="research-reply">
  <div className="research-assistant-label"><img className="research-assistant-avatar kh-logo" src="/knowhow-logo.png" alt="" width="22" height="22"/><span>KnowHow</span></div>
  <NativeNodes nodes={[process,answerBody]} current={current}/>
  {!!citations.length&&<details className="research-answer-sources"><summary className="research-sources-toggle"><span>{turn.action==='web'?'网页来源':'参考文献'} ({citations.length})</span><span className="research-sources-chevron">⌄</span></summary><NativeNodes nodes={[...evidence.values()]} current={current}/></details>}
  {turn.status==='complete'&&turn.id===host.researchConversation?.turns?.at(-1)?.id&&Array.isArray(turn.answer?.followUps)&&<Followups onToggle={onToggle} host={host} turn={turn} select={select} current={current}/>}
  {note&&<div className="research-save-actions"><NativeNodes nodes={[note]} current={current}/><button type="button" className="text-btn" onClick={actions.save}>保存到研究项目</button></div>}
  <BranchActions host={host} turn={turn} actions={actions}/>
 </div></>;
}
function Stream({job,current,host}){return <><p className="research-status" role="status" aria-live="polite">{job?.phase||'等待生成'}</p><div id="researchStreamingText" className="research-answer-text research-stream-text">{job?.text||''}</div><p className="hint">生成中</p><button type="button" className="text-btn" onClick={()=>{if(!current())return;const scroll=host.$('#researchScroll');if(scroll)scroll.scrollTop=scroll.scrollHeight}}>回到最新</button></>}

export function createMessageComponents(host){
 const roots=new Map();let observer=null,stream=null;
 function watch(){if(observer)return;observer=new MutationObserver(records=>{for(const [node,view] of roots){if(records.some(record=>[...record.addedNodes].some(added=>added===node||added.contains?.(node))))view.connected=true;if(node.isConnected)view.connected=true;else if(view.connected)view.dispose()}});observer.observe(document.body,{childList:true,subtree:true})}
 function mount(node,render,extra=()=>true){
  const owner=host.session.user?.id,epoch=host.session.epoch,researchEpoch=host.researchEpoch,conversation=host.researchConversation?.id;
  const view={connected:false,disposed:false,unmount:null,current:()=>!view.disposed&&node.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchConversation?.id===conversation&&(!host.route||(host.route.view==='subscriptions'||host.researchInlineOpen))&&extra(),update:()=>flushSync(()=>{view.unmount=mountReact(node,render(view.current))}),dispose(){if(view.disposed)return;view.disposed=true;roots.delete(node);view.unmount?.();if(!roots.size){observer?.disconnect();observer=null}if(stream===view)stream=null}};
  roots.set(node,view);watch();view.update();return view;
 }
 return {
  bubble(text,file){const node=host.el('div');node.style.display='contents';mount(node,()=> <Bubble text={text} file={file}/>);return node},
  turn(node,props,createActions){mount(node,current=><Turn {...props} onToggle={value=>{host.researchFollowupsOpen=value}} host={host} current={current} actions={createActions(current)}/>);},
  stream(){const node=host.el('section','research-stream'),id=host.researchActiveJob?.id;stream=mount(node,current=><Stream job={host.researchActiveJob} current={current} host={host}/>,()=>host.researchActiveJob?.id===id);return node},
  updateStream(){if(!stream?.current())return;const scroll=host.$('#researchScroll'),follow=scroll&&scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<100;stream.update();if(follow)scroll.scrollTop=scroll.scrollHeight}
 };
}
