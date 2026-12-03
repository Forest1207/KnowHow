import {useLayoutEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';

function AnswerStyle({create,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{const node=create(current);ref.current.append(node);return()=>node.remove()},[create,current]);
 return <div ref={ref} style={{display:'contents'}}/>;
}
function Composer({host,ports,current,answerStylePicker}){
 const [draft,setDraft]=useState(host.researchQuestion),[menu,setMenu]=useState(host.researchMenu||'');
 const fileInput=useRef(null),composing=useRef(false);
 const run=action=>{if(current())action()};
 const changeMenu=value=>run(()=>{host.researchMenu=value;setMenu(value)});
 const binding=host.researchConversation?.projectBinding||host.projectRequest().projectBinding;
 const project=host.workspace.data.topics.find(t=>t.id===binding?.id);
 const active=host.researchProviders?.find(p=>p.active),file=host.researchFile,attachment=host.researchConversation?.attachment;
 const disabled=!host.researchActiveJob&&(host.researchPending||host.researchLoading||!(draft.trim()||file));
 return <section className="composer research-composer" id="researchForm">
  {!!host.researchFocus.size&&<div className="research-focus-summary"><span className="research-focus-chip"><span>关注 {host.researchFocus.size} 篇文献</span><button type="button" className="icon-button" aria-label="取消关注全部文献" onClick={()=>run(()=>{host.researchFocus.clear();host.researchRefresh()})}>×</button></span></div>}
  {attachment&&!file&&<p className="research-focus-summary">附件：{attachment.fileName||attachment.name||'文字摘录'}</p>}
  {binding&&<p className="research-focus-summary">{[project?.title,project?.project?.questions?.find(q=>q.id===binding.questionId)?.text].filter(Boolean).join(' · ')}</p>}
  {file&&<div className="research-file"><span className="research-file-icon">{/\.pdf$/i.test(file.name)?'PDF':'TXT'}</span><span className="research-file-name">{file.name}</span><button type="button" className="icon-button" aria-label={'移除文件 '+file.name} disabled={host.researchPending} onClick={()=>run(()=>{if(host.researchFile!==file)return;host.researchFile=null;host.researchRefresh()})}>×</button></div>}
  {host.researchStage==='reading'&&<div className="research-file research-status" role="status">正在读取文件…</div>}
  <textarea id="researchQuestion" className="research-query" defaultValue={draft} rows={1} maxLength={2000} placeholder={host.researchStage==='responding'?'输入下一条消息':'发送消息'} aria-label="研究问题" disabled={host.researchNavigationBlocked()||host.researchLoading}
   onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
   onInput={e=>run(()=>{host.researchQuestion=e.currentTarget.value;host.researchMode='auto';setDraft(e.currentTarget.value)})}
   onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!composing.current){e.preventDefault();run(()=>ports.aiResearchSearch())}}}/>
  <div className="composer-actions research-bar">
   <div className="research-menu-wrap">
    <button type="button" id="researchAdd" className="icon-button research-add" aria-label="添加" aria-expanded={menu==='add'} disabled={host.researchPending} onClick={()=>changeMenu(menu==='add'?'':'add')}>＋</button>
    <input ref={fileInput} type="file" hidden id="researchFileInput" accept=".pdf,.txt,.md,.tex,.bib,application/pdf,text/plain,text/markdown" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)run(()=>ports.attachResearchFile(file))}}/>
    {menu==='add'&&<div className="research-menu"><button type="button" id="researchUpload" className="research-menu-item" onClick={()=>run(()=>{changeMenu('');fileInput.current?.click()})}><span className="research-menu-glyph">⎘</span><span>上传文件</span></button></div>}
   </div>
   <details className="research-composer-options" data-research-key="composer-options"><summary>模型与回答方式</summary>
    <div className="research-menu-wrap research-model-wrap"><button type="button" id="researchModel" className="research-model" aria-label="AI 模型" aria-expanded={menu==='model'} disabled={host.researchPending} onClick={()=>run(()=>{const next=menu==='model'?'':'model';changeMenu(next);if(next)ports.loadResearchProviders()})}>{active?active.model:'选择模型'}</button>
     {menu==='model'&&<div className="research-menu">{!host.researchProviders?<p className="hint">正在读取…</p>:<>{host.researchProviders.filter(p=>p.hasKey).map((p,i)=><button type="button" key={p.id||i} className={'research-menu-item'+(p.active?' active':'')} onClick={()=>run(()=>ports.switchResearchProvider(p))}><span className="research-menu-label">{p.model}</span><span className="research-menu-value">{p.name+(p.active?' ✓':'')}</span></button>)}{!host.researchProviders.some(p=>p.hasKey)&&<p className="hint">还没有可用的 AI 服务</p>}</>}<button type="button" className="research-menu-item research-menu-manage" onClick={()=>run(()=>{changeMenu('');window.openSettingsPanel?.('ai')})}>管理 AI 服务…</button></div>}
    </div>
    <AnswerStyle create={answerStylePicker} current={current}/>
   </details>
   <button type="button" id="aiResearchSearch" className="send-button" disabled={disabled} aria-label={host.researchActiveJob?'停止生成':'发送消息并使用配置的模型'} onClick={()=>run(()=>host.researchActiveJob?ports.stopResearchJob():ports.aiResearchSearch())}>{host.researchActiveJob?'■':host.researchPending?'…':'↑'}</button>
  </div>
 </section>;
}
export function mountComposer(dock,host,ports,answerStylePicker){
 const owner=host.session.user?.id,epoch=host.session.epoch,researchEpoch=host.researchEpoch,conversation=host.researchConversation?.id;
 let disposed=false,connected=false;
 const current=()=>!disposed&&dock.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchConversation?.id===conversation&&(!host.route||host.route.view==='subscriptions');
 let unmount;
 // The native refresh restores selection immediately after render returns.
 flushSync(()=>{unmount=mountReact(dock,<Composer host={host} ports={ports} current={current} answerStylePicker={answerStylePicker}/>)});
 const observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node===dock||node.contains?.(dock))))connected=true;if(dock.isConnected){connected=true;return}if(connected){disposed=true;observer.disconnect();unmount()}});
 observer.observe(document.body,{childList:true,subtree:true});
}
