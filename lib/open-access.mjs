// OpenAlex enrichment and bounded PDF download for identifier lookup.
const MAX_BYTES=20*1024*1024,MAX_ABSTRACT=20000;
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
async function europePmcWork(candidate,{fetchImpl=fetch,timeoutMs=5000}={}){
 let query='';
 if(candidate?.doi)query='DOI:'+candidate.doi;
 else if(candidate?.pmid)query='EXT_ID:'+candidate.pmid+' AND SRC:MED';
 else if(candidate?.pmcid)query='PMCID:'+candidate.pmcid;
 else return null;
 const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.searchParams.set('query',query);url.searchParams.set('format','json');url.searchParams.set('resultType','core');url.searchParams.set('pageSize','25');
 let response;try{response=await fetchImpl(url,{signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}})}catch{return null}
 if(!response.ok)return null;
 let data;try{data=await response.json()}catch{return null}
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
async function openAlexWork(candidate,{fetchImpl=fetch,timeoutMs=5000,apiKey=''}={}){
 let filter='';
 if(candidate?.doi)filter='doi:'+candidate.doi;
 else if(candidate?.pmid)filter='pmid:'+candidate.pmid;
 else if(candidate?.pmcid)filter='pmcid:'+candidate.pmcid;
 else if(candidate?.isbn)filter='isbn:'+candidate.isbn;
 if(!filter)return null;
 const url=new URL('https://api.openalex.org/works');
 url.searchParams.set('filter',filter);url.searchParams.set('per-page','1');url.searchParams.set('select','id,abstract_inverted_index,best_oa_location,open_access');if(apiKey)url.searchParams.set('api_key',apiKey);
 let response;try{response=await fetchImpl(url,{signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}})}catch{return null}
 if(!response.ok)return null;
 let data;try{data=await response.json()}catch{return null}
 return data?.results?.[0]||null;
}
async function pmcCloudPdf(pmcid,{fetchImpl=fetch,timeoutMs=5000}={}){
 const id=String(pmcid||'').toUpperCase();
 if(!/^PMC\d+$/.test(id))return '';
 const list=new URL('https://pmc-oa-opendata.s3.amazonaws.com/');
 list.searchParams.set('list-type','2');list.searchParams.set('prefix',id+'.');list.searchParams.set('max-keys','20');
 let response;try{response=await fetchImpl(list,{signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/xml'}})}catch{return ''}
 if(!response.ok)return '';
 let xml;try{xml=await response.text()}catch{return ''}
 const keys=[...String(xml).matchAll(/<Key>([^<]+)<\/Key>/g)].map(match=>match[1]);
 const pdf=keys.filter(key=>/\.pdf$/i.test(key)).sort().at(-1);
 return pdf?'https://pmc-oa-opendata.s3.amazonaws.com/'+pdf.split('/').map(encodeURIComponent).join('/'):'';
}
async function crossrefPdf(candidate,{fetchImpl=fetch,timeoutMs=5000}={}){
 if(!candidate?.doi)return '';
 let response;try{response=await fetchImpl('https://api.crossref.org/works/'+encodeURIComponent(candidate.doi),{signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}})}catch{return ''}
 if(!response.ok)return '';
 let message;try{message=(await response.json())?.message}catch{return ''}
 if(!message||typeof message!=='object')return '';
 const licenses=Array.isArray(message.license)?message.license:[];
 const oa=licenses.some(item=>/creativecommons\.org\/(?:licenses|publicdomain)/i.test(String(item?.URL||'')));
 if(!oa)return '';
 const link=(Array.isArray(message.link)?message.link:[]).find(item=>String(item?.['content-type']||'').toLowerCase()==='application/pdf'&&/^https:/i.test(String(item?.URL||'')));
 return link?String(link.URL):'';
}
export async function enrichIdentifierResult(result,{fetchImpl=fetch,timeoutMs=5000,openAlexApiKey=''}={}){
 const candidates=await Promise.all((result?.candidates||[]).map(async candidate=>{
  const enriched={...candidate};
  try{
   const pmc=await europePmcWork(candidate,{fetchImpl,timeoutMs});
   if(pmc){
    if(!enriched.abstract)enriched.abstract=htmlText(pmc.abstractText);
    if(pmc.pmcid)enriched.pmcid=String(pmc.pmcid).toUpperCase();
    const urls=Array.isArray(pmc.fullTextUrlList?.fullTextUrl)?pmc.fullTextUrlList.fullTextUrl:[];
    let pdf=urls.find(item=>['OA','F'].includes(item?.availabilityCode)&&item?.documentStyle==='pdf'&&/^https:/i.test(String(item?.url||'')))?.url||'';
    if(!pdf&&pmc.pmcid&&pmc.isOpenAccess==='Y')pdf='https://europepmc.org/articles/'+encodeURIComponent(pmc.pmcid)+'?pdf=render';
    const cloud=pmc.pmcid?await pmcCloudPdf(pmc.pmcid,{fetchImpl,timeoutMs}).catch(()=> ''):'';
    if(cloud){enriched.pdfUrl=cloud;enriched.oa=true}else if(pdf){try{enriched.pdfUrl=checkedPdfUrl(pdf).href;enriched.oa=true}catch{}}
   }else{
    const work=await openAlexWork(candidate,{fetchImpl,timeoutMs,apiKey:openAlexApiKey});
    if(work){
     if(!enriched.abstract)enriched.abstract=abstractFromInvertedIndex(work.abstract_inverted_index);
     let pdf='';try{pdf=checkedPdfUrl(work.best_oa_location?.pdf_url||work.open_access?.oa_url||'').href}catch{}
     if(pdf){enriched.pdfUrl=pdf;enriched.oa=true;enriched.license=text(work.best_oa_location?.license).slice(0,100)}
    }
   }
   if(!enriched.pdfUrl)try{const pdf=await crossrefPdf(candidate,{fetchImpl,timeoutMs});if(pdf){enriched.pdfUrl=pdf;enriched.oa=true}}catch{}
  }catch{}
  if(enriched.arxiv&&!enriched.pdfUrl){enriched.pdfUrl=directPdf(enriched);enriched.oa=true}
  return enriched;
 }));
 return {...result,candidates};
}
function filenameFor(candidate,header=''){
 const match=/filename\*?=(?:UTF-8''|"?)([^";]+)/i.exec(String(header||''));
 const raw=match?match[1]:'';
 const base=raw||text(candidate?.title)||('paper-'+Date.now());
 const name=base.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g,'_').trim().slice(0,180)||'paper';
 return /\.pdf$/i.test(name)?name:name+'.pdf';
}
export async function downloadOpenAccessPdf(candidate,{fetchImpl=fetch,timeoutMs=20000,openAlexApiKey=''}={}){
 const result=await enrichIdentifierResult({candidates:[candidate]},{fetchImpl,timeoutMs:5000,openAlexApiKey});
 const crossref=await crossrefPdf(candidate,{fetchImpl,timeoutMs:5000}).catch(()=> '');
 const cloud=candidate.pmcid?await pmcCloudPdf(candidate.pmcid,{fetchImpl,timeoutMs:5000}).catch(()=> ''):'';
 const targets=[...new Set([cloud,result.candidates?.[0]?.pdfUrl,directPdf(candidate),crossref].filter(Boolean))];
 if(!targets.length)return null;
 let lastError=null;
 for(const target of targets){
  try{return await fetchPdf(target,{fetchImpl,timeoutMs,title:result.candidates?.[0]||candidate})}catch(error){lastError=error}
 }
 throw lastError||problem('开放获取全文暂不可用');
}
async function fetchPdf(target,{fetchImpl,timeoutMs,title}){
 let url=checkedPdfUrl(target);
 for(let hop=0;hop<4;hop++){
  const response=await fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/pdf,*/*;q=0.8'}});
  if([301,302,303,307,308].includes(response.status)){
   const next=response.headers.get('location');if(!next)throw problem('开放获取链接重定向无效');
   url=checkedPdfUrl(new URL(next,url).href);continue;
  }
  if(!response.ok)throw problem(`开放获取全文暂不可用（HTTP ${response.status}）`);
  const declared=Number(response.headers.get('content-length'));
  if(declared>MAX_BYTES)throw problem('开放获取全文超过 20 MB');
  if(!response.body?.getReader)throw problem('开放获取全文无法读取');
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)throw problem('开放获取全文超过 20 MB');chunks.push(value)}
  }finally{void reader.cancel().catch(()=>{});reader.releaseLock()}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  if(bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw problem('开放获取链接返回的不是 PDF');
  return {bytes,filename:filenameFor(title,response.headers.get('content-disposition'))};
 }
 throw problem('开放获取链接重定向过多');
}
