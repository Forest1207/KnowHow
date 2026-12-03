import {conversationResponse} from './research-dialogue.mjs';
import {cleanupResearchFiles} from './research-file-cleanup.mjs';
import {readRequestBytes} from './request-body.mjs';
import {persistentRead,persistentSave} from './research-store.mjs';
import {cancelJob} from './research-jobs.mjs';
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
export async function uploadChatFile(request,E,owner,extractPDF,guard){
 let name='';try{name=decodeURIComponent(request.headers.get('x-filename')||'')}catch{};name=name.slice(0,200);if(!/\.(pdf|txt|md|tex|bib)$/i.test(name))fail('支持 PDF 或文字附件');
 const bytes=await readRequestBytes(request,20*1024*1024,'文件超过 20 MB'),id='chatfile-'+crypto.randomUUID(),pdf=/\.pdf$/i.test(name);const parsed=pdf?await extractPDF(bytes,{maxPages:12,allowEmptyPages:true}):{pageTexts:[{page:null,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}]};
 let left=12000;const pages=[];for(const p of parsed.pageTexts){if(left<=0)break;const excerpt=p.text.slice(0,Math.min(left,4000)).trim();if(!excerpt)continue;pages.push({page:p.page,excerpt,contextId:'pqac-'+id+'-p'+(p.page||1)});left-=excerpt.length}
 if(!pages.length)fail('文件中没有可提取文字');const text=pages.map(p=>(p.page?'[第 '+p.page+' 页]\n':'')+p.excerpt).join('\n'),key=owner+'/research/'+id;
 await guard();await E.BUCKET.put(key,bytes,{httpMetadata:{contentType:pdf?'application/pdf':'text/plain'}});try{await guard();await E.DB.prepare('INSERT INTO research_chat_files(id,owner,name,mime,object_key,text,pages,created_at,size) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,owner,name,pdf?'application/pdf':'text/plain',key,text,JSON.stringify(pages),Date.now(),bytes.length).run()}catch(e){await E.BUCKET.delete(key);throw e}
 return {id,name,text,pages,mime:pdf?'application/pdf':'text/plain',size:bytes.length};
}
export async function manageConversation({request,path,E,owner,guard}){
 const m=/^\/api\/research\/conversations\/([^/]+)$/.exec(path);if(!m||!['PATCH','DELETE'].includes(request.method))return null;
 const r=await persistentRead(E.DB,owner,m[1]),c=r.conversation;
 if(request.method==='PATCH'){const b=await request.json();if(typeof b.title!=='string'||!b.title.trim()||b.title.length>100||b.revision!==c.revision)fail('标题或会话版本无效',409);if(c.pending||await E.DB.prepare("SELECT id FROM research_jobs WHERE conversation_id=? AND owner=? AND status IN ('queued','running','stopping')").bind(c.id,owner).first())fail('生成完成后可修改标题',409);c.title=b.title.trim();c.revision++;await persistentSave(E.DB,owner,c,r.payload,guard);return Response.json(await conversationResponse(E.DB,owner,c))}
 await guard();const jobs=(await E.DB.prepare("SELECT id FROM research_jobs WHERE owner=? AND conversation_id=? AND status IN ('queued','running','stopping')").bind(owner,c.id).all()).results;for(const j of jobs)await cancelJob(E.DB,owner,j.id);
 await E.DB.batch([
 E.DB.prepare('INSERT OR IGNORE INTO research_file_cleanup(object_key,owner) SELECT object_key,owner FROM research_chat_files WHERE owner=? AND conversation_id=? AND retained=0').bind(owner,c.id),
 E.DB.prepare("DELETE FROM workspace_operations WHERE owner=? AND id IN (SELECT 'research:'||id FROM research_jobs WHERE owner=? AND conversation_id=?)").bind(owner,owner,c.id),
 E.DB.prepare("UPDATE research_jobs SET status='cancelled',input='{}',partial='',error='会话已删除' WHERE owner=? AND conversation_id=?").bind(owner,c.id),
 E.DB.prepare('DELETE FROM research_job_events WHERE job_id IN (SELECT id FROM research_jobs WHERE owner=? AND conversation_id=?)').bind(owner,c.id),
 E.DB.prepare("DELETE FROM research_snapshots WHERE owner=? AND id IN (SELECT json_extract(payload,'$.sessionId') FROM research_messages WHERE owner=? AND conversation_id=? UNION SELECT json_extract(metadata,'$.latestSessionId') FROM research_conversations WHERE owner=? AND id=?) AND NOT EXISTS (SELECT 1 FROM research_messages m WHERE m.owner=? AND m.conversation_id<>? AND json_extract(m.payload,'$.sessionId')=research_snapshots.id) AND NOT EXISTS (SELECT 1 FROM research_conversations c WHERE c.owner=? AND c.id<>? AND json_extract(c.metadata,'$.latestSessionId')=research_snapshots.id)").bind(owner,owner,c.id,owner,c.id,owner,c.id,owner,c.id),
 E.DB.prepare('DELETE FROM research_messages WHERE owner=? AND conversation_id=?').bind(owner,c.id),
 E.DB.prepare('DELETE FROM research_conversations WHERE owner=? AND id=?').bind(owner,c.id),
 E.DB.prepare('DELETE FROM research_chat_files WHERE owner=? AND conversation_id=? AND retained=0').bind(owner,c.id),
 E.DB.prepare('UPDATE research_chat_files SET conversation_id=NULL WHERE owner=? AND conversation_id=? AND retained=1').bind(owner,c.id),
 E.DB.prepare('DELETE FROM research_sessions WHERE owner=? AND id=?').bind(owner,c.id)]);
 await cleanupResearchFiles(E,owner);return Response.json({deleted:true});
}
