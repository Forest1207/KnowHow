import {useLayoutEffect,useRef} from 'react';
import {mountReact} from '../../core/react-mount.jsx';
function Original({candidate,runtime,current}){const ref=useRef(null);useLayoutEffect(()=>{const control=runtime.oaControl(candidate);ref.current.append(control);return()=>{control.remove();queueMicrotask(()=>runtime.disposeOriginalAccess?.(control))}},[candidate,runtime]);return <span ref={ref} style={{display:'contents'}} onClickCapture={e=>{if(!current()){e.preventDefault();e.stopPropagation()}}}/>}
function TopJournals({runtime,actions,current}){
 const result=runtime.topJournalResult,loading=runtime.topJournalLoading,items=result?.items||[];
 const count=Number.isSafeInteger(result?.count)&&result.count>=0?result.count:items.length;
 const status=loading?'正在获取领域顶刊最新文章…':runtime.topJournalError||(!result?'选择领域和时间范围后获取最新文章':`${result.label||runtime.topJournalFields[runtime.topJournalField]} · ${count} 条`+(result.warnings?.length?` · ${result.warnings.length} 个来源暂不可用`:''));
 return <><h2>领域顶刊最新</h2><div className="top-journal-toolbar"><select aria-label="领域" value={runtime.topJournalField} disabled={loading} onChange={e=>actions.field(e.currentTarget.value)}>{Object.entries(runtime.topJournalFields).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><select aria-label="时间范围" value={String(runtime.topJournalDays)} disabled={loading} onChange={e=>actions.days(Number(e.currentTarget.value))}>{[7,30,90].map(days=><option key={days} value={days}>最近 {days} 天</option>)}</select><button type="button" className="primary" disabled={loading} onClick={()=>void actions.load()}>获取最新</button></div><p className="hint top-journal-status" role="status">{status}</p><div className="top-journal-list" aria-busy={!!loading}>
  {result&&!items.length&&!loading&&!runtime.topJournalError&&<p className="hint">该时间范围内没有获取到文章</p>}
  {items.map((candidate,index)=>{const exists=runtime.workspace.data.items.some(item=>candidate.doi&&String(item.doi||'').toLowerCase()===String(candidate.doi).toLowerCase()),url=runtime.safeURL(candidate.url)||(candidate.doi?runtime.safeURL('https://doi.org/'+candidate.doi):'');return <article className="top-journal-card" key={(candidate.doi||candidate.url||candidate.title)+':'+index}><strong className="top-journal-title">{candidate.title||'未命名'}</strong><p className="hint">{actions.meta(candidate)}</p>{candidate.doi&&url&&<a href={url} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!current())e.preventDefault()}}>DOI {candidate.doi}</a>}<div className="top-journal-actions"><button type="button" className={exists?'text-btn':'outline'} disabled={exists||runtime.workspace.busy} onClick={()=>void actions.import(candidate)}>{exists?'已在资料库':'加入资料库'}</button><Original candidate={candidate} runtime={runtime} current={current}/></div></article>})}
 </div></>;
}
export function createTopJournalPanel(runtime,ports){
 let active=null,flight=null,scope=null;
 const sameSession=(owner,epoch)=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 function dispose(view){if(!view||view.disposed)return;view.disposed=true;view.observer.disconnect();view.unmount?.();if(active===view)active=null}
 function paint(){if(active?.current())active.unmount=mountReact(active.section,<TopJournals runtime={runtime} actions={active.actions} current={active.current}/>)}
 function topJournalPanel(){
  if(active)dispose(active);
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  if(scope&&(scope.owner!==owner||scope.epoch!==epoch)){runtime.topJournalLoading=false;runtime.topJournalResult=null;runtime.topJournalError='';flight=null}
  scope={owner,epoch};
  const section=runtime.el('section','panel top-journal-panel');
  const view={section,disposed:false,connected:false,current:()=>active===view&&!view.disposed&&section.isConnected&&sameSession(owner,epoch)&&runtime.route.view==='journals'};
  view.observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node===section||node.contains?.(section))))view.connected=true;if(section.isConnected)view.connected=true;else if(view.connected)dispose(view)});view.observer.observe(document.body,{childList:true,subtree:true});
  const change=(key,value)=>{if(!view.current()||runtime.topJournalLoading)return;runtime[key]=value;runtime.topJournalResult=null;runtime.topJournalError='';paint()};
  view.actions={meta:ports.meta,field:value=>{if(Object.hasOwn(runtime.topJournalFields,value))change('topJournalField',value)},days:value=>{if([7,30,90].includes(value))change('topJournalDays',value)},
   async import(candidate){if(!view.current()||!(runtime.topJournalResult?.items||[]).includes(candidate))return;await ports.import(candidate);paint()},
   async load(){
    if(!view.current()||runtime.topJournalLoading)return;
    const request={owner,epoch,field:runtime.topJournalField,days:runtime.topJournalDays};flight=request;runtime.topJournalLoading=true;runtime.topJournalError='';paint();
    const current=()=>flight===request&&sameSession(owner,epoch)&&request.field===runtime.topJournalField&&request.days===runtime.topJournalDays;
    try{const result=await runtime.api('/api/top-journals/latest',{method:'POST',body:JSON.stringify({field:request.field,days:request.days,rows:5})});if(!current())return;if(!Array.isArray(result?.items))throw Error('顶刊结果响应不完整');runtime.topJournalResult=result}
    catch(error){if(current())runtime.topJournalError=error.message||'获取失败'}
    finally{if(flight===request&&sameSession(owner,epoch)){runtime.topJournalLoading=false;flight=null;paint()}}
   }
  };
  active=view;
  // This adapter returns a detached panel for the native page shell to append.
  view.unmount=mountReact(section,<TopJournals runtime={runtime} actions={view.actions} current={view.current}/>);
  return section;
 }
 return {topJournalPanel};
}
