import {createRoot,type Root} from 'react-dom/client';
export type NoteStatusProps={text:string;error:boolean;count:number;actions:{label:string;run:()=>void}[]};
export function NoteStatus({text,error,count,actions}:NoteStatusProps){
 return <><span className={'note-state'+(error?' note-error':'')} role="status" aria-live="polite">{text}</span>{actions.map(action=><button key={action.label} type="button" className="text-btn" onClick={action.run}>{action.label}</button>)}<span className="note-count">{count} 字</span></>;
}
const roots=new WeakMap<HTMLElement,Root>();
export function mountNoteStatus(host:HTMLElement,props:NoteStatusProps){let root=roots.get(host);if(!root){root=createRoot(host);roots.set(host,root)}root.render(<NoteStatus {...props}/>)}

export function disposeNoteStatus(host:HTMLElement){const root=roots.get(host);if(root){root.unmount();roots.delete(host)}}
