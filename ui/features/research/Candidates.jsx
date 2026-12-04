import {useLayoutEffect,useReducer,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
import {searchHitRanges} from '../../core/search.mjs';

function Highlight({text,terms}){const value=String(text??''),parts=[];let end=0;for(const [start,next] of searchHitRanges(value,terms)){parts.push(value.slice(end,start),<mark className="search-hit" key={start}>{value.slice(start,next)}</mark>);end=next}return <>{parts}{value.slice(end)}</>}
function Original({candidate,host,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{const control=host.oaControl(candidate);ref.current.append(control);return()=>{control.remove();queueMicrotask(()=>host.disposeOriginalAccess?.(control))}},[candidate,host]);
 return <span ref={ref} style={{display:'contents'}} onClickCapture={e=>{if(!current()){e.preventDefault();e.stopPropagation()}}}/>;
}
function Field({label,id,value,onChange,disabled,children}){return <label className="research-field">{label}<select id={id} aria-label={label} value={value||''} onChange={e=>onChange(e.currentTarget.value)} disabled={disabled}>{children}</select></label>}
function Candidate({candidate:c,index,host,ports,actions,current,change}){
 const selected=host.researchSelection.has(c.id),duplicate=actions.duplicate(c),blocked=host.researchPending||host.researchLoading,terms=host.evidenceSearchTerms(host.researchSession.plan?.question,c.rank?.matchedTerms||[],(host.researchSession.plan?.blocks||[]).flat());
 const kind=c.source==='arXiv'?'预印本':c.type==='review'?'综述':c.type==='article'?'论文':'',abstract=ports.researchSourceText(c.abstract),url=host.safeURL(c.url)||(c.doi?host.safeURL('https://doi.org/'+c.doi):'');
 const tag=(label,kind='',title)=> <span className={'research-tag'+(kind?' '+kind:'')} title={title}>{label}</span>;
 return <article className="research-candidate">
  <label className="review-choice"><input type="checkbox" checked={selected} disabled={blocked||duplicate} aria-label={'选择文献 '+c.title} onChange={e=>{const checked=e.currentTarget.checked;change(()=>{if(actions.duplicate(c))return;if(checked)host.researchSelection.add(c.id);else host.researchSelection.delete(c.id);host.researchConsent=false})}}/><strong><Highlight text={`[${index+1}] ${c.title}`} terms={terms}/></strong></label>
  <p className="review-metadata">{[c.journal,c.date||c.year].filter(Boolean).join(' · ')}</p>
  <div className="research-tags">{tag(host.researchSourceNames[c.source]||c.source)}{kind&&tag(kind)}{!!c.rank?.concepts&&tag(`概念 ${c.rank.matchedConcepts}/${c.rank.concepts}`,c.rank.matchedConcepts===c.rank.concepts?'is-good':'','检索概念覆盖')}{c.citedBy!=null&&tag(`被引 ${c.citedBy}`)}{c.agent&&tag('AI 判定相关','is-good',c.agent.reason||'')}{!!c.passages?.length&&tag('附原文','is-good')}{c.via&&tag(c.via.kind==='reference'?'参考文献扩展':'被引扩展','',c.via.seedTitle?'来自：'+c.via.seedTitle:'')}</div>
  <p className="review-authors">{Array.isArray(c.authors)?c.authors.join(', '):c.authors||'作者未提供'}</p>
  {c.abstract&&<p className="research-candidate-snippet"><Highlight text={host.searchHitSnippet(terms,abstract)||abstract} terms={terms}/></p>}
  <details className="research-abstract" data-research-key={'candidate:'+c.id+':abstract'}><summary>摘要与来源</summary><p><Highlight text={abstract||'暂无摘要'} terms={terms}/></p>{c.doi&&<p>DOI：{c.doi}</p>}{c.pmid&&<p>PMID：{c.pmid}</p>}{url&&<a href={url} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!current()){e.preventDefault();e.stopPropagation()}}}>查看原文 ↗</a>}{!!c.rank?.matchedTerms?.length&&<p className="hint"><Highlight text={'匹配词：'+c.rank.matchedTerms.join('、')} terms={terms}/></p>}{c.agent?.reason&&<p className="hint">AI 判定理由：{c.agent.reason}</p>}{c.via?.seedTitle&&<p className="hint">来自：{c.via.seedTitle}{c.via.section?'（'+c.via.section+'）':''}</p>}{(c.passages||[]).filter(p=>p&&typeof p.excerpt==='string').map((p,i)=><p className="hint" key={i}>原文{p.section?'（'+p.section+'）':''}：{p.excerpt.slice(0,600)}{p.excerpt.length>600?'…':''}</p>)}</details>
  <div className="research-paper-actions"><button type="button" className="outline" disabled={blocked} aria-pressed={host.researchFocus.has(c.id)} onClick={()=>change(()=>{if(host.researchFocus.has(c.id))host.researchFocus.delete(c.id);else if(host.researchFocus.size<8)host.researchFocus.add(c.id);else{host.notify('每轮最多关注 8 篇文献',true);return}host.researchRefresh()})}>{host.researchFocus.has(c.id)?'✓ 正在关注':'关注此文献'}</button><button type="button" className="text-btn" disabled={blocked} onClick={()=>change(()=>{host.researchFocus=new Set([c.id]);host.researchMode='answer';host.researchQuestion='请介绍这篇文献的研究问题、方法和主要发现。';host.researchRefresh();host.$('#researchQuestion')?.focus()})}>介绍这篇</button><Original candidate={c} host={host} current={current}/></div>
  {duplicate?<span className="pill">已在资料库</span>:selected&&<Field label="文献类型" id={'researchType_'+c.id} value={host.researchTypes[c.id]} disabled={blocked} onChange={value=>change(()=>{host.researchTypes[c.id]=value;host.researchConsent=false})}><option value="">选择类型</option><option value="article">研究论文</option><option value="review">综述</option></Field>}
 </article>;
}
function Candidates({host,ports,actions,current}){
 const [,refresh]=useReducer(value=>value+1,0),change=action=>{if(!current()||host.researchPending||host.researchLoading)return;action();refresh()};
 const session=host.researchSession,candidates=session.candidates||[],sources=[...(Array.isArray(session.sources)?session.sources:Object.entries(session.sources||{}).map(([source,v])=>({source,...v}))),...(Array.isArray(session.agentSources)?session.agentSources:[])];
 const failures=sources.filter(s=>['error','failed','unavailable','partial'].includes(s.status)),completed=sources.some(s=>['ok','empty','complete','partial'].includes(s.status)),chosen=actions.chosen().length,ready=actions.ready(),blocked=host.researchPending||host.researchLoading;
 const destination=(key,value)=>change(()=>{host[key]=value;host.researchConsent=false});
 return <>
  {!candidates.length&&<p>{!completed&&sources.length?'本次检索未完成，请重试或更换来源。':failures.length?'可用来源没有匹配结果；部分来源未完成。':'没有匹配结果。请调整关键词组或年份。'}</p>}
  <div className="research-result-list">{candidates.slice(0,60).map((candidate,index)=><Candidate key={candidate.id} candidate={candidate} index={index} host={host} ports={ports} actions={actions} current={current} change={change}/>)}</div>
  {!!chosen&&<div className="research-import"><div className="research-options">
   <Field label="收藏集（可选）" id="researchCollection" value={host.researchCollection} disabled={blocked} onChange={value=>destination('researchCollection',value)}><option value="">不加入收藏集</option>{host.workspace.data.collections.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Field>
   <Field label="研究项目（可选）" id="researchTopic" value={host.researchTopic} disabled={blocked} onChange={value=>destination('researchTopic',value)}><option value="">不关联研究项目</option>{host.workspace.data.topics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</Field>
   {host.researchTopic&&<Field label="关联类型" id="researchRelation" value={host.researchRelation} disabled={blocked} onChange={value=>destination('researchRelation',value)}>{['补充','挑战','迁移','前置'].map(name=><option key={name} value={name}>{name}</option>)}</Field>}
  </div><label className="review-choice"><input type="checkbox" checked={!!host.researchConsent} disabled={blocked} aria-label="确认入库所选文献" onChange={e=>{const checked=e.currentTarget.checked;change(()=>{host.researchConsent=checked})}}/><span>确认文献类型和入库位置</span></label><span>已选 {chosen} 条</span><button type="button" id="importResearch" className="primary" disabled={!ready} data-ui-disabled={String(!ready)} onClick={()=>{if(current())void actions.importSelection()}}>入库所选</button></div>}
 </>;
}
export function mountCandidates(panel,host,ports,actions){
 const owner=host.session.user?.id,epoch=host.session.epoch,researchEpoch=host.researchEpoch,session=host.researchSession,conversation=host.researchConversation?.id;
 let disposed=false,connected=false,unmount;
 const current=()=>!disposed&&panel.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchSession===session&&host.researchConversation?.id===conversation&&(!host.route||(host.route.view==='subscriptions'||host.researchInlineOpen));
 const observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node===panel||node.contains?.(panel))))connected=true;if(panel.isConnected){connected=true;return}if(connected&&!disposed){disposed=true;observer.disconnect();unmount()}});
 observer.observe(document.body,{childList:true,subtree:true});
 flushSync(()=>{unmount=mountReact(panel,<Candidates host={host} ports={ports} actions={actions} current={current}/>)});
}
