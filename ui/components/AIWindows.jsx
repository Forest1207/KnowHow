import {useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../core/react-mount.jsx';
function Content({nodes}){const ref=useRef(null);useLayoutEffect(()=>{const host=ref.current;host.replaceChildren(...nodes);return ()=>host.replaceChildren()},[nodes]);return <div id="aiConfirmContent" ref={ref}/>}
function Confirmation({title,content,action,finish}){return <><div className="modal-head"><h2 id="aiConfirmTitle">{title}</h2><button type="button" id="closeAIConfirm" aria-label="关闭确认" onClick={()=>finish(false)}>×</button></div><Content nodes={content}/><div className="modal-actions"><button type="button" id="cancelAIConfirm" className="outline" onClick={()=>finish(false)}>取消</button><button type="button" id="acceptAIConfirm" className="primary" onClick={()=>finish(true)}>{action}</button></div></>}
const sessionCurrent=(runtime,view)=>!runtime.session.expired&&runtime.session.user?.id===view.owner&&runtime.session.epoch===view.epoch;
export function createAIConfirmation(runtime){
 let active=null;
 function finish(accepted,view=active){
  if(!view||active!==view)return;const valid=sessionCurrent(runtime,view)&&view.dialog.isConnected&&view.dialog.open;active=null;
  if(runtime.aiConfirmation===view.resolve)runtime.aiConfirmation=null;
  view.observer.disconnect();view.dialog.removeEventListener('cancel',view.cancel);view.dialog.removeEventListener('close',view.close);view.dialog.close();view.unmount?.();
  if(sessionCurrent(runtime,view)&&view.opener?.isConnected)view.opener.focus?.({preventScroll:true});view.resolve(Boolean(accepted&&valid));
 }
 function open(title,content,action){
  if(active||runtime.aiConfirmation||runtime.session.expired)return Promise.resolve(false);const dialog=runtime.$('#aiConfirm');if(!dialog){runtime.notify('确认对话框暂不可用，请刷新后重试',true);return Promise.resolve(false)}
  return new Promise(resolve=>{
   const view={dialog,resolve,owner:runtime.session.user?.id,epoch:runtime.session.epoch,opener:document.activeElement};active=view;runtime.aiConfirmation=resolve;
   view.cancel=event=>{event.preventDefault();finish(false,view)};view.close=()=>{if(!dialog.open)finish(false,view)};view.observer=new MutationObserver(()=>{if(!dialog.isConnected)finish(false,view)});view.observer.observe(document.body,{childList:true,subtree:true});dialog.addEventListener('cancel',view.cancel);dialog.addEventListener('close',view.close);
   try{flushSync(()=>{view.unmount=mountReact(dialog,<Confirmation title={title} content={content} action={action} finish={accepted=>finish(accepted,view)}/>)});dialog.showModal();dialog.querySelector('#cancelAIConfirm')?.focus()}catch(error){finish(false,view);runtime.notify(error.message||'无法打开确认窗口',true)}
  });
 }
 return {open,finish,dispose:()=>finish(false)};
}
function Unsaved({warning,result,metadata,current,close}){const input=useRef(null);return <><div className="modal-head"><h2 id="aiUnsavedTitle">解析完成，结果未保存</h2><button type="button" id="closeAIUnsaved" aria-label="关闭未保存结果" onClick={close}>×</button></div><p id="aiUnsavedWarning" className="notice-box" role="alert">{warning}</p><p id="aiUnsavedMeta" className="hint">{metadata}</p><label className="ai-unsaved-label" htmlFor="aiUnsavedResult">请复制并另行保存以下结果</label><textarea id="aiUnsavedResult" ref={input} readOnly spellCheck={false} value={result}/><div className="modal-actions"><button type="button" id="selectAIUnsaved" className="outline" onClick={()=>{if(current()){input.current.focus();input.current.select()}}}>选中全部结果</button><button type="button" id="dismissAIUnsaved" className="primary" onClick={close}>关闭并留在本页</button></div></>}
export function createUnsavedAIWindow(runtime){
 let active=null;
 function close(view=active){if(!view||view!==active)return;active=null;view.observer.disconnect();view.dialog.removeEventListener('close',view.closed);view.dialog.removeEventListener('cancel',view.cancel);view.dialog.close();view.unmount?.();if(sessionCurrent(runtime,view)&&view.opener?.isConnected)view.opener.focus?.({preventScroll:true})}
 function open(props){
  if(runtime.session.expired)return;close();const dialog=runtime.$('#aiUnsaved');if(!dialog)return;const view={dialog,owner:runtime.session.user?.id,epoch:runtime.session.epoch,opener:document.activeElement};active=view;
  const current=()=>active===view&&dialog.isConnected&&dialog.open&&sessionCurrent(runtime,view);view.closed=()=>{if(!dialog.open)close(view)};view.cancel=event=>{event.preventDefault();close(view)};view.observer=new MutationObserver(()=>{if(!dialog.isConnected)close(view)});view.observer.observe(document.body,{childList:true,subtree:true});dialog.addEventListener('close',view.closed);dialog.addEventListener('cancel',view.cancel);
  flushSync(()=>{view.unmount=mountReact(dialog,<Unsaved {...props} current={current} close={()=>close(view)}/>)});dialog.showModal();dialog.querySelector('#selectAIUnsaved')?.focus();
 }
 return {open,dispose:()=>close()};
}
