import {Fragment,useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
import {searchHitRanges} from '../../core/search.mjs';
import {researchSourceText,researchCitationTargets,researchCitationMentions} from './citation-model.mjs';

function Highlight({text,terms}){
 const value=String(text??''),parts=[];let end=0;
 for(const [start,next] of searchHitRanges(value,terms)){parts.push(value.slice(end,start),<mark className="search-hit" key={start}>{value.slice(start,next)}</mark>);end=next}
 return <>{parts}{value.slice(end)}</>;
}
function SourceLink({url,host,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{const link=host.webLink('查看来源 ↗',url),guard=e=>{if(!current()){e.preventDefault();e.stopImmediatePropagation()}};link.addEventListener('click',guard,true);ref.current.append(link);return()=>{link.removeEventListener('click',guard,true);link.remove()}},[url,host,current]);
 return <span ref={ref} style={{display:'contents'}}/>;
}
function Citation({citation,terms,detail,host,current}){
 const authors=String(citation.authors||'').split('; ').filter(Boolean),meta=[authors.length>3?authors.slice(0,3).join(', ')+' 等':authors.join(', '),citation.journal,String(citation.year||'').slice(0,4)].filter(Boolean);
 const level={fulltext_passages:'原文',abstract:'摘要',metadata:'书目信息',web_page:'网页原文摘录',web_headline:'新闻标题',web_metadata:'项目资料',web_snippet:'搜索摘要'}[citation.evidenceLevel];
 const passages=(Array.isArray(citation.passages)?citation.passages:[]).filter(p=>p&&typeof p.excerpt==='string'&&p.excerpt.trim());
 const url=host.safeURL(citation.url)||(citation.doi?host.safeURL('https://doi.org/'+citation.doi):'');
 return <>
  <summary className="research-evidence-head"><span className="research-evidence-number">{String(citation.number)}</span><span className="research-evidence-title"><Highlight text={citation.title||'文献来源'} terms={terms}/></span></summary>
  <div className="research-evidence-body">
   {!!meta.length&&<p className="research-evidence-meta">{meta.join(' · ')}</p>}
   {(citation.source||level)&&<div className="research-tags">{citation.source&&<span className="research-tag">{host.researchSourceNames[String(citation.source).toLowerCase()]||citation.source}</span>}{level&&<span className={'research-tag'+(citation.evidenceLevel==='metadata'?'':' is-good')}>{level}</span>}</div>}
   <p className="research-evidence-mapping-note" aria-live="polite" ref={node=>{detail.researchMappingNote=node}}/>
   {passages.map((passage,index)=><details key={index} className="research-evidence-passage" data-context-id={typeof passage.contextId==='string'&&/^pqac-[A-Za-z0-9_-]{1,120}$/.test(passage.contextId)?passage.contextId:undefined}>
    <summary className="research-evidence-passage-head"><span className="research-evidence-passage-kind">{passage.evidenceLevel==='abstract'?'摘要':'原文'}</span><span className="research-evidence-passage-section">{passage.section||''}</span><span className="research-evidence-passage-current">当前引用</span></summary>
    {passage.extractionNote==='PDF text extraction; equations, tables and reading order may be incomplete.'&&<p className="research-evidence-extraction-note">PDF 文字提取，公式、表格和阅读顺序可能不完整。</p>}
    <p className="research-evidence-passage-text"><Highlight text={passage.excerpt} terms={terms}/></p>
    {(citation.attachmentId||passage.attachmentId)&&Number.isInteger(passage.page)&&passage.page>0&&<button type="button" className="text-btn" onClick={()=>{if(current())void host.openResearchPdf(citation,passage)}}>打开 PDF 第 {passage.page} 页</button>}
   </details>)}
   {citation.webDate&&<p className="research-evidence-meta">{citation.webDate}</p>}
   {citation.webExcerpt&&<p className="research-evidence-passage-text"><Highlight text={citation.webExcerpt} terms={terms}/></p>}
   {citation.quote&&<blockquote className="research-evidence-quote"><span className="research-evidence-quote-label">引用原文</span><p><Highlight text={citation.quote} terms={terms}/></p></blockquote>}
   {citation.abstract&&<details className="research-evidence-abstract"><summary>摘要</summary><p><Highlight text={researchSourceText(citation.abstract)} terms={terms}/></p></details>}
   <div className="research-evidence-links">{citation.doi&&<span className="research-evidence-doi">DOI {citation.doi}</span>}{url&&<SourceLink url={url} host={host} current={current}/>}<button type="button" className="research-evidence-return" hidden ref={node=>{detail.researchReturnButton=node}} onClick={()=>{const origin=detail.researchCitationOrigin;if(!current()||!origin?.isConnected)return;origin.scrollIntoView({behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});origin.focus({preventScroll:true})}}>返回正文引用</button></div>
  </div>
 </>;
}
function Answer({text,evidence,citationMentions,current,open}){
 const mentions=researchCitationMentions(text,citationMentions);let occurrence=0;
 const inline=value=>String(value).split(/(\[\d+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g).map((part,index)=>{
  const match=part.match(/^\[(\d+)\]$/),mention=match?mentions[occurrence++]:null,source=match&&evidence.get(match[1]);
  if(source){const mapped=researchCitationTargets(source,mention).length>0;return <button type="button" key={index} className="research-citation" aria-label={(mapped?'定位引用 ':'查看引用 ')+match[1]+(mapped?' 的原文':'')} title={mapped?'查看引用原文':'查看文献来源'} onClick={e=>{if(current())open(source,mention,e.currentTarget)}}>{part}</button>}
  if(part.startsWith('**')&&part.endsWith('**'))return <strong key={index}>{inline(part.slice(2,-2))}</strong>;
  if(part.startsWith('*')&&part.endsWith('*'))return <em key={index}>{inline(part.slice(1,-1))}</em>;
  if(part.startsWith('`')&&part.endsWith('`')){occurrence+=[...part.matchAll(/\[\d+\]/g)].length;return <code key={index}>{part.slice(1,-1)}</code>}
  return <Fragment key={index}>{part}</Fragment>;
 });
 return <>{String(text||'本轮未生成回答。').split('\n').map((line,index)=>{
  if(!line.trim())return null;const heading=line.match(/^#{1,6}\s+(.+)$/),bullet=line.match(/^[-*]\s+(.+)$/),Tag=heading?'h3':'p';
  return <Tag key={index} className={bullet?'research-answer-bullet':undefined}>{inline(heading?heading[1]:bullet?bullet[1]:line)}</Tag>;
 })}</>;
}

export function createCitationComponents(host){
 const roots=new Map();let observer=null;
 function mount(node,render){
  const owner=host.session?.user?.id,epoch=host.session?.epoch,researchEpoch=host.researchEpoch,conversation=host.researchConversation?.id;
  const view={connected:false,disposed:false,current:()=>!view.disposed&&node.isConnected&&!host.session?.expired&&host.session?.user?.id===owner&&host.session?.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchConversation?.id===conversation&&(!host.route||(host.route.view==='subscriptions'||host.researchInlineOpen)),dispose(){if(view.disposed)return;view.disposed=true;roots.delete(node);view.unmount?.();node.researchPassages?.clear();node.researchCitationOrigin=null;if(!roots.size){observer?.disconnect();observer=null}}};
  roots.set(node,view);
  if(!observer){observer=new MutationObserver(records=>{for(const [node,view] of roots){if(records.some(record=>[...record.addedNodes].some(added=>added===node||added.contains?.(node))))view.connected=true;if(node.isConnected)view.connected=true;else if(view.connected)view.dispose()}});observer.observe(document.body,{childList:true,subtree:true})}
  // Citation mapping and native message assembly need the rendered nodes immediately.
  flushSync(()=>{view.unmount=mountReact(node,render(view.current))});
 }
 return {
  current:node=>roots.get(node)?.current()===true,
  citation(detail,citation,terms){mount(detail,current=><Citation citation={citation} terms={terms} detail={detail} host={host} current={current}/>);detail.researchPassages=new Map();for(const fragment of detail.querySelectorAll('[data-context-id]')){const id=fragment.dataset.contextId;detail.researchPassages.set(id,detail.researchPassages.has(id)?null:fragment)}},
  answer(body,props){mount(body,current=><Answer {...props} current={current}/>);},
  dispose(){for(const view of [...roots.values()])view.dispose()}
 };
}
