import {useEffect,useRef,useState} from 'react';
import {createRoot,Root} from 'react-dom/client';
import {sessionStore} from '../core/store';
type Options={title:string;message?:string;value?:string;confirmLabel?:string;destructive?:boolean};
let root:Root|null=null,host:HTMLElement|null=null,settle:((value:string|null)=>void)|null=null;
function PromptDialog({options,done}:{options:Options;done:(value:string|null)=>void}){
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),[value,setValue]=useState(options.value||'');
 useEffect(()=>{const element=dialog.current!,focused=document.activeElement as HTMLElement;const session=sessionStore.getSnapshot();element.showModal();input.current?.select();const unsub=sessionStore.subscribe(()=>{const next=sessionStore.getSnapshot();if(next.epoch!==session.epoch||next.expired)done(null)});return()=>{unsub();element.close();if(focused?.isConnected)focused.focus()}},[]);
 return <dialog ref={dialog} className="workbench-dialog" aria-labelledby="workbenchDialogTitle" onCancel={event=>{event.preventDefault();done(null)}}><form onSubmit={event=>{event.preventDefault();done(options.value===undefined?'confirmed':value.trim())}}><div className="dialog-head"><h2 id="workbenchDialogTitle">{options.title}</h2><button type="button" className="icon-button" aria-label="关闭" onClick={()=>done(null)}>×</button></div>{options.message&&<p>{options.message}</p>}{options.value!==undefined&&<label>{options.title}<input ref={input} value={value} maxLength={2000} required onChange={event=>setValue(event.target.value)}/></label>}<div className="dialog-actions"><button type="button" className="outline" onClick={()=>done(null)}>取消</button><button type="submit" className={options.destructive?'danger':'primary'} disabled={options.value!==undefined&&!value.trim()}>{options.confirmLabel||'确定'}</button></div></form></dialog>;
}
export function promptDialog(options:Options):Promise<string|null>{
 settle?.(null);
 if(!host){host=document.createElement('div');host.dataset.allowWhileBusy='true';document.body.appendChild(host);root=createRoot(host)}
 return new Promise(resolve=>{const done=(value:string|null)=>{if(settle!==done)return;settle=null;host?.querySelector<HTMLDialogElement>('dialog')?.close();root!.render(null);resolve(value)};settle=done;root!.render(<PromptDialog key={crypto.randomUUID()} options={options} done={done}/>)});
}
