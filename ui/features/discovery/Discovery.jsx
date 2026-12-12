import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
import {SearchHighlight as Hit} from '../../components/SearchHighlight.jsx';
function Select({label,value,options,change}){return <select aria-label={label} value={value||''} onChange={e=>change(e.currentTarget.value)}>{options.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select>}
function Discovery({runtime,ports,view}){
 const [query,setQuery]=useState(runtime.discoveryQuery||''),composing=useRef(false);
 useEffect(()=>{if(!composing.current)setQuery(runtime.discoveryQuery||'')},[runtime.discoveryQuery]);
 const candidates=view.ready?runtime.discoveryData?.candidates||[]:[],visible=candidates.filter(ports.matches),selected=visible.filter(c=>runtime.discoverySelection.has(c.id)),needsType=selected.some(c=>!ports.importable(c)),blocked=runtime.workspace.busy||view.loading;
 const {change}=view;
 const act=action=>{if(view.current()&&!view.loading)void action()};
 return <>
  <div className="review-heading"><h2>待审核</h2><button type="button" className="text-btn" data-allow-while-busy="true" disabled={view.loading} onClick={()=>{if(view.current())void ports.load(view.panel)}}>刷新</button></div>
  {view.loading&&<p role="status">正在读取候选文献…</p>}{view.error&&<div role="alert"><p>{view.error}</p><button type="button" onClick={()=>{if(view.current())void ports.load(view.panel)}}>重试</button></div>}
  {view.ready&&<><div className="toolbar review-filters"><input type="search" placeholder="标题、作者、摘要或 DOI" aria-label="筛选待审核文献" value={query} onInput={e=>{setQuery(e.currentTarget.value);if(!composing.current)change('discoveryQuery',e.currentTarget.value)}} onCompositionStart={()=>{composing.current=true}} onCompositionEnd={e=>{composing.current=false;setQuery(e.currentTarget.value);change('discoveryQuery',e.currentTarget.value)}}/>
   <Select label="筛选检索配置" value={runtime.discoverySource} options={[["","全部检索配置"],...runtime.workspace.data.subscriptions.map(s=>[s.id,s.name])]} change={value=>change('discoverySource',value)}/>
   <Select label="筛选期刊" value={runtime.discoveryJournal} options={[["","全部期刊"],...[...new Set(candidates.map(c=>c.journal).filter(Boolean))].sort().map(value=>[value,value])]} change={value=>change('discoveryJournal',value)}/>
   <Select label="筛选文献类型" value={runtime.discoveryType} options={[["","全部类型"],...[...new Set(candidates.map(c=>c.type).filter(Boolean))].sort().map(value=>[value,value])]} change={value=>change('discoveryType',value)}/>
   <input type="date" aria-label="筛选起始日期" value={runtime.discoveryFrom||''} onChange={e=>change('discoveryFrom',e.currentTarget.value)}/><input type="date" aria-label="筛选结束日期" value={runtime.discoveryUntil||''} onChange={e=>change('discoveryUntil',e.currentTarget.value)}/>
  </div><div className="review-actions"><span>已选 {selected.length} 条{needsType?' · 请在详情中确认文献类型':''}</span><button type="button" id="enrichDiscovery" title="一次最多核实 5 条" disabled={blocked||!selected.length||selected.length>5} data-ui-disabled={String(view.loading||!selected.length||selected.length>5)} onClick={()=>act(runtime.enrichDiscovery)}>核实所选</button><button type="button" className="outline" id="dismissDiscovery" disabled={blocked||!selected.length} data-ui-disabled={String(view.loading||!selected.length)} onClick={()=>act(runtime.dismissDiscovery)}>移除所选候选</button><button type="button" className="primary" id="importDiscovery" disabled={blocked||!selected.length||needsType} data-ui-disabled={String(view.loading||!selected.length||needsType)} onClick={()=>act(runtime.importDiscovery)}>导入所选</button></div>
  <div className="review-results"><p>{visible.length} 条候选文献</p>{!visible.length&&<p>暂无匹配结果</p>}{visible.map(candidate=>{const terms=ports.terms(candidate),remaining=runtime.hiddenSearchTerms(terms,candidate.title,candidate.authors,candidate.journal),hit=runtime.searchHitSnippet(remaining,candidate.title,candidate.abstract,candidate.doi),duplicate=ports.duplicate(candidate);return <article className="review-candidate" key={candidate.id}><label className="review-choice"><input type="checkbox" checked={runtime.discoverySelection.has(candidate.id)} disabled={duplicate||blocked} aria-label={'选择 '+candidate.title} onChange={e=>{if(!view.current()||runtime.workspace.busy||view.loading||ports.duplicate(candidate))return;if(e.currentTarget.checked){if(runtime.discoverySelection.size>=100){runtime.notify('一次最多导入 100 条，请分批审核',true);return}runtime.discoverySelection.add(candidate.id)}else runtime.discoverySelection.delete(candidate.id);view.paint()}}/><strong><Hit text={candidate.title} terms={terms}/></strong></label><p className="review-metadata"><Hit text={[candidate.journal||'期刊未提供',candidate.date||'日期未提供',candidate.type||'类型未提供'].join(' · ')} terms={terms}/></p><p className="review-authors"><Hit text={candidate.authors||'作者未提供'} terms={terms}/></p>{hit&&<p className="search-hit-context"><Hit text={hit} terms={remaining}/></p>}<div className="review-card-footer">{duplicate&&<span className="pill">已在资料库</span>}<button type="button" className="text-btn" data-allow-while-busy="true" onClick={()=>{if(view.current())ports.detail(candidate)}}>查看</button></div></article>})}</div></>}
 </>;
}
function CandidateDetail({runtime,candidate,terms,current,close}){
 const url=runtime.safeURL(candidate.doi?'https://doi.org/'+candidate.doi:candidate.url),needsType=candidate.typePolicy==='article_review'&&candidate.typeConfirmation?.source!=='user';
 return <><div className="modal-head"><h2>文献详情</h2><button type="button" className="icon-button" aria-label="关闭文献详情" data-allow-while-busy="true" onClick={close}>×</button></div><h2 className="candidate-title"><Hit text={candidate.title} terms={terms}/></h2>{[['作者',candidate.authors],['期刊与日期',[candidate.journal,candidate.date,candidate.type].filter(Boolean).join(' · ')],['摘要',candidate.abstract]].map(([title,text])=><section key={title}><h3>{title}</h3><p><Hit text={text||'未提供'} terms={terms}/></p></section>)}<div className="panel-actions" hidden={!needsType}>{[['article','研究论文'],['review','综述']].map(([type,label])=><button type="button" key={type} disabled={runtime.workspace.busy} onClick={()=>{if(current()&&!runtime.workspace.busy)void runtime.confirmCandidateType(candidate,type)}}>依据原文确认为{label}</button>)}</div>{url&&<a href={url} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!current())e.preventDefault()}}>原文 ↗</a>}</>;
}
export function createDiscoveryComponents(runtime,ports){
 let active=null,detail=null;
 const sameSession=(owner,epoch)=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 function closeDetail(){if(!detail)return;const view=detail;detail=null;view.observer.disconnect();view.dialog.removeEventListener('close',closeDetail);view.unmount?.();view.dialog.remove();if(runtime.candidateDetailDialog===view.dialog)runtime.candidateDetailDialog=null}
 function dispose(){if(!active)return;const view=active;active=null;view.observer.disconnect();view.unmount?.()}
 function ensure(panel){
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  if(active&&(active.panel!==panel||active.owner!==owner||active.epoch!==epoch)){dispose();closeDetail()}
  if(!active){const view={panel,owner,epoch,ready:false,loading:false,error:''};view.change=(key,value)=>{if(!view.current())return;runtime[key]=value;runtime.discoverySelection.clear();view.paint()};view.current=()=>active===view&&panel.isConnected&&sameSession(owner,epoch)&&runtime.route.view==='journals';view.paint=()=>paint(panel);view.observer=new MutationObserver(()=>{if(!panel.isConnected&&active===view){dispose();closeDetail()}});view.observer.observe(document.body,{childList:true,subtree:true});active=view}
  return active;
 }
 function paint(panel,changes={}){const view=ensure(panel);Object.assign(view,changes);if(detail&&(detail.data!==runtime.discoveryData||!detail.current()))closeDetail();if(view.current())view.unmount=mountReact(panel,<Discovery runtime={runtime} ports={ports} view={view}/>)}
 function open(candidate){
  if(!active?.current()||!runtime.discoveryData?.candidates.includes(candidate))return;closeDetail();
  const dialog=runtime.el('dialog','candidate-detail-dialog');dialog.id='candidateDetail';dialog.setAttribute('aria-label','文献详情');document.body.append(dialog);runtime.candidateDetailDialog=dialog;
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch,data=runtime.discoveryData;
  const view={dialog,data,current:()=>detail===view&&dialog.isConnected&&sameSession(owner,epoch)&&runtime.route.view==='journals'&&runtime.discoveryData===data&&data.candidates.includes(candidate)};
  view.observer=new MutationObserver(()=>{if(!dialog.isConnected&&detail===view)closeDetail()});view.observer.observe(document.body,{childList:true,subtree:true});dialog.addEventListener('close',closeDetail);detail=view;
  flushSync(()=>{view.unmount=mountReact(dialog,<CandidateDetail runtime={runtime} candidate={candidate} terms={ports.terms(candidate)} current={view.current} close={()=>dialog.close()}/>)});dialog.showModal();
 }
 return {ensure,paint,current:panel=>active?.panel===panel&&active.current(),open,dispose:()=>{dispose();closeDetail()}};
}
