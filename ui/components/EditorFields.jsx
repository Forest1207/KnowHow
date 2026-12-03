import {useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact,unmountReact} from '../core/react-mount.jsx';
function EditorField({label,name,value,type,onReady}){
 const ref=useRef(null);useLayoutEffect(()=>{onReady(ref.current)},[onReady]);
 return <>{label}{type==='textarea'?<textarea ref={ref} name={name} defaultValue={value??''}/>:<input ref={ref} name={name} type={type} defaultValue={value??''}/>}</>;
}
function EditorError({message}){const ref=useRef(null);useLayoutEffect(()=>{ref.current?.focus()},[]);return <p ref={ref} id="editorError" className="notice-box form-error" role="alert" tabIndex={-1}>{message}</p>}
export function createEditorFields(host){
 const roots=new Set();let errorRoot=null;
 function clearError(){if(errorRoot){unmountReact(errorRoot);errorRoot.remove();errorRoot=null}}
 function field(name,label,value='',type='text',wide=false){
  const wrapper=host.el('label',wide?'wide':'');host.$('#fields').append(wrapper);roots.add(wrapper);let input;
  // Existing feature forms immediately set native constraints and read FormData.
  flushSync(()=>mountReact(wrapper,<EditorField {...{name,label,value,type}} onReady={node=>{input=node}}/>));
  return input;
 }
 function showError(message){
  clearError();errorRoot=host.el('div');const form=host.$('#editForm');form.insertBefore(errorRoot,form.querySelector('.modal-actions'));
  flushSync(()=>mountReact(errorRoot,<EditorError message={message}/>));
 }
 function dispose(){clearError();for(const root of roots){unmountReact(root);root.remove()}roots.clear()}
 return {field,clearError,showError,dispose};
}
