import {validatedNativeAnswer} from './literature-agent.mjs';
import {doi,validate} from './pkm.mjs';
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
const identifiers=c=>({doi:doi(c.doi||c.provenance?.identifiers?.doi),pmid:String(c.pmid||c.provenance?.identifiers?.pmid||'')});
const titleYear=c=>{const year=String(c.year||c.date||'').match(/^(?:1[6-9]|20|21)\d{2}/)?.[0];return year&&c.title?String(c.title).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')+':'+year:null};
function identityIndex(items){
 const dois=new Map(),pmids=new Map(),titles=new Map();
 const add=c=>{const ids=identifiers(c);if(ids.doi)dois.set(ids.doi,c);if(ids.pmid)pmids.set(ids.pmid,c);const title=titleYear(c);if(title)titles.set(title,[...(titles.get(title)||[]),c])};
 for(const item of items)add(item);
 const has=c=>{const ids=identifiers(c);if(ids.doi&&dois.has(ids.doi)||ids.pmid&&pmids.has(ids.pmid))return true;
  return (titles.get(titleYear(c))||[]).some(other=>{const prior=identifiers(other);return !(ids.doi&&prior.doi&&ids.doi!==prior.doi||ids.pmid&&prior.pmid&&ids.pmid!==prior.pmid)});
 };
 return {add,has};
}
export async function readResearchSession(db,owner,id,now=Date.now()){
 if(typeof id!=='string'||!id||id.length>200)fail('检索会话无效');
 const row=await db.prepare('SELECT payload,expires_at FROM research_sessions WHERE id=? AND owner=?').bind(id,owner).first();
 if(!row)fail('检索会话不存在或无权访问',404);
 if(row.expires_at<=now)fail('临时检索结果已过期，请重新检索',410);
 if(!row.payload)fail('检索尚未完成，请稍后重试',409);
 const session=JSON.parse(row.payload);
 if(session?.kind==='conversation')fail('这不是文献检索会话',404);
 return session;
}
export async function createResearchSession(db,owner,plan,run,now=Date.now()){
 await db.prepare('DELETE FROM research_sessions WHERE owner=? AND expires_at<=?').bind(owner,now).run();
 const id=crypto.randomUUID(),expiresAt=new Date(now+SESSION_TTL_MS).toISOString(),createdAt=new Date(now).toISOString();
 const reserve=await db.prepare('INSERT INTO research_sessions(id,owner,payload,created_at,expires_at) VALUES (?,?,NULL,?,?)').bind(id,owner,now,now+SESSION_TTL_MS).run();
 if(reserve.meta.changes!==1)fail('临时检索会话创建失败，请重试',500);
 try{
  const result=await run(plan);
  if(!result||!Array.isArray(result.candidates)||result.candidates.length>300||!Array.isArray(result.sources))fail('检索来源响应结构无效',502);
  const candidates=validateCandidateRecords(result.candidates).map(c=>({...c,id:crypto.randomUUID()}));
  const session={...result,plan,id,createdAt,expiresAt,candidates,temporary:true};
  if(session.nativeAnswer?.valid&&!validatedNativeAnswer(session))session.nativeAnswer={status:session.nativeAnswer.status,valid:false,error:'native_session_mismatch'};
  const payload=JSON.stringify(session);
  if(new TextEncoder().encode(payload).byteLength>SESSION_BYTE_LIMIT)fail('本次结果超过临时会话容量，请缩小检索范围',413);
  const saved=await db.prepare('UPDATE research_sessions SET payload=? WHERE id=? AND owner=?').bind(payload,id,owner).run();
  if(saved.meta.changes!==1)fail('临时检索会话已被移除，未修改资料库',409);
  return session;
 }catch(error){await db.prepare('DELETE FROM research_sessions WHERE id=? AND owner=?').bind(id,owner).run();throw error}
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
 for(const c of selected){
  if(existing.has(c)){existing.add(c);skippedIds.push(c.id);continue;}
  if(typeof c.title!=='string'||!c.title.trim()||typeof c.source!=='string'||!c.source)fail('服务端候选来源记录无效',502);
  const metadata=Object.fromEntries(['title','authors','date','type','doi','url','abstract','journal'].map(k=>[k,c[k]||'']));metadata.authors=Array.isArray(c.authors)?c.authors.join('; '):(c.authors||'');metadata.issns=[...(c.issns||[])];
  const id=crypto.randomUUID();
  next.items.push({id,...metadata,note:'',tags:[],collectionIds:collectionId?[collectionId]:[],links:topicId?[{topic:topicId,relation,note:''}]:[],version:'',versions:[],attachments:[],metadataOverrides:[],ai:{status:'not_connected'},aiHistory:[],provenance:{source:c.source,retrievedAt:c.retrievedAt||session.createdAt,metadata:structuredClone(metadata),sessionId:session.id,query:session.plan,sourceRecords:structuredClone(c.sourceRecords||[]),identifiers:{doi:c.doi||'',pmid:c.pmid||''},typePolicy:'article_review',typeConfirmation:{source:'user',type:confirmations[c.id],confirmedAt:now},admittedAt:now}});
  existing.add(c);addedIds.push(id);
 }
 return {state:validate(next),result:{added:addedIds.length,skipped:skippedIds.length,addedIds,skippedIds}};
}
async function requestBody(request){
 const limit=30000;
 if(Number(request.headers.get('content-length'))>limit){await request.body?.cancel().catch(()=>{});fail('请求过大',413)}
 const reader=request.body?.getReader(),decoder=new TextDecoder();let size=0,text='';
 if(reader){try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});fail('请求过大',413)}text+=decoder.decode(value,{stream:true})}text+=decoder.decode()}finally{reader.releaseLock()}}
 let parsed;try{parsed=JSON.parse(text)}catch{fail('JSON 格式无效')}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail('请求需要 JSON 对象');
 return parsed;
}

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
