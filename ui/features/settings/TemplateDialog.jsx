import {FixedRules} from '../../components/AIRules.jsx';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';

function Dialog({config,view}){const {title,labelText,text,maxChars,code,readonly,onClose,onEdit,onReset,onCancel,onSave}=config;return <><div className="modal-head"><h2>{title}</h2><button type="button" className="icon-button" aria-label={readonly?'关闭模板预览':'关闭模板编辑'} onClick={()=>view.invoke(onClose)}>×</button></div><label className="analysis-template-label">{labelText}<textarea ref={node=>view.attachInput(node)} className={'analysis-template-input'+(code?' request-template-input':'')} defaultValue={text} maxLength={maxChars} spellCheck={false} rows={code?20:18} readOnly={readonly} wrap={code?'off':undefined} aria-label={labelText} onCompositionStart={()=>view.setComposing(true)} onCompositionEnd={()=>view.setComposing(false)}/></label><div className="modal-actions">{readonly?<><button type="button" onClick={()=>view.invoke(onClose)}>关闭</button><button type="button" className="primary" onClick={()=>view.invoke(onEdit)}>编辑</button></>:<><button type="button" className="text-btn" onClick={()=>view.invoke(onReset)}>恢复默认</button><button type="button" onClick={()=>view.invoke(onCancel)}>取消</button><button type="button" className="primary" onClick={()=>view.invoke(onSave)}>保存</button></>}</div></>}
export function createTemplateViews(runtime){
 const dialogs=new Map(),rulesViews=new Set();let version=0;
 function disposeDialog(dialog){const view=dialogs.get(dialog);if(!view)return;dialogs.delete(dialog);view.observer.disconnect();dialog.removeEventListener('cancel',view.cancel);dialog.removeEventListener('close',view.close);view.unmount?.()}
 function create(config){
  const dialog=config.existingDialog||runtime.el('dialog','analysis-template-dialog');disposeDialog(dialog);const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  const view={composing:false,connected:dialog.isConnected};view.current=()=>dialogs.get(dialog)===view&&dialog.isConnected&&dialog.open&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
  view.attachInput=node=>{view.input=node};view.setComposing=value=>{view.composing=value};
  view.invoke=fn=>{if(view.current()&&!view.composing&&!runtime.workspace.busy)void fn?.()};view.cancel=event=>{event.preventDefault();view.invoke(config.onClose)};view.close=()=>{if(!dialog.open)disposeDialog(dialog)};
  view.observer=new MutationObserver(()=>{if(dialog.isConnected)view.connected=true;else if(view.connected)disposeDialog(dialog)});view.observer.observe(document.body,{childList:true,subtree:true});dialog.addEventListener('cancel',view.cancel);dialog.addEventListener('close',view.close);dialogs.set(dialog,view);dialog.setAttribute('aria-label',config.title);
  flushSync(()=>{view.unmount=mountReact(dialog,<Dialog key={++version} config={config} view={view}/>)});return {dialog,input:view.input};
 }
 function appendRules(parent,rules){const details=runtime.el('details','ai-input-preview');parent.append(details);const view={connected:details.isConnected};view.dispose=()=>{view.observer.disconnect();view.unmount?.();rulesViews.delete(view)};view.observer=new MutationObserver(()=>{if(details.isConnected)view.connected=true;else if(view.connected)view.dispose()});view.observer.observe(document.body,{childList:true,subtree:true});rulesViews.add(view);flushSync(()=>{view.unmount=mountReact(details,<FixedRules rules={rules}/>)});}
 return {create,appendRules,composing:dialog=>!!dialogs.get(dialog)?.composing,dispose(){for(const dialog of dialogs.keys())disposeDialog(dialog);for(const view of rulesViews)view.dispose()}};
}
