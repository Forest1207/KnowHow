import {persistentRead} from './research-store.mjs';
import {assertLegacyBoardWrite} from './whiteboard/api.mjs';
import {applyProjectOperation,snapshotSource,validateProject} from './research-projects.mjs';
import {validate} from './pkm.mjs';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(v=>v.toString(16).padStart(2,'0')).join('');
export async function citationSnapshot(db,owner,selection,now=Date.now()){
 if(!selection||typeof selection.conversationId!=='string'||typeof selection.turnId!=='string'||!Number.isInteger(selection.number))fail('引用选择无效');
 const saved=await persistentRead(db,owner,selection.conversationId);const row=saved.rows.find(r=>r.id===selection.turnId),turn=row&&JSON.parse(row.payload);if(turn?.status!=='complete')fail('回答尚未完成',409);
 const c=turn?.answer?.citations?.find(c=>c.number===selection.number);if(!c)fail('该回答没有这个来源',409);
 const quote=selection.quote||'';if(typeof quote!=='string'||quote.length>2000)fail('摘录最多 2000 字');
 const passage=c.passages?.find(p=>p.excerpt&&quote&&p.excerpt.includes(quote));
 if(quote&&![c.abstract,c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].some(s=>typeof s==='string'&&s.includes(quote)))fail('摘录不在该引用的实际内容中',409);
 if(c.attachmentId)await db.prepare('UPDATE research_chat_files SET retained=1 WHERE id=? AND owner=?').bind(c.attachmentId,owner).run();
 const url=c.url||c.landingUrl||(c.doi?'https://doi.org/'+encodeURIComponent(c.doi):'');
 return {kind:'citation',...(c.attachmentId?{attachmentId:c.attachmentId,...(passage?.page?{page:passage.page}:{})}:{}),title:String(c.title||'来源').slice(0,500),url,quote,level:!quote?'metadata':passage?(passage.evidenceLevel==='abstract'?'abstract':'fulltext_passages'):c.webExcerpt?.includes(quote)?'webpage':c.abstract?.includes(quote)?'abstract':'legacy',locator:passage?.section?.slice(0,300)||'',conversationId:selection.conversationId,turnId:turn.id,capturedAt:new Date(now).toISOString()};
}
export async function handleProjectRequest({projectId,input,owner,db,read,write,guard=async()=>{}}){
 if(!input||!Number.isSafeInteger(input.revision)||input.revision<0||typeof input.requestId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(input.requestId)||!input.operation)fail('项目请求格式无效');
 const hash=await digest(input.operation),current=await read(owner),topic=current.state.topics.find(t=>t.id===projectId);
 const receipt=topic?.project?.receipts?.find(r=>r.id===input.requestId);
 if(receipt){if(receipt.digest!==hash)fail('同一请求标识不能用于不同操作',409);await guard();return {...current,replayed:true}}
 if(input.revision!==current.revision)fail('资料已在其他页面更新，请载入最新项目后核对草稿；未覆盖任何云端内容',409);
 const op=structuredClone(input.operation);delete op.resolvedSources;delete op.turnId;
 if(op.type==='record.save'){
  const selected=op.source;
  if(selected){op.resolvedSources=[selected.kind==='citation'?await citationSnapshot(db,owner,selected):snapshotSource(current.state,selected)];if(selected.kind==='citation')op.turnId=selected.turnId}
 }
 const next=applyProjectOperation(current.state,projectId,op);
 const data=next.topics.find(t=>t.id===projectId).project;
 data.receipts=[...(data.receipts||[]),{id:input.requestId,digest:hash}].slice(-50);
 validateProject(data);validate(next);await assertLegacyBoardWrite(db,owner,current.state,next);await guard();return write(owner,next,current.revision);
}
