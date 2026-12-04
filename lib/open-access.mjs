import {requestDeadline, fetchWithSignal, cancelResponse, readResponseText, readResponseBytes} from './response-lifecycle.mjs';

const MAX_BYTES=20*1024*1024,MAX_METADATA_BYTES=2*1024*1024,MAX_ABSTRACT=20000;
const problem=(message,status=502)=>Object.assign(new Error(message),{status});
const text=value=>String(value||'').replace(/\s+/g,' ').trim();
export function abstractFromInvertedIndex(index){
 if(!index||typeof index!=='object'||Array.isArray(index))return '';
 const words=[];let max=0;
 for(const [word,positions] of Object.entries(index)){
  if(typeof word!=='string'||!Array.isArray(positions))continue;
  for(const position of positions)if(Number.isInteger(position)&&position>=0&&position<MAX_ABSTRACT){words[position]=word;if(position>max)max=position}
 }
 return words.slice(0,max+1).filter(Boolean).join(' ').slice(0,MAX_ABSTRACT);
}
const privateHost=host=>{
 const h=String(host||'').toLowerCase().replace(/\.$/,'');
 if(!h||h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||h.endsWith('.internal')||h==='[::1]')return true;
 if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)){
  const [a,b]=h.split('.').map(Number);
  return a===0||a===10||a===127||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);
 }
 return h.includes(':');
};
function checkedPdfUrl(value){
 let url;try{url=new URL(String(value||''))}catch{throw problem('开放获取链接无效')}
 if(url.protocol!=='https:'||url.username||url.password||(url.port&&url.port!=='443')||privateHost(url.hostname))throw problem('开放获取链接不安全');
 return url;
}
const directPdf=candidate=>{
 if(candidate?.arxiv)return 'https://arxiv.org/pdf/'+encodeURIComponent(candidate.arxiv)+'.pdf';
 const plos=/^10\.1371\/journal\.(pone|pbio|pgen|pcbi|pmed|ppat|pntd)\./i.exec(String(candidate?.doi||''));
 if(plos){const slug={pone:'plosone',pbio:'plosbiology',pgen:'plosgenetics',pcbi:'ploscompbiol',pmed:'plosmedicine',ppat:'plospathogens',pntd:'plosntds'}[plos[1].toLowerCase()];return 'https://journals.plos.org/'+slug+'/article/file?id='+encodeURIComponent(candidate.doi)+'&type=printable'}
 if(candidate?.pmcid)return 'https://europepmc.org/articles/'+encodeURIComponent(candidate.pmcid)+'?pdf=render';
 return '';
};
const decodeHtml=value=>String(value||'').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(all,code)=>{if(code[0]!=='#')return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[code.toLowerCase()];const n=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1));return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):''});
const htmlText=value=>decodeHtml(String(value||'').replace(/<\/?(?:jats:)?(?:p|div|span|b|i|em|strong|sup|sub|br|h[1-6]|ul|ol|li|section|title|italic|bold|sec|xref|ext-link)(?=\s|\/?>)(?:\s+[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s<>"'=]+))?)*\s*\/?>/gi,' ')).replace(/\s+/g,' ').trim().slice(0,MAX_ABSTRACT);
const normDoi=value=>String(value||'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').trim().toLowerCase();
async function metadataText(url,{fetchImpl,timeoutMs,signal:externalSignal},accept='application/json'){
 const deadline=requestDeadline(timeoutMs,new DOMException('The operation was aborted due to timeout','TimeoutError')),signal=externalSignal?AbortSignal.any([deadline.signal,externalSignal]):deadline.signal;
 try{
  const response=await fetchWithSignal(fetchImpl,url,{signal,headers:{Accept:accept}});
  if(!response.ok){cancelResponse(response);return null}
  return await readResponseText(response,{maxBytes:MAX_METADATA_BYTES,signal});
 }catch{externalSignal?.throwIfAborted();return null}
 finally{deadline.dispose()}
}
async function metadataJson(url,options){
 const raw=await metadataText(url,options);
 try{return JSON.parse(raw)}catch{return null}
}
async function europePmcWork(candidate,{fetchImpl=fetch,timeoutMs=5000,signal}={}){
 let query='';
 if(candidate?.doi)query='DOI:'+candidate.doi;
 else if(candidate?.pmid)query='EXT_ID:'+candidate.pmid+' AND SRC:MED';
 else if(candidate?.pmcid)query='PMCID:'+candidate.pmcid;
 else return null;
 const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.searchParams.set('query',query);url.searchParams.set('format','json');url.searchParams.set('resultType','core');url.searchParams.set('pageSize','25');
 const data=await metadataJson(url,{fetchImpl,timeoutMs,signal});
 const records=Array.isArray(data?.resultList?.result)?data.resultList.result:[];
 const valid=records.filter(record=>{
  if(!record||typeof record!=='object')return false;
  if(candidate.doi&&record.doi&&normDoi(record.doi)!==normDoi(candidate.doi))return false;
  if(candidate.pmid&&record.pmid&&String(record.pmid)!==String(candidate.pmid))return false;
  if(candidate.pmcid&&record.pmcid&&String(record.pmcid).toUpperCase()!==String(candidate.pmcid).toUpperCase())return false;
  return true;
 });
 return valid.find(record=>record.isOpenAccess==='Y'&&(record.pmcid||record.hasPDF==='Y'))||valid[0]||null;
}
async function openAlexWork(candidate,{fetchImpl=fetch,timeoutMs=5000,apiKey='',signal}={}){
 let filter='';
 if(candidate?.doi)filter='doi:'+candidate.doi;
 else if(candidate?.pmid)filter='pmid:'+candidate.pmid;
 else if(candidate?.pmcid)filter='pmcid:'+candidate.pmcid;
 else if(candidate?.isbn)filter='isbn:'+candidate.isbn;
 if(!filter)return null;
 const url=new URL('https://api.openalex.org/works');
 url.searchParams.set('filter',filter);url.searchParams.set('per-page','1');url.searchParams.set('select','id,abstract_inverted_index,best_oa_location,open_access,locations');if(apiKey)url.searchParams.set('api_key',apiKey);
 const data=await metadataJson(url,{fetchImpl,timeoutMs,signal});
 return data?.results?.[0]||null;
}
async function pmcCloudPdf(pmcid,{fetchImpl=fetch,timeoutMs=5000,signal}={}){
 const id=String(pmcid||'').toUpperCase();
 if(!/^PMC\d+$/.test(id))return '';
 const list=new URL('https://pmc-oa-opendata.s3.amazonaws.com/');
 list.searchParams.set('list-type','2');list.searchParams.set('prefix',id+'.');list.searchParams.set('max-keys','20');
 const xml=await metadataText(list,{fetchImpl,timeoutMs,signal},'application/xml');
 const keys=[...String(xml).matchAll(/<Key>([^<]+)<\/Key>/g)].map(match=>match[1]);
 const pdf=keys.filter(key=>/\.pdf$/i.test(key)).sort().at(-1);
 return pdf?'https://pmc-oa-opendata.s3.amazonaws.com/'+pdf.split('/').map(encodeURIComponent).join('/'):'';
}
async function crossrefPdf(candidate,{fetchImpl=fetch,timeoutMs=5000,signal}={}){
 if(!candidate?.doi)return '';
 const message=(await metadataJson('https://api.crossref.org/works/'+encodeURIComponent(candidate.doi),{fetchImpl,timeoutMs,signal}))?.message;
 if(!message||typeof message!=='object')return '';
 const licenses=Array.isArray(message.license)?message.license:[];
 const oa=licenses.some(item=>/creativecommons\.org\/(?:licenses|publicdomain)/i.test(String(item?.URL||'')));
 if(!oa)return '';
 const link=(Array.isArray(message.link)?message.link:[]).find(item=>String(item?.['content-type']||'').toLowerCase()==='application/pdf'&&/^https:/i.test(String(item?.URL||'')));
 return link?String(link.URL):'';
}
export async function enrichIdentifierResult(result,{fetchImpl=fetch,timeoutMs=5000,openAlexApiKey='',signal}={}){
 signal?.throwIfAborted();
 const candidates=await Promise.all((result?.candidates||[]).map(async candidate=>{
  const enriched={...candidate};
  try{
   const pmc=await europePmcWork(candidate,{fetchImpl,timeoutMs,signal});
   if(pmc){
    if(!enriched.abstract)enriched.abstract=htmlText(pmc.abstractText);
    if(pmc.pmcid)enriched.pmcid=String(pmc.pmcid).toUpperCase();
    const urls=Array.isArray(pmc.fullTextUrlList?.fullTextUrl)?pmc.fullTextUrlList.fullTextUrl:[];
    let pdf=urls.find(item=>['OA','F'].includes(item?.availabilityCode)&&item?.documentStyle==='pdf'&&/^https:/i.test(String(item?.url||'')))?.url||'';
    if(!pdf&&pmc.pmcid&&pmc.isOpenAccess==='Y')pdf='https://europepmc.org/articles/'+encodeURIComponent(pmc.pmcid)+'?pdf=render';
    const cloud=pmc.pmcid?await pmcCloudPdf(pmc.pmcid,{fetchImpl,timeoutMs,signal}).catch(()=> ''):'';
    if(cloud){enriched.pdfUrl=cloud;enriched.oa=true}else if(pdf){try{enriched.pdfUrl=checkedPdfUrl(pdf).href;enriched.oa=true}catch{}}
   }
   if(!enriched.pdfUrl){
    const work=await openAlexWork(candidate,{fetchImpl,timeoutMs,apiKey:openAlexApiKey,signal});
    if(work){
     if(!enriched.abstract)enriched.abstract=abstractFromInvertedIndex(work.abstract_inverted_index);
     let pdf='';try{pdf=checkedPdfUrl(work.best_oa_location?.pdf_url||work.open_access?.oa_url||'').href}catch{}
     if(pdf){enriched.pdfUrl=pdf;enriched.oa=true;enriched.license=text(work.best_oa_location?.license).slice(0,100)}
    }
   }
   signal?.throwIfAborted();
   if(!enriched.pdfUrl)try{const pdf=await crossrefPdf(candidate,{fetchImpl,timeoutMs,signal});if(pdf){enriched.pdfUrl=pdf;enriched.oa=true}}catch{}
  }catch{}
  signal?.throwIfAborted();
  if(enriched.arxiv&&!enriched.pdfUrl){enriched.pdfUrl=directPdf(enriched);enriched.oa=true}
  return enriched;
 }));
 return {...result,candidates};
}
function filenameFor(candidate,header=''){
 const match=/filename\*?=(?:UTF-8''|"?)([^";]+)/i.exec(String(header||''));
 let raw=match?match[1]:'';try{raw=decodeURIComponent(raw)}catch{};
 const base=raw||text(candidate?.title)||('paper-'+Date.now());
 const name=base.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g,'_').trim().slice(0,180)||'paper';
 return /\.pdf$/i.test(name)?name:name+'.pdf';
}
/** @param {any} candidate
 * @param {{fetchImpl?: typeof fetch, timeoutMs?: number, openAlexApiKey?: string, signal?: AbortSignal}} [options]
 */
export async function openAccessTargets(candidate,{fetchImpl=fetch,timeoutMs=20000,openAlexApiKey='',signal}={}){
 const deadline=requestDeadline(timeoutMs,problem('原文来源查询超时，请重试',504)),combined=signal?AbortSignal.any([signal,deadline.signal]):deadline.signal;
 try{return await resolveTargets(candidate,{fetchImpl,timeoutMs,openAlexApiKey,signal:combined})}finally{deadline.dispose()}
}
async function resolveTargets(candidate,{fetchImpl,timeoutMs,openAlexApiKey,signal}){
 let failed=false;
 const sourceFetch=fetchImpl;
 const discoveryFetch=async(...args)=>{try{const response=await sourceFetch(...args);if(!response.ok&&response.status!==404&&response.status!==410)failed=true;return response}catch(error){failed=true;throw error}};
 const options={fetchImpl:discoveryFetch,timeoutMs:Math.min(5000,timeoutMs),signal};
 const [record,work,crossref]=await Promise.all([
  europePmcWork(candidate,options),openAlexWork(candidate,{...options,apiKey:openAlexApiKey}),crossrefPdf(candidate,options)
 ]);
 signal?.throwIfAborted();
 const pmcid=record?.pmcid||candidate.pmcid;
 const cloud=pmcid?await pmcCloudPdf(pmcid,options):'';
 signal?.throwIfAborted();
 const europe=(Array.isArray(record?.fullTextUrlList?.fullTextUrl)?record.fullTextUrlList.fullTextUrl:[])
  .filter(item=>['OA','F'].includes(item?.availabilityCode)&&String(item?.documentStyle).toLowerCase()==='pdf').map(item=>item.url);
 const pmc=pmcid&&record?.isOpenAccess==='Y'?directPdf({pmcid}):'';
 const locations=(Array.isArray(work?.locations)?work.locations:[]).filter(location=>location?.is_oa===true);
 const targets=[...new Set([...knownTargets(candidate),cloud,directPdf(candidate),pmc,...europe,work?.best_oa_location?.pdf_url,
  ...locations.map(location=>location.pdf_url),crossref,work?.best_oa_location?.landing_page_url,work?.open_access?.is_oa?work.open_access.oa_url:''].filter(Boolean).flatMap(url=>{try{return [checkedPdfUrl(url).href]}catch{return []}}))].slice(0,8);
 if(!targets.length&&failed)throw problem('暂时无法核实开放来源，请重试');
 return {targets,title:candidate};
}
/** @param {any} candidate
 * @param {{fetchImpl?: typeof fetch, timeoutMs?: number, openAlexApiKey?: string, signal?: AbortSignal}} [options]
 */
export async function downloadOpenAccessPdf(candidate,{fetchImpl=fetch,timeoutMs=20000,openAlexApiKey='',signal}={}){
 const deadline=requestDeadline(timeoutMs,problem('原文下载超时，请重试或打开原文页面',504));
 const combined=signal?AbortSignal.any([signal,deadline.signal]):deadline.signal;
 const tried=new Set(),until=Date.now()+timeoutMs;let lastError=null,blocked=false;
 const attempt=async targets=>{
  const pending=targets.filter(target=>!tried.has(target));
  for(let index=0;index<pending.length;index+=2){
   combined.throwIfAborted();const remaining=until-Date.now();if(remaining<=0)throw problem('原文下载超时，请重试或打开原文页面',504);
   const attemptMs=Math.min(8000,Math.max(1,Math.floor(remaining/Math.ceil((pending.length-index)/2))));
   const batch=new AbortController(),batchSignal=AbortSignal.any([combined,batch.signal]);
   try{return await Promise.any(pending.slice(index,index+2).map(async target=>{
    tried.add(target);
    try{return await fetchPdf(target,{fetchImpl,timeoutMs:attemptMs,title:candidate,signal:batchSignal})}
    catch(error){if(!batch.signal.aborted){if([401,403].includes(error?.sourceStatus))blocked=true;lastError=error}throw error}
   }))}catch{combined.throwIfAborted()}finally{batch.abort()}
  }return null;
 };
 try{
  // Existing PDF links are usable even when metadata services are unavailable.
  const direct=await attempt(knownTargets(candidate));if(direct)return direct;
  const {targets}=await openAccessTargets(candidate,{fetchImpl,timeoutMs,openAlexApiKey,signal:combined});
  const download=await attempt(targets);if(download)return download;
  if(lastError?.message==='开放获取全文超过 20 MB')throw lastError;
  if(blocked)throw problem('找到开放版本，但来源暂时拒绝下载；可打开出版商页面');
  if(lastError)throw lastError;return null;
 }catch(error){combined.throwIfAborted();if(error?.status)throw error;throw problem(error?.name==='TimeoutError'?'原文来源响应超时，请重试':'原文来源连接失败，请重试或打开原文页面',error?.name==='TimeoutError'?504:502)}finally{deadline.dispose()}
}
function knownTargets(candidate){
 return [...new Set([candidate?.pdfUrl,directPdf(candidate),candidate?.url&&(/\.pdf(?:[?#]|$)/i.test(candidate.url)||candidate.oa===true)?candidate.url:''].filter(Boolean).flatMap(value=>{try{return [checkedPdfUrl(value).href]}catch{return []}}))];
}
// Use the saved document identity when attaching; stale search results must not
// silently attach a different paper after the user edits its identifiers.
export function attachmentCandidate(item,input={}){
 const pick=(value,n)=>typeof value==='string'?value.slice(0,n):'';
 const identifiers=value=>{const ids=value?.provenance?.identifiers||{},read=k=>pick(value?.[k]||ids[k],k==='doi'?500:100);return {doi:read('doi'),pmid:read('pmid'),pmcid:read('pmcid'),arxiv:read('arxiv')}};
 const supplied=identifiers(input),saved=item?identifiers(item):supplied;
 const normal=(k,v)=>k==='doi'?normDoi(v):v.trim().toLowerCase();
 if(item&&(Object.keys(saved).some(k=>saved[k]&&supplied[k]&&normal(k,saved[k])!==normal(k,supplied[k]))||(Object.values(supplied).some(Boolean)&&!Object.keys(saved).some(k=>saved[k]&&supplied[k]&&normal(k,saved[k])===normal(k,supplied[k])))))throw problem('文献标识符已更新，请重新查找',409);
 return {...saved,title:pick(item?.title||input.title,1000),pdfUrl:pick(item?.pdfUrl||item?.provenance?.pdfUrl||input.pdfUrl,4000),url:pick(item?.url||input.url,4000),oa:item?.oa===true||input.oa===true};
}
function pagePdfLinks(html,base){
 const links=[];
 for(const tag of html.match(/<(?:meta|link|a)\b[^>]*>/gi)||[]){
  const attrs={};for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[m[1].toLowerCase()]=decodeHtml(m[2]??m[3]??m[4]);
  const isMeta=/^<meta\b/i.test(tag),value=isMeta&&/^(?:citation_pdf_url|wkhealth_pdf_url)$/i.test(attrs.name||attrs.property||'')?attrs.content:!isMeta&&(/application\/pdf/i.test(attrs.type||'')||/\.pdf(?:[?#]|$)/i.test(attrs.href||''))?attrs.href:'';
  if(value)try{links.push(checkedPdfUrl(new URL(value,base).href).href)}catch{}
 }
 return [...new Set(links)].slice(0,5);
}

async function fetchPdf(target,{fetchImpl,timeoutMs,title,signal:externalSignal}){
 let url=checkedPdfUrl(target);
 const deadline=requestDeadline(timeoutMs,new DOMException('The operation was aborted due to timeout','TimeoutError')),signal=externalSignal?AbortSignal.any([deadline.signal,externalSignal]):deadline.signal;
 try{
  const seen=new Set();let pages=0;
  for(let hop=0;hop<8;hop++){
   if(seen.has(url.href))throw problem('原文链接循环跳转');seen.add(url.href);
   const response=await fetchWithSignal(fetchImpl,url,{redirect:'manual',signal,headers:{Accept:'application/pdf,*/*;q=0.8'}});
   if([301,302,303,307,308].includes(response.status)){
    cancelResponse(response);
    const next=response.headers.get('location');if(!next)throw problem('开放获取链接重定向无效');
    url=checkedPdfUrl(new URL(next,url).href);continue;
   }
   if(!response.ok){cancelResponse(response);throw Object.assign(problem('开放获取全文暂不可用'),{sourceStatus:response.status})}
   if(!response.body?.getReader){cancelResponse(response);throw problem('开放获取全文无法读取')}
   const html=/text\/html|application\/xhtml\+xml/i.test(response.headers.get('content-type')||'');
   let bytes;
   try{bytes=await readResponseBytes(response,{maxBytes:html?MAX_METADATA_BYTES:MAX_BYTES,signal})}
   catch(error){if(error?.code==='response_too_large')throw problem(html?'原文页面超过 2 MB':'开放获取全文超过 20 MB');throw error}
   if(bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-'){
    if(pages++<2){const links=pagePdfLinks(new TextDecoder().decode(bytes),url).filter(link=>!seen.has(link));if(links.length){url=new URL(links[0]);continue}}
    throw problem('原文页面未提供可下载的 PDF；可打开原文页面查看');
   }
   return {bytes,filename:filenameFor(title,response.headers.get('content-disposition'))};
  }
  throw problem('开放获取链接重定向过多');
 }finally{deadline.dispose()}
}
