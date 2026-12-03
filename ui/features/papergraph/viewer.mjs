const root=new URL('./',import.meta.url);
export function graphViewer(host,bundle,onLocate){
 const frame=document.createElement('iframe');frame.className='papergraph-frame';frame.title='PaperGraph 论文证据图';
 frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
 const {graph,coverage,localization}=bundle;
 const known=new Map(graph.evidence_spans.map(e=>[e.id,e]));
 const onMessage=event=>{
  if(event.source!==frame.contentWindow||event.origin!=='null')return;
  if(event.data?.type==='knowhow:papergraph-ready'){
   frame.contentWindow.postMessage({type:'knowhow:papergraph-data',payload:{graph,coverage,source:null,locales:localization?{'zh-CN':localization}:{}}},'*');
  }else if(event.data?.type==='knowhow:papergraph-evidence'){
   const e=known.get(event.data.evidenceId);
   if(e)onLocate(e);
  }
 };
 window.addEventListener('message',onMessage);
 const viewerUrl=new URL('viewer/embedded.html',root);viewerUrl.searchParams.set('theme',document.documentElement.dataset.theme==='dark'?'dark':'light');frame.src=viewerUrl.href;host.append(frame);
 return ()=>{window.removeEventListener('message',onMessage);frame.remove()};
}
