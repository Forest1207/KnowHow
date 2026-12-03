import {readJsonBody} from './request-body.mjs';
import {validatedNativeAnswer} from './literature-agent.mjs';
import {validate} from './pkm.mjs';
import {researchVersionIdentity, matchesResearchPublication, sharedResearchIdentity} from './research-identity.mjs';
export const SESSION_TTL_MS=7*24*60*60*1000;
export const SESSION_BYTE_LIMIT=1024*1024;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const SOURCE_NAMES=new Set(['PubMed','EuropePMC','arXiv','Crossref','OpenAlex']);
function validateCandidateRecords(candidates){
 if(!Array.isArray(candidates)||candidates.length>300)fail('检索候选结构无效',502);
 for(const c of candidates){
  if(!c||typeof c!=='object'||Array.isArray(c)||typeof c.title!=='string'||!c.title.trim()||c.title.length>1000||!SOURCE_NAMES.has(c.source))fail('检索候选来源无效',502);
  for(const [field,max] of Object.entries({date:40,type:200,doi:500,pmid:100,url:2000,abstract:20000,journal:1000}))if(c[field]!=null&&(typeof c[field]!=='string'||c[field].length>max))fail('检索候选元数据超出限制',502);
  if(c.authors!=null&&!(typeof c.authors==='string'&&c.authors.length<=3000)&&!(Array.isArray(c.authors)&&c.authors.length<=100&&c.authors.every(a=>typeof a==='string'&&a.length<=300)&&c.authors.join('; ').length<=3000))fail('作者元数据超出限制',502);
  if(c.url){let u;try{u=new URL(c.url)}catch{fail('检索候选链接无效',502)}if(u.protocol!=='https:')fail('检索候选链接无效',502)}
  if(c.retrievedAt&&!Number.isFinite(Date.parse(c.retrievedAt)))fail('检索候选时间无效',502);
  const records=c.sourceRecords||[];if(!Array.isArray(records)||records.length>10||records.some(r=>!r||typeof r!=='object'||Array.isArray(r)))fail('检索来源记录无效',502);
 }
 return candidates;
}
const identifiers=c=>{
 const stored=c.provenance?.identifiers||{};
 const raw=Object.fromEntries(['doi','pmid','pmcid','arxiv','openalex'].map(key=>[key,c[key]||stored[key]]));
 const ids=researchVersionIdentity(raw);
 return {doi:ids.doi||'',pmid:ids.pmid||'',...(ids.pmcid?{pmcid:ids.pmcid}:{}),
  ...(ids.arxiv?{arxiv:ids.arxiv+(ids.arxivVersion?'v'+ids.arxivVersion:'')}:{}),
  ...(ids.openalex?{openalex:ids.openalex}:{}),...(c.dedupAmbiguous||stored.dedupAmbiguous?{dedupAmbiguous:true}:{})};
};
const titleYear=c=>{
 const date=String(c.year||c.date||''),match=/^((?:1[6-9]|20)\d{2}|2100)(?:-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?)?$/.exec(date);
 if(!match||!c.title||match[3]&&Number(match[3])>new Date(Date.UTC(Number(match[1]),Number(match[2]),0)).getUTCDate())return null;
 return String(c.title).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')+':'+match[1];
};
function identityIndex(items){
 const keys=new Map(),titles=new Map();
 const identityKeys=c=>Object.entries(researchVersionIdentity(c)).filter(([key,value])=>value&&key!=='arxivVersion').map(([key,value])=>key+':'+value);
 const remember=(index,key,c)=>{if(key){const values=index.get(key)||[];values.push(c);index.set(key,values)}};
 const add=c=>{const normalized={...c,...identifiers(c)};for(const key of identityKeys(normalized))remember(keys,key,normalized);remember(titles,titleYear(normalized),normalized)};
 const same=(a,b)=>{
  if(a.dedupAmbiguous||b.dedupAmbiguous)return sharedResearchIdentity(a,b)&&JSON.stringify(researchVersionIdentity(a))===JSON.stringify(researchVersionIdentity(b));
  return matchesResearchPublication(a,b);
 };
 for(const item of items)add(item);
 const has=c=>{
  const normalized={...c,...identifiers(c)},possible=new Set(identityKeys(normalized).flatMap(key=>keys.get(key)||[]));
  for(const prior of titles.get(titleYear(normalized))||[])possible.add(prior);
  const matches=[...possible].filter(prior=>same(prior,normalized));
  // Incomplete metadata must not choose between incompatible stored versions.
  return matches.length>0&&!matches.some((a,i)=>matches.slice(i+1).some(b=>!same(a,b)));
 };
 return {add,has};
}
export async function readResearchSession(db,owner,id,now=Date.now()){
 if(typeof id!=='string'||!id||id.length>200)fail('检索会话无效');
 const saved=await db.prepare('SELECT payload FROM research_snapshots WHERE id=? AND owner=?').bind(id,owner).first();if(saved)return JSON.parse(saved.payload);
 const row=await db.prepare('SELECT payload,expires_at FROM research_sessions WHERE id=? AND owner=?').bind(id,owner).first();
 if(!row)fail('检索会话不存在或无权访问',404);
 if(row.expires_at<=now)fail('临时检索结果已过期，请重新检索',410);
 if(!row.payload)fail('检索尚未完成，请稍后重试',409);
 const session=JSON.parse(row.payload);
 if(session?.kind==='conversation')fail('这不是文献检索会话',404);
 return session;
}
// Recovery prepares the same immutable payload without publishing an unlinked row.
export function prepareResearchSession(plan,result,now=Date.now(),id=crypto.randomUUID()){
 if(!result||!Array.isArray(result.candidates)||result.candidates.length>300||!Array.isArray(result.sources))fail('检索来源响应结构无效',502);
 const candidates=validateCandidateRecords(result.candidates).map(c=>({...c,id:crypto.randomUUID()}));
 const session={...result,plan,id,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+SESSION_TTL_MS).toISOString(),candidates,temporary:true};
 if(session.nativeAnswer?.valid&&!validatedNativeAnswer(session))session.nativeAnswer={status:session.nativeAnswer.status,valid:false,error:'native_session_mismatch'};
 if(new TextEncoder().encode(JSON.stringify(session)).byteLength>SESSION_BYTE_LIMIT)fail('本次结果超过临时会话容量，请缩小检索范围',413);
 return session;
}
export async function createResearchSession(db,owner,plan,run,now=Date.now()){
 await db.prepare('DELETE FROM research_sessions WHERE owner=? AND expires_at<=?').bind(owner,now).run();
 const id=crypto.randomUUID();
 const reserve=await db.prepare('INSERT INTO research_sessions(id,owner,payload,created_at,expires_at) VALUES (?,?,NULL,?,?)').bind(id,owner,now,now+SESSION_TTL_MS).run();
 if(reserve.meta.changes!==1)fail('临时检索会话创建失败，请重试',500);
 try{
  const session=prepareResearchSession(plan,await run(plan),now,id);
  const saved=await db.prepare('UPDATE research_sessions SET payload=? WHERE id=? AND owner=? AND payload IS ? AND expires_at>?')
   .bind(JSON.stringify(session),id,owner,null,Date.now()).run();
  if(saved.meta.changes!==1)fail('临时检索会话已被移除，未修改资料库',409);
  return session;
 }catch(error){
  // A failed acknowledgement does not prove the UPDATE failed. Never delete a
  // completed result when releasing this request's incomplete reservation.
  await db.prepare('DELETE FROM research_sessions WHERE id=? AND owner=? AND payload IS NULL').bind(id,owner).run();
  throw error;
 }
}
export function importResearchCandidates(state,session,input,now=new Date().toISOString()){
 const ids=input.candidateIds;
 if(input.confirmed!==true)fail('请明确确认所选文献入库');
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)fail('请选择 1–100 条候选文献');
 validateCandidateRecords(session.candidates);
 const selected=ids.map(id=>session.candidates.find(c=>c.id===id));if(selected.some(c=>!c))fail('候选文献不属于本次检索，请重新选择',409);
 const topicId=input.topicId||'',collectionId=input.collectionId||'',relation=input.relation||'补充';
 if(topicId&&!state.topics.some(t=>t.id===topicId))fail('知识节点不存在，请刷新后重试',409);
 if(collectionId&&!state.collections.some(c=>c.id===collectionId))fail('项目分类不存在，请刷新后重试',409);
 if(!['补充','挑战','迁移','前置'].includes(relation))fail('节点关联类型无效');
 const confirmations=input.typeConfirmations;
 if(!confirmations||typeof confirmations!=='object'||Array.isArray(confirmations)||ids.some(id=>!['article','review'].includes(confirmations[id])))fail('请逐篇确认所选文献属于 Article 或 Review',409);
 const next=structuredClone(state),existing=identityIndex(next.items),addedIds=[],skippedIds=[];
 // Retrying the same immutable session selection is not a new publication.
 const importedCandidates=new Set(next.items.filter(item=>typeof session.id==='string'&&item.provenance?.sessionId===session.id&&typeof item.provenance?.candidateId==='string').map(item=>item.provenance.candidateId));
 for(const c of selected){
  if(importedCandidates.has(c.id)||existing.has(c)){existing.add(c);skippedIds.push(c.id);continue;}
  if(typeof c.title!=='string'||!c.title.trim()||typeof c.source!=='string'||!c.source)fail('服务端候选来源记录无效',502);
  const metadata=Object.fromEntries(['title','authors','date','type','doi','url','abstract','journal'].map(k=>[k,c[k]||'']));metadata.authors=Array.isArray(c.authors)?c.authors.join('; '):(c.authors||'');metadata.issns=[...(c.issns||[])];
  const id=crypto.randomUUID();
  next.items.push({id,...metadata,...(typeof c.pdfUrl==='string'&&c.pdfUrl?{pdfUrl:c.pdfUrl}:{}),note:'',tags:[],collectionIds:collectionId?[collectionId]:[],links:topicId?[{topic:topicId,relation,note:''}]:[],version:'',versions:[],attachments:[],metadataOverrides:[],ai:{status:'not_connected'},aiHistory:[],provenance:{source:c.source,retrievedAt:c.retrievedAt||session.createdAt,metadata:structuredClone(metadata),sessionId:session.id,candidateId:c.id,query:session.plan,sourceRecords:structuredClone(c.sourceRecords||[]),identifiers:identifiers(c),typePolicy:'article_review',typeConfirmation:{source:'user',type:confirmations[c.id],confirmedAt:now},admittedAt:now}});
  existing.add(c);addedIds.push(id);
 }
 return {state:validate(next),result:{added:addedIds.length,skipped:skippedIds.length,addedIds,skippedIds}};
}
const requestBody=request=>readJsonBody(request,30000);

