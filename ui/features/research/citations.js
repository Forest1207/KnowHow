import {researchSourceText,researchCitationTargets,researchCitationMentions} from './citation-model.mjs';
export function createCitationView(host){
function researchOpenCitation(source,mention,origin){
 const scope=source.closest('.research-turn')||source;
 scope.querySelectorAll('.research-evidence-passage.is-current').forEach(node=>node.classList.remove('is-current'));
 scope.querySelectorAll('.research-evidence').forEach(node=>{if(node.researchMappingNote)node.researchMappingNote.textContent=node.researchDefaultMappingNote;if(node.researchReturnButton)node.researchReturnButton.hidden=true});
 source.open=true;source.closest('.research-answer-sources')?.setAttribute('open','');
 const targets=researchCitationTargets(source,mention);
 targets.forEach(target=>{target.open=true;target.classList.add('is-current')});
 source.researchMappingNote.textContent=targets.length?'引用原文':'文献来源';
 source.researchCitationOrigin=origin;source.researchReturnButton.hidden=false;
 const target=targets[0]||source,behavior=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
 target.scrollIntoView({behavior,block:'center'});target.querySelector('summary')?.focus({preventScroll:true});
}
function researchAnswerBody(text,evidence,citationMentions=[]){
 const body=host.el('div','research-answer-text'),mentions=researchCitationMentions(text,citationMentions);let occurrence=0;
 for(const source of evidence.values()){source.researchDefaultMappingNote='';source.researchMappingNote.textContent=source.researchDefaultMappingNote}
 const inline=(container,value)=>String(value).split(/(\[\d+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g).forEach(part=>{
  const match=part.match(/^\[(\d+)\]$/),mention=match?mentions[occurrence++]:null,source=match&&evidence.get(match[1]);
  if(source){const mapped=researchCitationTargets(source,mention).length>0,button=host.btn(part,()=>researchOpenCitation(source,mention,button),'research-citation');button.setAttribute('aria-label',(mapped?'定位引用 ':'查看引用 ')+match[1]+(mapped?' 的原文':''));button.title=mapped?'查看引用原文':'查看文献来源';container.append(button)}
  else if(part.startsWith('**')&&part.endsWith('**')){const node=host.el('strong');inline(node,part.slice(2,-2));container.append(node)}
  else if(part.startsWith('*')&&part.endsWith('*')){const node=host.el('em');inline(node,part.slice(1,-1));container.append(node)}
  else if(part.startsWith('`')&&part.endsWith('`')){occurrence+=[...part.matchAll(/\[\d+\]/g)].length;container.append(host.el('code','',part.slice(1,-1)))}
  else container.append(document.createTextNode(part));
 });
 for(const line of String(text||'本轮未生成回答。').split('\n')){if(!line.trim())continue;const heading=line.match(/^#{1,6}\s+(.+)$/),bullet=line.match(/^[-*]\s+(.+)$/);const node=host.el(heading?'h3':'p',bullet?'research-answer-bullet':'');inline(node,heading?heading[1]:bullet?bullet[1]:line);body.append(node)}return body;
}
function researchCitation(citation,terms=[]){const detail=host.el('details','research-evidence'),label=host.el('summary','research-evidence-head');label.append(host.el('span','research-evidence-number',String(citation.number)),host.hitEl('span','research-evidence-title',citation.title||'文献来源',terms));detail.append(label);detail.researchPassages=new Map();
 const body=host.el('div','research-evidence-body'),authors=String(citation.authors||'').split('; ').filter(Boolean),meta=[authors.length>3?authors.slice(0,3).join(', ')+' 等':authors.join(', '),citation.journal,String(citation.year||'').slice(0,4)].filter(Boolean);if(meta.length)body.append(host.el('p','research-evidence-meta',meta.join(' · ')));
 const tags=host.el('div','research-tags'),level={fulltext_passages:'原文',abstract:'摘要',metadata:'书目信息',web_page:'网页原文摘录',web_headline:'新闻标题',web_metadata:'项目资料',web_snippet:'搜索摘要'}[citation.evidenceLevel];if(citation.source)tags.append(host.el('span','research-tag',host.researchSourceNames[String(citation.source).toLowerCase()]||citation.source));if(level)tags.append(host.el('span','research-tag'+(citation.evidenceLevel==='metadata'?'':' is-good'),level));if(tags.childNodes.length)body.append(tags);
 const mapping=host.el('p','research-evidence-mapping-note');mapping.setAttribute('aria-live','polite');detail.researchMappingNote=mapping;body.append(mapping);
 const passages=Array.isArray(citation.passages)?citation.passages:[];
 for(const passage of passages){if(!passage||typeof passage.excerpt!=='string'||!passage.excerpt.trim())continue;
  const fragment=host.el('details','research-evidence-passage'),head=host.el('summary','research-evidence-passage-head'),kind=passage.evidenceLevel==='abstract'?'摘要':'原文';
  head.append(host.el('span','research-evidence-passage-kind',kind),host.el('span','research-evidence-passage-section',passage.section||''),host.el('span','research-evidence-passage-current','当前引用'));fragment.append(head);
  if(passage.extractionNote==='PDF text extraction; equations, tables and reading order may be incomplete.')fragment.append(host.el('p','research-evidence-extraction-note','PDF 文字提取，公式、表格和阅读顺序可能不完整。'));
  fragment.append(host.hitEl('p','research-evidence-passage-text',passage.excerpt,terms));if((citation.attachmentId||passage.attachmentId)&&Number.isInteger(passage.page)&&passage.page>0)fragment.append(host.btn('打开 PDF 第 '+passage.page+' 页',()=>void host.openResearchPdf(citation,passage),'text-btn'));
  if(typeof passage.contextId==='string'&&/^pqac-[A-Za-z0-9_-]{1,120}$/.test(passage.contextId)){fragment.dataset.contextId=passage.contextId;detail.researchPassages.set(passage.contextId,detail.researchPassages.has(passage.contextId)?null:fragment)}
  body.append(fragment);
 }
 if(citation.webDate)body.append(host.el('p','research-evidence-meta',citation.webDate));
 if(citation.webExcerpt)body.append(host.hitEl('p','research-evidence-passage-text',citation.webExcerpt,terms));
 if(citation.quote){const quote=host.el('blockquote','research-evidence-quote');quote.append(host.el('span','research-evidence-quote-label','引用原文'),host.hitEl('p','',citation.quote,terms));body.append(quote)}
 if(citation.abstract){const abstract=host.el('details','research-evidence-abstract');abstract.append(host.el('summary','','摘要'),host.hitEl('p','',researchSourceText(citation.abstract),terms));body.append(abstract)}
 const links=host.el('div','research-evidence-links');if(citation.doi)links.append(host.el('span','research-evidence-doi','DOI '+citation.doi));if(citation.url||citation.doi)links.append(host.webLink('查看来源 ↗',citation.url||'https://doi.org/'+citation.doi));const back=host.btn('返回正文引用',()=>{const origin=detail.researchCitationOrigin;if(!origin?.isConnected)return;origin.scrollIntoView({behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});origin.focus({preventScroll:true})},'research-evidence-return');back.hidden=true;detail.researchReturnButton=back;links.append(back);body.append(links);detail.append(body);return detail}
return {researchOpenCitation,researchAnswerBody,researchCitation};
}
