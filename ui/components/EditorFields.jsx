import {useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact,unmountReact} from '../core/react-mount.jsx';
function EditorField({label,name,value,type,onReady}){
 const ref=useRef(null);useLayoutEffect(()=>{onReady(ref.current)},[onReady]);
 return <>{label}{type==='textarea'?<textarea ref={ref} name={name} defaultValue={value??''}/>:<input ref={ref} name={name} type={type} defaultValue={value??''}/>}</>;
}
function EditorSelect({label,name,options,value,onReady}){
 const ref=useRef(null);useLayoutEffect(()=>{onReady(ref.current)},[onReady]);
 return <>{label}<select ref={ref} name={name} defaultValue={String(value??options[0]?.[0]??'')}>{options.map(([key,text],index)=><option key={String(key)+':'+index} value={String(key)}>{text}</option>)}</select></>;
}
function EditorCheckboxes({name,label,options,values}){
 return <><div className="hint">{label}</div><div className="checks">{options.map(([value,text])=><label className="check" key={String(value)}><input type="checkbox" name={name} value={String(value)} defaultChecked={values.includes(String(value))}/><span>{text}</span></label>)}</div></>;
}
function EditorError({message}){const ref=useRef(null);useLayoutEffect(()=>{ref.current?.focus()},[]);return <p ref={ref} id="editorError" className="notice-box form-error" role="alert" tabIndex={-1}>{message}</p>}
export function createEditorFields(host){
 const roots=new Set(),selects=new Map();let errorRoot=null;
 function clearError(){if(errorRoot){unmountReact(errorRoot);errorRoot.remove();errorRoot=null}}
 function field(name,label,value='',type='text',wide=false){
  const wrapper=host.el('label',wide?'wide':'');host.$('#fields').append(wrapper);roots.add(wrapper);let input;
  // Existing feature forms immediately set native constraints and read FormData.
  flushSync(()=>mountReact(wrapper,<EditorField {...{name,label,value,type}} onReady={node=>{input=node}}/>));
  return input;
 }
 function selectField(name,label,options,value,parent=null){
  const wrapper=host.el('label');(parent||host.$('#fields')).append(wrapper);roots.add(wrapper);let select;
  const record={wrapper,name,label,options,value};
  flushSync(()=>mountReact(wrapper,<EditorSelect {...record} onReady={node=>{select=node}}/>));
  select.value=String(value??options[0]?.[0]??'');selects.set(select,record);return select;
 }
 function checkboxField(name,label,options,values=[]){
  const wrapper=host.el('div','wide');wrapper.setAttribute('role','group');wrapper.setAttribute('aria-label',label);
  host.$('#fields').append(wrapper);roots.add(wrapper);
  flushSync(()=>mountReact(wrapper,<EditorCheckboxes {...{name,label,options}} values={values.map(String)}/>));
  return wrapper;
 }
 function updateSelectOptions(select,options,value){
  const record=selects.get(select);if(!record||!record.wrapper.isConnected)return false;
  const selected=value===undefined?select.value:String(value);Object.assign(record,{options,value:selected});
  flushSync(()=>mountReact(record.wrapper,<EditorSelect {...record} onReady={()=>{}}/>));
  select.value=selected;return true;
 }
 function showError(message){
  clearError();errorRoot=host.el('div');const form=host.$('#editForm');form.insertBefore(errorRoot,form.querySelector('.modal-actions'));
  flushSync(()=>mountReact(errorRoot,<EditorError message={message}/>));
 }
 function dispose(){clearError();for(const root of roots){unmountReact(root);root.remove()}roots.clear();selects.clear()}
 return {field,checkboxField,selectField,updateSelectOptions,clearError,showError,dispose};
}