export async function handleResearchRequest({request,path,owner,db,read,write,planResearch,runResearchSearch}){
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(path==='/api/research/plan'&&request.method==='POST')return json({plan:planResearch(await requestBody(request))});
 if(path==='/api/research/search'&&request.method==='POST'){
  const input=await requestBody(request),plan=planResearch(input.plan||input);
  return json({session:await createResearchSession(db,owner,plan,runResearchSearch)});
 }
 if(path==='/api/research/import'&&request.method==='POST'){
  const input=await requestBody(request),current=await read(owner);
  if(!Number.isInteger(input.revision)||input.revision!==current.revision)fail('资料库已变化，请刷新后重新选择',409);
  const session=await readResearchSession(db,owner,input.sessionId),admission=importResearchCandidates(current.state,session,input);
  if(!admission.result.added)return json({...current,result:admission.result});
  return json({...await write(owner,admission.state,current.revision),result:admission.result});
 }
 if(path==='/api/research/sessions'&&request.method==='GET'){
  const rows=await db.prepare('SELECT id,payload,created_at,expires_at FROM research_sessions WHERE owner=? AND expires_at>? ORDER BY created_at DESC').bind(owner,Date.now()).all();
  return json({sessions:(rows.results||[]).filter(r=>{try{return JSON.parse(r.payload)?.kind!=='conversation'}catch{return true}}).map(r=>({id:r.id,createdAt:new Date(r.created_at).toISOString(),expiresAt:new Date(r.expires_at).toISOString()}))});
 }
 const match=/^\/api\/research\/sessions\/([^/]+)$/.exec(path);
 if(match&&request.method==='GET')return json({session:await readResearchSession(db,owner,match[1])});
 if(match&&request.method==='DELETE'){
  const row=await db.prepare('SELECT payload FROM research_sessions WHERE id=? AND owner=?').bind(match[1],owner).first();
  if(row?.payload&&JSON.parse(row.payload)?.kind==='conversation')fail('这不是文献检索会话',404);
  const result=await db.prepare('DELETE FROM research_sessions WHERE id=? AND owner=?').bind(match[1],owner).run();
  if(!result.meta.changes)fail('检索会话不存在或无权访问',404);return json({deleted:true});
 }
 return json({error:'未找到接口'},404);
}
