import {extractPDF} from './ai-attachments.mjs';
import {sharedCrossrefFetch} from './crossref-gate.mjs';
const DOI_PATTERN=/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/i,ARXIV_PATTERN=/\b(?:arXiv:\s*|arxiv\.org\/abs\/)(\d{4}\.\d{4,5})(?:v\d+)?\b/i,PMID_PATTERN=/\bPMID:?\s*(\d{7,9})\b/i,PMCID_PATTERN=/\b(PMC\d{6,9})\b/i,TITLE_LIMIT=300,MAX_CANDIDATES=5,MAX_PAGES=3,TITLE_MATCH_MIN=.95;
const problem=(message,status=400)=>Object.assign(new Error(message),{status});
export function normalizeDoi(value){
 const raw=String(value||'').trim().replace(/^doi:\s*/i,'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/[.,;]+$/,'');
 const match=raw.match(/^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i);
 return match?match[0].toLowerCase():'';
}
function cleanTitle(value,minLength=8){
 const title=String(value||'').replace(/\s+/g,' ').trim();
 if(title.length<minLength||title.length>TITLE_LIMIT)return '';
 if(/^(untitled|microsoft word\b|document\d*$|pdf$|scan$|article$|manuscript$)/i.test(title))return '';
 if(/^(arxiv:|\[?(cs|math|physics|q-bio|stat|eess)\.|doi\b|https?:|www\.|©|copyright|provided proper attribution|reproduce|permission|all rights|license|preprint)/i.test(title))return '';
 return title;
}
const normalizeTitle=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/<[^>]*>/g,' ').replace(/&[a-z]+;/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim();
const titleTokens=value=>normalizeTitle(value).split(' ').filter(Boolean);
function lcsLength(a,b){
 const dp=new Array(b.length+1).fill(0);
 for(let i=1;i<=a.length;i++){let previous=0;for(let j=1;j<=b.length;j++){const saved=dp[j];dp[j]=a[i-1]===b[j-1]?previous+1:Math.max(dp[j],dp[j-1]);previous=saved}}
 return dp[b.length];
}
export function titleSimilarity(query,title){
 const a=[...titleTokens(query)],b=[...titleTokens(title)];
 if(!a.length||!b.length)return 0;
 const left=normalizeTitle(query),right=normalizeTitle(title);
 if(left===right)return 1;
 if(left.length>=30&&right.length>=30){const short=left.length<right.length?left:right,long=left.length<right.length?right:left;if(short.length/long.length>=.7&&long.includes(short))return .98;}
 return 2*lcsLength(a,b)/(a.length+b.length);
}
export function rankCandidates(query,candidates){
 return candidates.map(candidate=>{const score=titleSimilarity(query,candidate.title);return {...candidate,match:{kind:'title',score:Math.round(score*100)/100}}}).filter(candidate=>candidate.match.score>=TITLE_MATCH_MIN).sort((a,b)=>b.match.score-a.match.score||String(a.doi||'').localeCompare(String(b.doi||''))).slice(0,MAX_CANDIDATES);
}
function guessTitle(text){
 const lines=String(text||'').split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean);
 const skip=/^(abstract|introduction|keywords?|received|accepted|published|doi\b|https?:|www\.|©|copyright|journal|volume|issue|contents|article|research article|open access|figure|table|reproduce|journalistic|permission|all rights|license|arxiv|preprint)\b/i;
 const stop=lines.findIndex(line=>/^(abstract|introduction|keywords?)\b/i.test(line));
 const head=stop>0?lines.slice(0,stop):lines;
 return head.slice(0,24).filter(line=>line.length>=18&&line.length<=TITLE_LIMIT&&!skip.test(line)&&!/^[\d\s.,:;()\-–—]+$/.test(line)).sort((a,b)=>b.length-a.length)[0]||'';
}
export function pdfHints(text,info={}){
 const plain=String(text||'').replace(/^\[第 \d+ 页\]\s*/gm,'').replace(/\r/g,'');
 const doi=normalizeDoi(plain.match(DOI_PATTERN)?.[0]);
 const title=cleanTitle(info.title)||cleanTitle(info.pageTitle)||guessTitle(plain);
 const arxiv=(plain.match(ARXIV_PATTERN)?.[1]||'').replace(/v\d+$/i,''),pmid=plain.match(PMID_PATTERN)?.[1]||'',pmcid=(plain.match(PMCID_PATTERN)?.[1]||'').toUpperCase();
 const query=(doi||arxiv||pmid||pmcid||title||plain.replace(/\s+/g,' ').trim().slice(0,400)).slice(0,500);
 return {doi,arxiv,pmid,pmcid,title,query};
}
export function crossrefMetadataURL(query,rows=MAX_CANDIDATES,doi=''){
 const url=new URL('https://api.crossref.org/works');
 if(doi)url.searchParams.set('filter','doi:'+doi);else url.searchParams.set('query.bibliographic',query);
 url.searchParams.set('rows',String(rows));
 return url;
}
const decodeEntities=value=>String(value||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ');
const plainAbstract=value=>decodeEntities(String(value||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim().slice(0,100000);
function dateOf(work){
 const parts=work?.published?.['date-parts']?.[0]||work?.issued?.['date-parts']?.[0]||[];
 return parts.map((part,index)=>index?String(part).padStart(2,'0'):String(part)).join('-');
}
export function candidateFromWork(work){
 if(!work||typeof work!=='object')return null;
 const title=cleanTitle(Array.isArray(work.title)?work.title[0]:work.title,1);if(!title)return null;
 const doi=normalizeDoi(work.DOI);
 const rawUrl=String(work.URL||'');
 return {title,authors:(Array.isArray(work.author)?work.author:[]).map(a=>[a?.given,a?.family].filter(Boolean).join(' ')).filter(Boolean).join('; ').slice(0,3000),journal:Array.isArray(work['container-title'])?String(work['container-title'][0]||'').slice(0,300):'',date:dateOf(work),type:String(work.type||'').slice(0,100),doi,url:doi?'https://doi.org/'+doi:(/^https:\/\//i.test(rawUrl)?rawUrl:''),abstract:plainAbstract(work.abstract)};
}
export function candidatesFromPayload(payload){
 const items=payload?.message?.items;
 if(!Array.isArray(items))throw problem('Crossref 响应格式无效',502);
 return items.map(candidateFromWork).filter(Boolean).slice(0,MAX_CANDIDATES);
}
async function crossrefCandidates(db,url){
 const response=await sharedCrossrefFetch(db,url);
 if(!response.ok)throw problem(response.status===429||response.status===503?'Crossref 请求暂缓，请稍后重试':`Crossref 暂不可用（HTTP ${response.status}）`,502);
 let payload;try{payload=await response.json()}catch{throw problem('Crossref 响应格式无效',502)}
 return candidatesFromPayload(payload);
}
async function fetchText(url,accept,timeout=10000){
 let response;
 try{response=await fetch(url,{signal:AbortSignal.timeout(timeout),headers:{Accept:accept}})}catch{throw problem('文献服务连接失败，请稍后重试',502)}
 if(!response.ok)throw problem(`文献服务暂不可用（HTTP ${response.status}）`,502);
 return response.text();
}
const xmlTag=(entry,tag)=>{const match=String(entry||'').match(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','i'));return match?decodeEntities(match[1].replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim():''};
export function arxivCandidates(xml,id){
 const expected=String(id||'').replace(/v\d+$/i,'');
 return [...String(xml||'').matchAll(/<entry>([\s\S]*?)<\/entry>/gi)].map(match=>{
  const entry=match[1],entryId=xmlTag(entry,'id'),short=(entryId.match(/abs\/([^<\s]+)$/)?.[1]||'').replace(/v\d+$/i,'');
  if(!short||short!==expected)return null;
  const title=cleanTitle(xmlTag(entry,'title'),1);if(!title)return null;
  const doi=normalizeDoi(xmlTag(entry,'arxiv:doi'));
  return {title,authors:[...entry.matchAll(/<author>([\s\S]*?)<\/author>/gi)].map(a=>xmlTag(a[1],'name')).filter(Boolean).join('; ').slice(0,3000),journal:xmlTag(entry,'arxiv:journal_ref')||'arXiv',date:xmlTag(entry,'published').slice(0,10),type:'preprint',doi,url:'https://arxiv.org/abs/'+short,abstract:plainAbstract(xmlTag(entry,'summary')),source:'arXiv',match:{kind:'arxiv',score:1}};
 }).filter(Boolean).slice(0,MAX_CANDIDATES);
}
export function europePmcCandidates(payload,id){
 const results=payload?.resultList?.result;
 if(!Array.isArray(results))throw problem('Europe PMC 响应格式无效',502);
 const wanted=String(id||'').toUpperCase(),kind=wanted.startsWith('PMC')?'pmcid':'pmid';
 return results.filter(record=>wanted.startsWith('PMC')?String(record?.pmcid||'').toUpperCase()===wanted:String(record?.pmid||'')===wanted).map(record=>{
  const title=cleanTitle(record?.title,1),doi=normalizeDoi(record?.doi);if(!title)return null;
  const pmid=String(record?.pmid||''),pmcid=String(record?.pmcid||'').toUpperCase();
  return {title,authors:String(record?.authorString||'').replace(/\.$/,'').slice(0,3000),journal:String(record?.journalTitle||record?.journalInfo?.journal?.title||'').slice(0,300),date:String(record?.firstPublicationDate||record?.pubYear||'').slice(0,10),type:String(record?.pubType||'journal-article').slice(0,100),doi,url:doi?'https://doi.org/'+doi:pmid?'https://pubmed.ncbi.nlm.nih.gov/'+pmid:'https://europepmc.org/article/'+encodeURIComponent(record?.source||'MED')+'/'+encodeURIComponent(record?.id||''),abstract:plainAbstract(record?.abstractText),source:'Europe PMC',match:{kind,score:1}};
 }).filter(Boolean).slice(0,MAX_CANDIDATES);
}
async function arxivLookup(id){
 const xml=await fetchText('https://export.arxiv.org/api/query?id_list='+encodeURIComponent(id),'application/atom+xml');
 return arxivCandidates(xml,id);
}
async function europePmcLookup(id){
 const query=String(id).toUpperCase().startsWith('PMC')?'PMCID:'+id:'EXT_ID:'+id+' AND SRC:MED';
 const url='https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+new URLSearchParams({query,format:'json',resultType:'core',pageSize:'5'});
 let payload;try{payload=JSON.parse(await fetchText(url,'application/json'))}catch{throw problem('Europe PMC 响应格式无效',502)}
 return europePmcCandidates(payload,id);
}
export async function lookupPdfMetadata(db,hints={}){
 const {doi='',arxiv='',pmid='',pmcid='',query=''}=hints;
 if(doi){
  const exact=(await crossrefCandidates(db,crossrefMetadataURL(query,MAX_CANDIDATES,doi))).filter(candidate=>candidate.doi===doi).map(candidate=>({...candidate,source:'Crossref',match:{kind:'doi',score:1}}));
  if(exact.length)return {candidates:exact,confidence:'doi',reason:''};
 }
 if(arxiv){const exact=await arxivLookup(arxiv);if(exact.length)return {candidates:exact,confidence:'arxiv',reason:''}}
 if(pmid||pmcid){const exact=await europePmcLookup(pmcid||pmid);if(exact.length)return {candidates:exact,confidence:pmcid?'pmcid':'pmid',reason:''}}
 if(doi||arxiv||pmid||pmcid)return {candidates:[],confidence:'none',reason:'已识别文献标识，但对应数据库未收录该记录；为避免误配，未输出标题猜测结果'};
 const candidates=rankCandidates(query,await crossrefCandidates(db,crossrefMetadataURL(query)));
 if(candidates.length)return {candidates,confidence:'title',reason:''};
 return {candidates:[],confidence:'none',reason:'未找到标题足够接近的文献，请补充 DOI、arXiv ID 或 PMID 后重试'};
}
export async function identifyPdf({db,bytes,extract=extractPDF,lookup=lookupPdfMetadata}){
 const {text,info}=await extract(bytes,{maxPages:MAX_PAGES,allowEmptyPages:true});
 const hints=pdfHints(text,info);
 if(!hints.query)throw problem('PDF 中没有可检索的标题、DOI、arXiv ID 或 PMID，请先补充标题后再检索',422);
 return {hints,...await lookup(db,hints)};
}
