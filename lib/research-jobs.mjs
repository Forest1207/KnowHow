import {researchBridgeToken} from './research-protocol.mjs';
export {researchBridgeToken};
import {cleanupResearchFiles} from './research-file-cleanup.mjs';
import {validateDialogueRequest,runDialogue,createConversation,conversationResponse,conversationRow} from './research-dialogue.mjs';
import {persistentRead,persistentSave} from './research-store.mjs';
import {createResearchRuntime} from './research-runtime.mjs';
import {beginWorkspaceOperation,assertWorkspaceOperation,endWorkspaceOperation} from './workspace-operations.mjs';
import {verifyTicket} from './whiteboard/store.mjs';
import {digest} from './whiteboard/model.mjs';
import {readJsonBody} from './request-body.mjs';
import {readWorkspace} from './workspace-store.mjs';
import {buildProjectContext} from './research-projects.mjs';
const terminal=new Set(['completed','failed','cancelled','interrupted']);
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const publicJob=j=>({question:JSON.parse(j.input).question||'',fileName:JSON.parse(j.input).fileName||'',id:j.id,conversationId:j.conversation_id,requestId:j.request_id,status:j.status,sequence:j.sequence,text:j.partial,phase:j.phase,error:j.error,updatedAt:j.updated_at});
export async function getJob(db,owner,id){const j=await db.prepare('SELECT * FROM research_jobs WHERE id=? AND owner=?').bind(id,owner).first();if(!j)fail('生成任务不存在',404);return j}
export async function enqueueJob(E,owner,raw,guard){
 if(E.RESEARCH_JOBS_ENABLED!=='true')fail('后台研究服务尚未启用',503);
 const input=validateDialogueRequest(raw);input.requestFingerprint=await digest(Object.fromEntries(['question','mode','answerStyle','context','fileName','attachmentId','expectedProviderId','expectedBaseUrl','expectedModel','candidateIds','projectBinding'].map(k=>[k,input[k]??null])));const prior=await E.DB.prepare('SELECT * FROM research_jobs WHERE owner=? AND request_id=?').bind(owner,input.requestId).first();
 if(prior){const priorInput=JSON.parse(prior.input);if(priorInput.requestFingerprint!==input.requestFingerprint||(input.conversationId&&prior.conversation_id!==input.conversationId))fail('请求标识已用于另一条消息');return {job:publicJob(prior),conversation:(await conversationRow(E.DB,owner,prior.conversation_id)).conversation}}
 const {conversation:c}=input.conversationId?await conversationRow(E.DB,owner,input.conversationId):await createConversation(E.DB,owner,input,guard);
 if(c.turns.some(t=>t.requestId===input.requestId))fail('此请求已有保存结果，请读取会话');
 if(input.conversationId&&input.revision!==c.revision)fail('会话已更新');if(c.pending)fail('上一条消息仍在处理');
 if(JSON.stringify(c.projectBinding||null)!==JSON.stringify(input.projectBinding||null))fail('研究项目绑定已变化');
 input.conversationId=c.id;input.revision=c.revision;
 input.projectContext=input.projectBinding?buildProjectContext((await readWorkspace(E.DB,owner)).state,input.projectBinding).text:'';
 const provider=await E.DB.prepare('SELECT id,base_url,model FROM ai_providers WHERE id=? AND owner=?').bind(input.expectedProviderId,owner).first();if(!provider||provider.base_url!==input.expectedBaseUrl||provider.model!==input.expectedModel)fail('AI 服务配置已变化');
 if(input.attachmentId){const file=await E.DB.prepare('SELECT * FROM research_chat_files WHERE id=? AND owner=? AND (conversation_id IS NULL OR conversation_id=?)').bind(input.attachmentId,owner,c.id).first();if(!file)fail('对话附件不可用',404);input.context=file.text;input.fileName=file.name;input.attachmentPages=JSON.parse(file.pages);await E.DB.prepare('UPDATE research_chat_files SET conversation_id=? WHERE id=? AND owner=?').bind(c.id,input.attachmentId,owner).run()}
 await guard();const id=crypto.randomUUID(),now=Date.now();
 try{const inserted=await E.DB.prepare("INSERT INTO research_jobs(id,owner,conversation_id,request_id,input,status,created_at,updated_at) SELECT ?,?,?,?,?,'queued',?,? WHERE EXISTS(SELECT 1 FROM research_conversations WHERE id=? AND owner=? AND json_extract(metadata,'$.revision')=? AND json_extract(metadata,'$.pending') IS NULL)").bind(id,owner,c.id,input.requestId,JSON.stringify(input),now,now,c.id,owner,c.revision).run();if(!inserted.meta.changes)fail('会话已更新')}catch(error){const found=await E.DB.prepare('SELECT * FROM research_jobs WHERE owner=? AND request_id=?').bind(owner,input.requestId).first();if(found)return enqueueJob(E,owner,raw,guard);if(await E.DB.prepare("SELECT id FROM research_jobs WHERE conversation_id=? AND status IN ('queued','running','stopping')").bind(c.id).first())fail('本会话已有生成任务');throw error}
 return {job:publicJob(await getJob(E.DB,owner,id)),conversation:c};
}
async function appendEvent(db,j,type,payload,{text,phase,status,error}={}){
 const row=await getJob(db,j.owner,j.id);if(row.lease_token!==j.lease_token||terminal.has(row.status))fail('生成任务已结束');const seq=row.sequence+1,now=Date.now();
 const result=await db.batch([
 db.prepare('UPDATE research_jobs SET sequence=?,partial=?,phase=?,status=?,error=?,updated_at=? WHERE id=? AND owner=? AND sequence=? AND lease_token=? AND status=?').bind(seq,text??row.partial,phase??row.phase,status??row.status,error??row.error,now,j.id,j.owner,row.sequence,j.lease_token,status==='completed'||status==='failed'?'running':row.status),
 db.prepare('INSERT OR IGNORE INTO research_job_events(job_id,sequence,type,payload,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM research_jobs WHERE id=? AND owner=? AND sequence=? AND lease_token=?)').bind(j.id,seq,type,JSON.stringify(payload),now,j.id,j.owner,seq,j.lease_token)]);
 if(result[0].meta.changes!==1)fail('生成事件已变化');
 // Bounded replay: the current text snapshot remains authoritative.
 if(seq>200)await db.prepare('DELETE FROM research_job_events WHERE job_id=? AND sequence<?').bind(j.id,seq-200).run();
}
export async function cancelJob(db,owner,id){
 await getJob(db,owner,id);
 // Keep the active slot until the cancelled message is persisted.
 await db.prepare("UPDATE research_jobs SET status='stopping',phase='正在停止',updated_at=? WHERE id=? AND owner=? AND status IN ('queued','running')").bind(Date.now(),id,owner).run();
 const j=await getJob(db,owner,id);
 if(j.status==='stopping'&&!j.dispatched_at){await finishInterrupted(db,j,'cancelled','已停止');await db.prepare("UPDATE research_jobs SET status='cancelled',phase='已停止' WHERE id=? AND status='stopping' AND dispatched_at IS NULL").bind(id).run()}
 return publicJob(await getJob(db,owner,id));
}
async function finishInterrupted(db,j,status,error){
 try{
 const r=await persistentRead(db,j.owner,j.conversation_id),c=r.conversation,input=JSON.parse(j.input);
 let turn=c.turns.find(t=>t.requestId===j.request_id);
 if(!turn&&c.pending?.requestId!==j.request_id&&(c.pending||c.revision!==input.revision))return;
 if(!turn){turn={id:crypto.randomUUID(),requestId:j.request_id,question:c.pending?.question||input.question,fileName:c.pending?.fileName||input.fileName||'',action:'chat',createdAt:new Date(j.created_at).toISOString()};c.turns.push(turn)}
 Object.assign(turn,{status:'error',completionStatus:status,answer:{text:j.partial||error,citations:[],limitations:[],followUps:[]},process:{...turn.process,...c.pending?.process,status:'error',error}});
 if(c.pending?.requestId===j.request_id)delete c.pending;
 c.revision++;c.updatedAt=new Date().toISOString();await persistentSave(db,j.owner,c,r.payload,async()=>{});
 }catch(e){if(e.status!==404)throw e}
}
export async function claimJob(db){
 const now=Date.now();
 const stale=(await db.prepare("SELECT * FROM research_jobs WHERE status IN ('running','stopping') AND lease_until<? LIMIT 20").bind(now).all()).results;
 for(const j of stale){if(j.status==='running'&&!j.dispatched_at){await db.prepare("UPDATE research_jobs SET status='queued',lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running' AND dispatched_at IS NULL AND lease_until<?").bind(j.id,j.lease_token,now).run();continue}const status=j.status==='stopping'?'cancelled':'interrupted',error=status==='cancelled'?'已停止，保留部分回答':'执行连接已中断，保留部分回答。可手动重试。';const changed=await db.prepare("UPDATE research_jobs SET status=?,error=?,updated_at=? WHERE id=? AND lease_token=? AND status IN ('running','stopping') AND lease_until<?").bind(status,error,now,j.id,j.lease_token,now).run();if(changed.meta.changes){await finishInterrupted(db,j,status,error);await endWorkspaceOperation(db,{id:'research:'+j.id,owner:j.owner})}}
 const token=crypto.randomUUID();return await db.prepare("UPDATE research_jobs SET status='running',lease_token=?,lease_until=?,updated_at=? WHERE id=(SELECT id FROM research_jobs WHERE status='queued' ORDER BY created_at LIMIT 1) AND status='queued' RETURNING id,owner,lease_token").bind(token,now+45000,now).first();
}
export async function executeJob(E,id,owner,leaseToken,{runtimeFactory=createResearchRuntime,dialogue=runDialogue}={}){
 let j=await getJob(E.DB,owner,id);if(j.status!=='running'||j.lease_token!==leaseToken||j.dispatched_at)fail('任务已领取或结束');
 const claim=await E.DB.prepare("UPDATE research_jobs SET dispatched_at=? WHERE id=? AND owner=? AND lease_token=? AND status='running' AND dispatched_at IS NULL").bind(Date.now(),id,owner,leaseToken).run();if(!claim.meta.changes)fail('任务已执行');
 const operation=await beginWorkspaceOperation(E.DB,owner,'research:'+id),controller=new AbortController();let checking=false;
 const baseGuard=async()=>{await assertWorkspaceOperation(E.DB,operation);if(!await E.DB.prepare('SELECT id FROM members WHERE id=? AND active=1').bind(owner).first())fail('账户访问已失效',403)};
 const guard=async()=>{await baseGuard();const current=await getJob(E.DB,owner,id);if(current.status!=='running'||current.lease_token!==leaseToken||current.lease_until<Date.now()){controller.abort(new DOMException('Stopped','AbortError'));throw controller.signal.reason}};
 const timer=setInterval(async()=>{if(checking)return;checking=true;try{await guard()}catch(e){controller.abort(e)}finally{checking=false}},1000);
 let lastText='',written='',lastWrite=0;
 const onText=async text=>{lastText=text;if(text===written||Date.now()-lastWrite<400&&Math.abs(text.length-written.length)<512)return;await guard();await appendEvent(E.DB,j,'snapshot',{text},{text});written=text;lastWrite=Date.now()};
 try{
 const input=JSON.parse(j.input),runtime=runtimeFactory(E,owner,guard,{signal:controller.signal,providerId:input.expectedProviderId,onText,onPhase:async phase=>{lastText='';written='';await appendEvent(E.DB,j,'stage',{phase},{phase,text:''})}});
 const result=await dialogue({db:E.DB,owner,input,guard,callModel:runtime.callModel,runSearch:runtime.search,runWeb:runtime.web,projectContextResolver:async()=>input.projectContext});
 await guard();const turn=result.turn||result.conversation?.turns.at(-1),status=turn?.status==='complete'?'completed':'failed';
 if(status==='failed'&&lastText)await finishInterrupted(E.DB,{...j,partial:lastText},'failed',turn?.answer?.text||'生成未完成');
 await appendEvent(E.DB,j,status==='completed'?'complete':'failed',{conversationId:j.conversation_id,status},{status,text:status==='failed'?(lastText||turn?.answer?.text):turn?.answer?.text,phase:status==='completed'?'已完成':'未完成',error:status==='failed'?(turn?.answer?.text||'生成失败'):null});
 }catch(e){j=await getJob(E.DB,owner,id);if(!terminal.has(j.status)){const stopped=j.status==='stopping',status=stopped?'cancelled':'failed',message=stopped?'已停止，保留部分回答':e.message||'生成未完成';await finishInterrupted(E.DB,{...j,partial:lastText||j.partial},status,message);await appendEvent(E.DB,j,stopped?'cancelled':'failed',{status,error:message},{status,text:lastText||j.partial,error:message,phase:stopped?'已停止':'未完成'})}}
 finally{clearInterval(timer);await endWorkspaceOperation(E.DB,operation)}
 return publicJob(await getJob(E.DB,owner,id));
}

