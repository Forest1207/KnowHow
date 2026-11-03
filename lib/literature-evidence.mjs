// Public bibliographic evidence. This module never fetches user-supplied URLs or writes the library.
import {doi} from './pkm.mjs';
export const EVIDENCE_VERSION='literature-evidence-v1';
export const EVIDENCE_STATUSES=['verified_review','research_evidence','excluded','unknown','conflict'];
const clean=(s,n=6000)=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const fail=(s,status=400)=>{throw Object.assign(new Error(s),{status})};
const sourceError=(code,httpStatus)=>Object.assign(new Error(code),{evidenceCode:code,...(httpStatus?{httpStatus}:{})});
const safeFailure=(source,stage,error)=>{const code=['http_error','rate_limited','response_too_large','invalid_response','queue_timeout','request_timeout','network_error','storage_error','batch_timeout'].includes(error?.evidenceCode)?error.evidenceCode:error?.name==='SyntaxError'?'invalid_response':'network_error';const detail={stage,code,...(Number.isInteger(error?.httpStatus)&&error.httpStatus>=100&&error.httpStatus<=599?{httpStatus:error.httpStatus}:{})};console.warn('literature_evidence_failure',JSON.stringify({source,...detail}));return {source,status:'unavailable',publicationTypes:[],failure:detail}};
const validDOI=d=>/^10\.\d{4,9}\/\S+$/.test(d)&&d.length<=500;
const types=v=>[...new Set((Array.isArray(v)?v:typeof v==='string'?[v]:[]).map(x=>clean(x,200)).filter(Boolean))].slice(0,40);
const excluded=new Set(['editorial','letter','comment','news','published erratum','retraction of publication','retracted publication','expression of concern','corrected and republished article','biography','interview','congress']);
const research=new Set(['research-article','clinical trial','randomized controlled trial','controlled clinical trial','observational study','comparative study','evaluation study','multicenter study','clinical study','validation study']);
export function classifyTypes(values){
 const t=types(values).map(s=>s.toLowerCase());
 if(t.some(s=>excluded.has(s)))return 'excluded';
 if(t.some(s=>s==='review'||s==='systematic review'||s==='meta-analysis'||s==='scoping review'))return 'verified_review';
 if(t.some(s=>research.has(s)||s.startsWith('clinical trial, phase ')))return 'research_evidence';
 return 'unknown'; // Journal Article is broad indexing, not a publisher Article guarantee.
}
export function reconcileEvidence(sources){
 const statuses=sources.filter(s=>s.status==='matched').map(s=>classifyTypes(s.publicationTypes));
 const useful=statuses.filter(s=>s!=='unknown');
 if(useful.includes('excluded')&&useful.some(s=>s!=='excluded'))return 'conflict';
 if(useful.includes('verified_review')&&useful.includes('research_evidence'))return 'conflict';
 return useful[0]||'unknown';
}
export function parseEuropePMC(data,target){
 if(!data||data.error||!Array.isArray(data.resultList?.result))throw sourceError('invalid_response');
 const matches=data.resultList.result.filter(r=>doi(r.doi)===target);
 if(!matches.length)return {source:'EuropePMC',status:'not_found',publicationTypes:[]};
 if(matches.length!==1)return {source:'EuropePMC',status:'ambiguous',publicationTypes:[]};
 const r=matches[0];return {source:'EuropePMC',status:'matched',id:clean(r.id,100),doi:target,origin:clean(r.source,50),evidenceFamily:r.source==='MED'?'PubMed':'EuropePMC',publicationTypes:types(r.pubTypeList?.pubType),journal:clean(r.journalInfo?.journal?.title,500),abstract:clean(r.abstractText),url:r.source==='MED'&&/^\d+$/.test(String(r.id))?'https://pubmed.ncbi.nlm.nih.gov/'+r.id+'/':'https://europepmc.org/article/'+encodeURIComponent(r.source||'')+'/'+encodeURIComponent(r.id||'')};
}
// Strictly bounded extraction from NCBI's EFetch XML; no DTD/entity expansion or external resource loading.
const blocks=(xml,tag)=>[...xml.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+tag+'>','g'))].map(m=>m[1]);
const decode=s=>String(s).replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>{const v=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return v>0&&v<=0x10ffff?String.fromCodePoint(v):''}).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const xmlText=s=>clean(decode(String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ')));
export function parsePubMed(xml,target){
 if(typeof xml!=='string'||!/<PubmedArticleSet(?:\s[^>]*)?>[\s\S]*<\/PubmedArticleSet>/.test(xml)||/<(?:ERROR|Error|error)\b/.test(xml))throw sourceError('invalid_response');
 const matched=[];
 for(const article of blocks(xml,'PubmedArticle')){
  const data=(blocks(article,'PubmedData')[0]||'').replace(/<ReferenceList(?:\s[^>]*)?>[\s\S]*<\/ReferenceList>/g,''),ids=blocks(data,'ArticleIdList')[0]||'';
  const dois=[...ids.matchAll(/<ArticleId\s+[^>]*IdType=["']doi["'][^>]*>([\s\S]*?)<\/ArticleId>/g)].map(m=>doi(xmlText(m[1])));
  if(!dois.includes(target))continue;
  const citation=blocks(article,'MedlineCitation')[0]||'';
  const id=xmlText(blocks(citation,'PMID')[0]||'');
  matched.push({source:'PubMed',status:'matched',id,doi:target,origin:'MED',evidenceFamily:'PubMed',publicationTypes:types(blocks(blocks(citation,'PublicationTypeList')[0]||'','PublicationType').map(xmlText)),journal:xmlText(blocks(blocks(citation,'Journal')[0]||'','Title')[0]||''),abstract:clean([...citation.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m=>{const label=/\bLabel=["']([^"']*)["']/.exec(m[1]);return (label?xmlText(label[1])+': ':'')+xmlText(m[2])}).join('\n')),url:/^\d+$/.test(id)?'https://pubmed.ncbi.nlm.nih.gov/'+id+'/':''});
 }
 return matched.length===1?matched[0]:{source:'PubMed',status:matched.length?'ambiguous':'not_found',publicationTypes:[]};
}
const clockSQL="CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const sleep=(ms,signal)=>new Promise((resolve,reject)=>{signal.throwIfAborted();const abort=()=>{clearTimeout(timer);reject(signal.reason)};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},ms);signal.addEventListener('abort',abort,{once:true})});
export async function evidenceFetch(db,url,fetchImpl=fetch,timeoutMs=15000){
 const u=new URL(url);if(!((u.origin==='https://www.ebi.ac.uk'&&u.pathname==='/europepmc/webservices/rest/search')||(u.origin==='https://eutils.ncbi.nlm.nih.gov'&&['/entrez/eutils/esearch.fcgi','/entrez/eutils/efetch.fcgi','/entrez/eutils/esummary.fcgi'].includes(u.pathname))))fail('不支持的文献来源');
 const signal=AbortSignal.timeout(Math.max(1,Math.min(15000,timeoutMs))),token=crypto.randomUUID();
 // Share one global slot with Crossref across isolates/users; <=1 request/sec is below NCBI's unkeyed 3/sec.
 try{await db.prepare('INSERT OR IGNORE INTO crossref_gate(id) VALUES(1)').run();
 for(;;){signal.throwIfAborted();if(await db.prepare(`UPDATE crossref_gate SET token=?,lease_until=${clockSQL}+30000 WHERE id=1 AND lease_until<=${clockSQL} AND next_at<=${clockSQL} RETURNING spacing`).bind(token).first())break;await sleep(250,signal)}}catch(error){throw sourceError(signal.aborted?'queue_timeout':'storage_error')}
 let retry=0;
 try{
  const r=await fetchImpl(u,{signal,redirect:'manual',headers:{Accept:'application/json, application/xml, text/xml','User-Agent':'KnowledgeAtlas/3.0 (bibliographic evidence)'}});
  if(r.status===429||r.status===503){const h=r.headers.get('retry-after');retry=/^\d+$/.test(h||'')?Math.min(Number(h)*1000,86400000):Math.max(60000,Math.min(Date.parse(h||'')-Date.now()||0,86400000))}
  if(!r.ok)throw sourceError(r.status===429?'rate_limited':'http_error',r.status);
  if(Number(r.headers.get('content-length'))>2*1024*1024)throw sourceError('response_too_large');
  const reader=r.body?.getReader();if(!reader)return '';let size=0;const parts=[];
  try{for(;;){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024)throw sourceError('response_too_large');parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
  const bytes=new Uint8Array(size);let at=0;for(const p of parts){bytes.set(p,at);at+=p.length}return new TextDecoder().decode(bytes);
 }catch(error){if(error?.evidenceCode)throw error;throw sourceError(signal.aborted?'request_timeout':'network_error')}finally{await db.prepare(`UPDATE crossref_gate SET token=NULL,lease_until=0,spacing=MAX(spacing,1000),next_at=${clockSQL}+MAX(spacing,1000,?) WHERE id=1 AND token=?`).bind(retry,token).run()}
}
export async function collectEvidence(target,fetchText,now=new Date().toISOString()){
 target=doi(target);if(!validDOI(target))return {version:EVIDENCE_VERSION,checkedAt:now,status:'unknown',sources:[],reason:'invalid_doi'};
 const sources=[];
 try{const u=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');u.search=new URLSearchParams({query:'DOI:"'+target.replace(/["\\]/g,'')+'"',format:'json',resultType:'core',pageSize:'100'}).toString();sources.push(parseEuropePMC(JSON.parse(await fetchText(u)),target))}catch(error){sources.push(safeFailure('EuropePMC','search',error))}
 let stage='search';
 try{
  const u=new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi');u.search=new URLSearchParams({db:'pubmed',term:'"'+target.replace(/["\\]/g,'')+'"[AID]',retmode:'json',retmax:'10',tool:'KnowledgeAtlas'}).toString();
  const data=JSON.parse(await fetchText(u));if(data.error||data.esearchresult?.ERROR)throw sourceError('invalid_response');const ids=data.esearchresult?.idlist;if(!Array.isArray(ids))throw sourceError('invalid_response');
  if(!ids.length)sources.push({source:'PubMed',status:'not_found',publicationTypes:[]});
  else{if(ids.length>10||ids.some(id=>!/^\d+$/.test(String(id))))throw sourceError('invalid_response');stage='fetch';const f=new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi');f.search=new URLSearchParams({db:'pubmed',id:ids.join(','),retmode:'xml',tool:'KnowledgeAtlas'}).toString();sources.push(parsePubMed(await fetchText(f),target))}
 }catch(error){sources.push(safeFailure('PubMed',stage,error))}
 return {version:EVIDENCE_VERSION,checkedAt:now,status:reconcileEvidence(sources),sources};
}
export async function enrichCandidates(state,ids,fetchText,now=new Date().toISOString()){
 if(!Array.isArray(ids)||!ids.length||ids.length>5||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))fail('每次请选择 1–5 篇文献');
 const candidates=state.discovery?.candidates||[];const selected=ids.map(id=>candidates.find(c=>c.id===id));if(selected.some(c=>!c))fail('候选文献已变化，请刷新后重试',409);
 const result={checked:0,filledAbstracts:0,statuses:Object.fromEntries(EVIDENCE_STATUSES.map(s=>[s,0]))};
 for(const c of selected){const evidence=await collectEvidence(c.doi,fetchText,now);c.evidence=evidence;result.checked++;result.statuses[evidence.status]++;if(!c.abstract?.trim()){const source=evidence.sources.find(s=>s.status==='matched'&&s.abstract);if(source){c.abstract=source.abstract;c.abstractSource={source:source.source,id:source.id,checkedAt:now};result.filledAbstracts++}}}
 return result;
}
export function confirmCandidateType(state,body,now=new Date().toISOString()){
 const ids=body.candidateIds;
 if(body.confirmed!==true||!['article','review'].includes(body.type)||!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))fail('请确认选中文献的原文类型');
 const selected=ids.map(id=>state.discovery?.candidates.find(c=>c.id===id));if(selected.some(c=>!c))fail('候选文献已变化，请刷新后重试',409);
 for(const c of selected)c.typeConfirmation={type:body.type,confirmedAt:now,source:'user'};
 return {confirmed:selected.length,type:body.type};
}
