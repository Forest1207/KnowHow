import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
import {oneSearchPhrase,searchHitRanges,searchHitSnippet} from '../../core/search.mjs';
function Highlight({text='',terms}){const value=String(text),parts=[];let end=0;for(const [start,next] of searchHitRanges(value,terms)){parts.push(value.slice(end,start),<mark className="search-hit" key={start}>{value.slice(start,next)}</mark>);end=next}return <>{parts}{value.slice(end)}</>}
function SourceLink({url,label,actions}){const ref=useRef(null);useLayoutEffect(()=>{const node=ref.current;if(node){actions.bindLink(node,url);return ()=>{node.onclick=null}}},[actions,url]);return actions.safeURL(url)?<a ref={ref} href={url} target="_blank" rel="noopener noreferrer">{label}</a>:null}
function Candidate({candidate,terms,adding,actions}){
 const original=candidate.url||(candidate.doi?'https://doi.org/'+candidate.doi:''),oa=useRef(null);
 useLayoutEffect(()=>actions.mountOriginal(oa.current,candidate),[actions,candidate]);
 const hit=searchHitSnippet(terms,candidate.doi,candidate.pmid,candidate.pmcid,candidate.isbn,candidate.arxiv,candidate.url);
 return <div className="identifier-result"><strong><Highlight text={candidate.title} terms={terms}/></strong><p className="hint"><Highlight text={[candidate.authors,candidate.date].filter(Boolean).join(' · ')} terms={terms}/></p>
  {hit&&<p className="identifier-abstract search-hit-context"><Highlight text={hit} terms={terms}/></p>}{candidate.abstract&&<p className="identifier-abstract"><Highlight text={searchHitSnippet(terms,candidate.abstract)||candidate.abstract.slice(0,240)+(candidate.abstract.length>240?'…':'')} terms={terms}/></p>}{(candidate.oa||candidate.pdfUrl)&&<span className="identifier-oa">开放获取</span>}
  <div className="identifier-actions"><button type="button" className="outline" disabled={adding} onClick={()=>actions.add(candidate)}>{candidate.oa||candidate.pdfUrl?'添加并下载全文':'添加到文库'}</button><span ref={oa}/><SourceLink url={original} label="打开原文" actions={actions}/>{candidate.pdfUrl&&candidate.pdfUrl!==original&&<SourceLink url={candidate.pdfUrl} label="打开 PDF" actions={actions}/>}</div>
 </div>;
}
function IdentifierMenu({state,actions}){
 const composing=useRef(false),input=useRef(null);
 useLayoutEffect(()=>actions.bindInput(input.current),[actions]);
 return <><form className="identifier-form" onSubmit={event=>{event.preventDefault();if(!composing.current)void actions.lookup()}}><input ref={input} placeholder="ISBN、DOI、PMID、arXiv ID 或 ADS Bibcode" aria-label="文献标识符" autoComplete="off" spellCheck={false} value={state.query} onInput={event=>actions.change(event.currentTarget.value)} onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}} onKeyDown={event=>{if(event.key==='Enter'&&(event.nativeEvent.isComposing||event.keyCode===229||composing.current))event.preventDefault()}}/><button type="submit" className="outline" disabled={!state.query.trim()}>{state.loading?'检索中…':'检索'}</button></form>
  <p className="hint identifier-status" aria-live="polite" hidden={!state.status}>{state.status}</p><div className="identifier-results" aria-live="polite">{state.candidates.map((candidate,index)=><Candidate key={candidate.id||JSON.stringify([candidate.doi,candidate.pmid,candidate.title,index])} candidate={candidate} terms={state.terms} adding={state.adding} actions={actions}/>)}</div>
 </>;
}
export function createIdentifierMenu(host,menu,panel,onAdd){
 const owner=host.session.user?.id,epoch=host.session.epoch,state={query:'',status:'',candidates:[],terms:[],loading:false,adding:false};let generation=0,disposed=false,input=null;
 const current=()=>!disposed&&menu.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch;
 const paint=()=>{if(!disposed)mountReact(panel,<IdentifierMenu state={{...state}} actions={actions}/>)};
 const actions={
  safeURL:host.safeURL,
  bindInput:node=>{input=node;if(menu.open)node.focus();return ()=>{input=null}},
  bindLink:(node,url)=>{host.routeToBrowser(node,url);const navigate=node.onclick;node.onclick=event=>{if(!current()){event.preventDefault();return}return navigate?.call(node,event)}},
  mountOriginal:(root,candidate)=>{const control=host.oaControl(candidate);root.append(control);return ()=>{host.disposeOriginalAccess(control);control.remove()}},
  change:value=>{if(!current()||state.query===value)return;generation++;Object.assign(state,{query:value,status:'',candidates:[],terms:[],loading:false});paint()},
  lookup:async()=>{
   const identifier=state.query.trim();if(!current()||!identifier||state.loading)return;
   const request=++generation;Object.assign(state,{loading:true,status:'正在检索…',candidates:[]});paint();
   try{
    const found=await host.api('/api/identifiers/lookup',{method:'POST',body:JSON.stringify({identifier})});
    if(!current()||request!==generation)return;
    if(!Array.isArray(found?.candidates))throw Error('检索响应不完整，请重试');
    state.candidates=found.candidates;state.terms=[...oneSearchPhrase(identifier),...oneSearchPhrase(identifier.replace(/^(?:https?:\/\/(?:doi\.org\/|arxiv\.org\/(?:abs|pdf)\/)|(?:doi|isbn|pmid|pmc|arxiv)\s*:\s*)/i,''))];
    state.status=found.candidates.length?(found.source||'检索')+' · '+found.candidates.length+' 条结果':'没有找到匹配文献';
   }catch(error){if(current()&&request===generation)state.status=error.message}
   finally{if(current()&&request===generation){state.loading=false;paint()}}
  },
  add:async candidate=>{
   if(!current()||state.adding||!state.candidates.includes(candidate))return;
   const request=generation;state.adding=true;paint();
   try{if(await onAdd(candidate,owner,epoch)){if(current()&&request===generation){menu.open=false;generation++}}}
   catch(error){if(current()&&request===generation)state.status=error.message}
   finally{state.adding=false;if(current())paint()}
  }
 };
 const toggle=()=>{if(menu.open&&current())input?.focus()};menu.addEventListener('toggle',toggle);
 const observer=new MutationObserver(()=>{if(!menu.isConnected)dispose()});
 const content=document.getElementById('content');if(content)observer.observe(content,{childList:true,subtree:true});
 function dispose(){if(disposed)return;disposed=true;generation++;observer.disconnect();menu.removeEventListener('toggle',toggle);unmountReact(panel)}
 paint();return {dispose};
}