export async function handleResearchBridge(request,E){
 const action=new URL(request.url).pathname.split('/').at(-1);if(!['health','claim','heartbeat','execute'].includes(action)||request.method!=='POST')fail('后台接口不存在',404);
 const input=await readJsonBody(request,4000),claims=await verifyTicket(E.RESEARCH_BRIDGE_KEY,request.headers.get('authorization')?.replace(/^Bearer /,''));if(claims.action!=='research:'+action||claims.board!=='research'||claims.payloadHash!==await digest(input))fail('后台签名无效',403);
 if(action==='health'){await E.DB.prepare('SELECT id FROM research_jobs LIMIT 0').all();return json({ready:true,protocol:1})}
 if(action==='claim'){await cleanupResearchFiles(E);return json({job:await claimJob(E.DB)})}
 if(action==='heartbeat'){const r=await E.DB.prepare("UPDATE research_jobs SET lease_until=? WHERE id=? AND owner=? AND lease_token=? AND status IN ('running','stopping')").bind(Date.now()+45000,input.id,input.owner,input.leaseToken).run();return json({active:r.meta.changes===1})}
 // Keep the Sites execution alive behind the independently connected worker,
 // not behind a visitor's browser. Heartbeats prevent idle proxy timeouts.
 const enc=new TextEncoder();return new Response(new ReadableStream({start(c){let closed=false;const emit=v=>{if(!closed)try{c.enqueue(enc.encode(JSON.stringify(v)+'\n'))}catch{closed=true}};const timer=setInterval(()=>emit({heartbeat:true}),10000);void executeJob(E,input.id,input.owner,input.leaseToken).then(job=>emit({job}),error=>emit({error:error.message})).finally(()=>{clearInterval(timer);if(!closed)c.close()})},cancel(){}}),{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'}});
}
export async function handleJobRequest({request,path,E,owner,guard}){
 if(path==='/api/research/jobs'&&request.method==='POST')return json(await enqueueJob(E,owner,await readJsonBody(request,80000),guard),202);
 const u=new URL(request.url);
 if(path==='/api/research/jobs'&&request.method==='GET'){const j=await E.DB.prepare('SELECT * FROM research_jobs WHERE owner=? AND conversation_id=? ORDER BY created_at DESC LIMIT 1').bind(owner,u.searchParams.get('conversationId')||'').first();return json({job:j?publicJob(j):null})}
 const route=/^\/api\/research\/jobs\/([\w-]+)(?:\/(cancel|events))?$/.exec(path);if(!route)return null;const [,id,action]=route;
 if(action==='cancel'&&request.method==='POST')return json({job:await cancelJob(E.DB,owner,id)});
 if(request.method!=='GET')fail('Method not allowed',405);
 if(!action)return json({job:publicJob(await getJob(E.DB,owner,id))});
 let cursor=Math.max(0,Number(u.searchParams.get('after')||request.headers.get('last-event-id'))||0);await getJob(E.DB,owner,id);
 const enc=new TextEncoder();let stopped=false;return new Response(new ReadableStream({async start(c){const send=(type,data,seq)=>c.enqueue(enc.encode('id: '+seq+'\nevent: '+type+'\ndata: '+JSON.stringify(data)+'\n\n'));try{const until=Date.now()+24000;while(!stopped&&Date.now()<until){if(!await E.DB.prepare('SELECT id FROM members WHERE id=? AND active=1').bind(owner).first())fail('账户访问已失效',403);const j=await getJob(E.DB,owner,id);if(j.sequence<cursor)cursor=0;const events=(await E.DB.prepare('SELECT * FROM research_job_events WHERE job_id=? AND sequence>? ORDER BY sequence LIMIT 200').bind(id,cursor).all()).results;if(events.length&&events[0].sequence===cursor+1){for(const e of events){send(e.type,JSON.parse(e.payload),e.sequence);cursor=e.sequence}}else if(j.sequence>cursor){send('snapshot',{text:j.partial,phase:j.phase},j.sequence);cursor=j.sequence}if(terminal.has(j.status)){send('terminal',publicJob(j),j.sequence);break}if(!events.length)c.enqueue(enc.encode(': heartbeat\n\n'));await new Promise(r=>setTimeout(r,750))}}catch(e){if(!stopped)send('failed',{error:e.message},cursor)}finally{if(!stopped)c.close()}},cancel(){stopped=true}}),{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'}});
}
