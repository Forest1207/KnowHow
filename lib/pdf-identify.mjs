import {extractPDF} from './ai-attachments.mjs';
import {sharedCrossrefFetch} from './crossref-gate.mjs';
const DOI_PATTERN=/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/i,TITLE_LIMIT=300,MAX_CANDIDATES=5,MAX_PAGES=3,TITLE_MATCH_MIN=.95;
const problem=(message,status=400)=>Object.assign(new Error(message),{status});
const STOPWORDS=new Set(['a','an','the','of','in','on','for','with','and','or','to','by','from','at','as','is','are','was','were','this','that','these','those']);
export function normalizeDoi(value){
 const raw=String(value||'').trim().replace(/^doi:\s*/i,'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/[.,;]+$/,'');
 const match=raw.match(/^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i);
 return match?match[0].toLowerCase():'';
}
function cleanTitle(value,minLength=8){
 const title=String(value||'').replace(/\s+/g,' ').trim();
 if(title.length<minLength||title.length>TITLE_LIMIT)return '';
 if(/^(untitled|microsoft word\b|document\d*$|pdf$|scan$|article$|manuscript$)/i.test(title))return '';
 return title;
}
const normalizeTitle=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/<[^>]*>/g,' ').replace(/&[a-z]+;/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim();
const titleTokens=value=>new Set(normalizeTitle(value).split(' ').filter(token=>token.length>1&&!STOPWORDS.has(token)));
export function titleSimilarity(query,title){
 const a=titleTokens(query),b=titleTokens(title);
 if(!a.size||!b.size)return 0;
 const left=normalizeTitle(query),right=normalizeTitle(title);
 if(left===right)return 1;
 if(left.length>=30&&(right.includes(left)||left.includes(right)))return .98;
 let shared=0;for(const token of a)if(b.has(token))shared++;
 return 2*shared/(a.size+b.size);
}
export function rankCandidates(query,candidates){
 return candidates.map(candidate=>{const score=titleSimilarity(query,candidate.title);return {...candidate,match:{kind:'title',score:Math.round(score*100)/100}}}).filter(candidate=>candidate.match.score>=TITLE_MATCH_MIN).sort((a,b)=>b.match.score-a.match.score||String(a.doi||'').localeCompare(String(b.doi||''))).slice(0,MAX_CANDIDATES);
}
function guessTitle(text){
 const lines=String(text||'').split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean);
 const skip=/^(abstract|introduction|keywords?|received|accepted|published|doi\b|https?:|www\.|©|copyright|journal|volume|issue|contents|article|research article|open access|figure|table)\b/i;
 const stop=lines.findIndex(line=>/^(abstract|introduction|keywords?)\b/i.test(line));
 const head=stop>0?lines.slice(0,stop):lines;
 return head.slice(0,24).filter(line=>line.length>=18&&line.length<=TITLE_LIMIT&&!skip.test(line)&&!/^[\d\s.,:;()\-–—]+$/.test(line)).sort((a,b)=>b.length-a.length)[0]||'';
}
export function pdfHints(text,info={}){
 const plain=String(text||'').replace(/^\[第 \d+ 页\]\s*/gm,'').replace(/\r/g,'');
 const doi=normalizeDoi(plain.match(DOI_PATTERN)?.[0]);
 const title=cleanTitle(info.title)||guessTitle(plain);
 const query=(doi||title||plain.replace(/\s+/g,' ').trim().slice(0,400)).slice(0,500);
 return {doi,title,query};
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
export async function lookupPdfMetadata(db,query,doi=''){
 if(doi){
  const exact=(await crossrefCandidates(db,crossrefMetadataURL(query,MAX_CANDIDATES,doi))).filter(candidate=>candidate.doi===doi).map(candidate=>({...candidate,match:{kind:'doi',score:1}}));
  if(exact.length)return {candidates:exact,confidence:'doi',reason:''};
  return {candidates:[],confidence:'none',reason:'Crossref 未收录该 DOI；为避免误配，未输出标题猜测结果'};
 }
 const candidates=rankCandidates(query,await crossrefCandidates(db,crossrefMetadataURL(query)));
 if(candidates.length)return {candidates,confidence:'title',reason:''};
 return {candidates:[],confidence:'none',reason:'未找到标题足够接近的文献，请补充 DOI 或核对标题'};
}
export async function identifyPdf({db,bytes,extract=extractPDF,lookup=lookupPdfMetadata}){
 const {text,info}=await extract(bytes,{maxPages:MAX_PAGES,allowEmptyPages:true});
 const hints=pdfHints(text,info);
 if(!hints.query)throw problem('PDF 中没有可检索的标题或 DOI，请先补充标题后再检索',422);
 return {hints,...await lookup(db,hints.query,hints.doi)};
}
