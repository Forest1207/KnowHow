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
 return 'unknown';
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
 const r=matches[0],pmid=String(r.pmid||(r.source==='MED'?r.id:'')),pmcid=String(r.pmcid||'').toUpperCase();return {source:'EuropePMC',status:'matched',id:clean(r.id,100),...(/^\d{1,12}$/.test(pmid)?{pmid}:{}),...(/^PMC\d+$/.test(pmcid)?{pmcid}:{}),doi:target,origin:clean(r.source,50),evidenceFamily:r.source==='MED'?'PubMed':'EuropePMC',publicationTypes:types(r.pubTypeList?.pubType),journal:clean(r.journalInfo?.journal?.title,500),abstract:clean(r.abstractText),url:r.source==='MED'&&/^\d+$/.test(String(r.id))?'https://pubmed.ncbi.nlm.nih.gov/'+r.id+'/':'https://europepmc.org/article/'+encodeURIComponent(r.source||'')+'/'+encodeURIComponent(r.id||'')};
}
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
  const pmcid=xmlText(/<ArticleId\s+[^>]*IdType=["']pmc["'][^>]*>([\s\S]*?)<\/ArticleId>/.exec(ids)?.[1]||'').toUpperCase();
  matched.push({source:'PubMed',status:'matched',id,...(/^\d{1,12}$/.test(id)?{pmid:id}:{}),...(/^PMC\d+$/.test(pmcid)?{pmcid}:{}),doi:target,origin:'MED',evidenceFamily:'PubMed',publicationTypes:types(blocks(blocks(citation,'PublicationTypeList')[0]||'','PublicationType').map(xmlText)),journal:xmlText(blocks(blocks(citation,'Journal')[0]||'','Title')[0]||''),abstract:clean([...citation.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m=>{const label=/\bLabel=["']([^"']*)["']/.exec(m[1]);return (label?xmlText(label[1])+': ':'')+xmlText(m[2])}).join('\n')),url:/^\d+$/.test(id)?'https://pubmed.ncbi.nlm.nih.gov/'+id+'/':''});
 }
 return matched.length===1?matched[0]:{source:'PubMed',status:matched.length?'ambiguous':'not_found',publicationTypes:[]};
}
const clockSQL="CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const sleep=(ms,signal)=>new Promise((resolve,reject)=>{signal.throwIfAborted();const abort=()=>{clearTimeout(timer);reject(signal.reason)};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},ms);signal.addEventListener('abort',abort,{once:true})});
const withSignal=(promise,signal)=>new Promise((resolve,reject)=>{
 const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason)};
 signal.addEventListener('abort',abort,{once:true});
 Promise.resolve(promise).then(value=>{signal.removeEventListener('abort',abort);resolve(value)},error=>{signal.removeEventListener('abort',abort);reject(error)});
 if(signal.aborted)abort();
});
export async function evidenceFetch(db,url,fetchImpl=fetch,timeoutMs=15000,externalSignal){
 const u=new URL(url);if(!((u.origin==='https://www.ebi.ac.uk'&&(u.pathname==='/europepmc/webservices/rest/search'||/^\/europepmc\/webservices\/rest\/MED\/\d{1,12}\/(?:references|citations)$/.test(u.pathname)))||(u.origin==='https://export.arxiv.org'&&u.pathname==='/api/query')||(u.origin==='https://eutils.ncbi.nlm.nih.gov'&&['/entrez/eutils/esearch.fcgi','/entrez/eutils/efetch.fcgi','/entrez/eutils/esummary.fcgi'].includes(u.pathname))))fail('不支持的文献来源');
 const timeout=AbortSignal.timeout(Math.max(1,Math.min(15000,timeoutMs))),signal=externalSignal?AbortSignal.any([timeout,externalSignal]):timeout,token=crypto.randomUUID();
 // Share provider pacing with identifier lookups, without blocking unrelated sources.
 const provider=u.origin==='https://export.arxiv.org'?'arxiv':u.origin==='https://eutils.ncbi.nlm.nih.gov'?'pmid':'europepmc',spacing=provider==='arxiv'?3000:1000;
 try{signal.throwIfAborted();await db.prepare('INSERT INTO identifier_gate(provider) VALUES(?) ON CONFLICT(provider) DO NOTHING').bind(provider).run();
 for(;;){signal.throwIfAborted();if(await db.prepare(`UPDATE identifier_gate SET token=?,lease_until=${clockSQL}+30000 WHERE provider=? AND lease_until<=${clockSQL} AND next_at<=${clockSQL} RETURNING spacing`).bind(token,provider).first())break;await sleep(250,signal)}}catch{throw sourceError(signal.aborted?'queue_timeout':'storage_error')}
 let retry=0;
 try{
  signal.throwIfAborted();
  const response=Promise.resolve(fetchImpl(u,{signal,redirect:'manual',headers:{Accept:'application/json, application/xml, text/xml','User-Agent':'KnowledgeAtlas/3.0 (bibliographic evidence)'}}));
  void response.then(r=>{if(signal.aborted)void r?.body?.cancel().catch(()=>{})},()=>{});
  const r=await withSignal(response,signal);
  signal.throwIfAborted();
  if(r.status===429||r.status===503){const h=r.headers.get('retry-after');retry=/^\d+$/.test(h||'')?Math.min(Number(h)*1000,86400000):Math.max(60000,Math.min(Date.parse(h||'')-Date.now()||0,86400000))}
  if(!r.ok){void r.body?.cancel().catch(()=>{});throw sourceError(r.status===429?'rate_limited':'http_error',r.status)}
  if(Number(r.headers.get('content-length'))>2*1024*1024){void r.body?.cancel().catch(()=>{});throw sourceError('response_too_large')}
  const reader=r.body?.getReader();if(!reader)return '';let size=0;const parts=[];
  try{for(;;){signal.throwIfAborted();const {done,value}=await withSignal(reader.read(),signal);signal.throwIfAborted();if(done)break;size+=value.byteLength;if(size>2*1024*1024)throw sourceError('response_too_large');parts.push(value)}}finally{void reader.cancel().catch(()=>{});reader.releaseLock()}
  const bytes=new Uint8Array(size);let at=0;for(const p of parts){bytes.set(p,at);at+=p.length}return new TextDecoder().decode(bytes);
 }catch(error){if(error?.evidenceCode)throw error;throw sourceError(signal.aborted?'request_timeout':'network_error')}finally{try{await db.prepare(`UPDATE identifier_gate SET token=NULL,lease_until=0,spacing=MAX(spacing,?),next_at=${clockSQL}+MAX(spacing,?,?) WHERE provider=? AND token=?`).bind(spacing,spacing,retry,provider,token).run()}catch{throw sourceError('storage_error')}}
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
 for(const c of selected){
  const evidence=await collectEvidence(c.doi,fetchText,now);c.evidence=evidence;result.checked++;result.statuses[evidence.status]++;
  const verified=evidence.sources.filter(s=>s.status==='matched'&&s.doi===doi(c.doi));
  // DOI lookups provide complete publication identities, not title-based aliases.
  // Do not keep an old preprint PMCID when the PMID is corrected to the publication.
  const coherent=['pmid','pmcid'].every(key=>new Set(verified.map(s=>s[key]).filter(Boolean)).size<=1);
  if(coherent&&verified.length){
   const pmid=verified.find(s=>s.pmid)?.pmid,pmcid=verified.find(s=>s.pmcid)?.pmcid;
   if(pmid&&c.pmid&&pmid!==c.pmid&&!pmcid)delete c.pmcid;
   if(pmid)c.pmid=pmid;
   if(pmcid)c.pmcid=pmcid;
   if(Array.isArray(c.sourceRecords))for(const source of verified){
    if(!c.sourceRecords.some(s=>s.source===source.source&&s.id===source.id&&s.doi===source.doi&&s.pmid===source.pmid&&s.pmcid===source.pmcid))c.sourceRecords.push({...source,checkedAt:now});
   }
   if(c.sourceRecords?.length>10)c.sourceRecords=c.sourceRecords.slice(-10);
  }
  if(!c.abstract?.trim()){const source=verified.find(s=>s.abstract);if(source){c.abstract=source.abstract;c.abstractSource={source:source.source,id:source.id,checkedAt:now};result.filledAbstracts++}}
 }
 return result;
}
export function confirmCandidateType(state,body,now=new Date().toISOString()){
 const ids=body.candidateIds;
 if(body.confirmed!==true||!['article','review'].includes(body.type)||!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))fail('请确认选中文献的原文类型');
 const selected=ids.map(id=>state.discovery?.candidates.find(c=>c.id===id));if(selected.some(c=>!c))fail('候选文献已变化，请刷新后重试',409);
 for(const c of selected)c.typeConfirmation={type:body.type,confirmedAt:now,source:'user'};
 return {confirmed:selected.length,type:body.type};
}
