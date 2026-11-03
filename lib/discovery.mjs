// Discovery owns review candidates, never library records. Persisted with the workspace CAS.
import {doi} from './pkm.mjs';
import {normalizeJournalIssn} from './crossref.mjs';
export const CANDIDATE_LIMIT=500;
export const CANDIDATE_BYTE_LIMIT=2*1024*1024;
const allowedTypes=new Set(['journal-article','proceedings-article','posted-content','report','dissertation','book-chapter','review']);
const stopwords=new Set(['a','an','the','of','in','on','and','or','for','to','with','by']);
const clean=(value,max)=>String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
export function queryTerms(query){return [...new Set((String(query).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>!stopwords.has(t)))];}
export const candidateKey=c=>doi(c.doi)||'title:'+String(c.title||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
export function discoveryState(state){return state.discovery||{candidates:[]};}
export function stageCandidates(state,works,subscription,now){
 const candidates=[...discoveryState(state).candidates],map=new Map(candidates.map(c=>[candidateKey(c),c]));
 const library=new Set(state.items.map(candidateKey));
 const terms=queryTerms(subscription.query);
 const counts={added:0,updated:0,total:works.length,needsReview:0,duplicates:0,capacityDropped:0};
 for(const work of works){
  const d=doi(work.DOI),title=clean(work.title?.[0],1000),abstract=clean(work.abstract,6000);
  const journal=clean(work['container-title']?.[0],1000);
  const issns=[...new Set((Array.isArray(work.ISSN)?work.ISSN:[]).flatMap(value=>{try{const v=normalizeJournalIssn(value);return v?[v]:[]}catch{return []}}))].slice(0,10);
  const parts=work.published?.['date-parts']?.[0]||[];
  const date=parts.map((n,i)=>i?String(n).padStart(2,'0'):String(n)).join('-');
  const searchable=[title,abstract,...(Array.isArray(work.subject)?work.subject:[])].join(' ').normalize('NFKC').toLowerCase();
  const words=new Set(searchable.match(/[\p{L}\p{N}]+/gu)||[]);
  const matchedTerms=terms.filter(t=>/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)?searchable.includes(t):words.has(t));
  if(!title){counts.needsReview++;continue;}
  const key=candidateKey({doi:d,title});
  if(library.has(key)||map.has(key)){counts.duplicates++;continue;}
  if(candidates.length>=CANDIDATE_LIMIT)throw Object.assign(new Error('候选区已达 500 条上限；请先导入或移除候选文献，再继续检索。本页进度未推进'),{status:409});
  const reasons=[];
  if(!/^10\.\d{4,9}\/\S+$/.test(d))reasons.push('DOI 缺失或格式待核实');
  if(!allowedTypes.has(work.type))reasons.push('文献类型需核实');
  const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
  if(!validDate)reasons.push('发表日期不完整');
  else if(date<subscription.fromDate||date>(subscription.untilDate||now.slice(0,10)))reasons.push('发表日期超出检索范围');
  if(subscription.journalIssn&&!issns.includes(normalizeJournalIssn(subscription.journalIssn)))reasons.push('期刊 ISSN 待核实');
  if(terms.length&&!matchedTerms.length)reasons.push('标题、摘要、学科中未找到检索词');
  else if(matchedTerms.length<terms.length)reasons.push('仅部分检索词匹配');
  if(!abstract)reasons.push('来源未提供摘要');
  if(reasons.length)counts.needsReview++;
  const candidate={id:crypto.randomUUID(),...(subscription.typePolicy?{typePolicy:subscription.typePolicy}:{}),journal,issns,title,abstract,doi:d,url:d?'https://doi.org/'+d:'',authors:clean((work.author||[]).map(a=>[a.given,a.family].filter(Boolean).join(' ')).join('; '),3000),date,type:clean(work.type,200),source:'Crossref',retrievedAt:now,subscriptionId:subscription.id,query:subscription.query,relevance:{terms,matchedTerms,policy:'query_term_evidence_v1'},screening:{status:reasons.length?'review':'match',reasons}};
  candidates.push(candidate);map.set(key,candidate);counts.added++;
 }
 if(new TextEncoder().encode(JSON.stringify({candidates})).byteLength>CANDIDATE_BYTE_LIMIT)throw Object.assign(new Error('候选区容量已满；请先导入或移除候选文献。本页进度未推进'),{status:409});
 if(new TextEncoder().encode(JSON.stringify({...state,discovery:{candidates}})).byteLength>6*1024*1024-65536)throw Object.assign(new Error('资料库与候选区总容量不足；请先移除候选或整理资料库，再继续检索。本页进度未推进'),{status:409});
 state.discovery={candidates};return counts;
}
