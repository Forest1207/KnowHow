import {DurableObject} from 'cloudflare:workers';
import {verifyTicket,access,readScene,applyDelta} from '../lib/whiteboard/store.mjs';
import {readJsonBody} from '../lib/request-body.mjs';
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const error=e=>json({error:e.status?e.message:'协作服务暂不可用'},e.status||500);
export default {async fetch(request,env){try{
 const url=new URL(request.url),route=/^\/rooms\/([\w-]+)\/(connect|update|health|permissions)$/.exec(url.pathname);if(!route)return json({error:'Not found'},404);
 const websocket=route[2]==='connect';if(websocket&&!(env.ALLOWED_ORIGINS||'').split(',').includes(request.headers.get('origin')))return json({error:'不允许的协作来源'},403);
 const token=websocket?request.headers.get('sec-websocket-protocol')?.split(',').map(s=>s.trim())[1]:request.headers.get('authorization')?.replace(/^Bearer /,'');
 const claims=await verifyTicket(env.COLLAB_SIGNING_KEY,token);if(claims.board!==route[1]||claims.action!==route[2])return json({error:'票据用途不符'},403);
 return await env.CANVAS_ROOMS.get(env.CANVAS_ROOMS.idFromName(route[1])).fetch(request);
 }catch(e){return error(e)}}};
export class CanvasRoom extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;this.queue=Promise.resolve()}
 serialize(fn){const next=this.queue.then(fn,fn);this.queue=next.catch(()=>{});return next}
 async fetch(request){try{
  const url=new URL(request.url),parts=url.pathname.split('/'),id=parts[2],action=parts[3];const token=action==='connect'?request.headers.get('sec-websocket-protocol')?.split(',').map(s=>s.trim())[1]:request.headers.get('authorization')?.replace(/^Bearer /,'');const claims=await verifyTicket(this.env.COLLAB_SIGNING_KEY,token);if(claims.board!==id||claims.action!==action)throw Object.assign(Error('未授权'),{status:403});
  const board=await access(this.env.DB,id,claims.member,action==='update');
  if(action==='health')return json({ready:true});
  if(action==='permissions'){if(board.role!=='owner')return json({error:'未授权'},403);await this.checkPermissions();return json({ok:true})}
  if(action==='update'){const input=await readJsonBody(request,2*1024*1024);return await this.serialize(async()=>{const saved=await applyDelta(this.env.DB,id,claims.member,input);await this.broadcastScene(id);return json(saved)})}
  if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket required'},426);
  if(claims.acl!==board.acl_version)return json({error:'共享权限已变化，请重新连接'},409);if(this.ctx.getWebSockets().length>=20)return json({error:'此画布已达到 20 人在线上限'},429);
  const pair=new WebSocketPair(),client=pair[0],server=pair[1],connection=crypto.randomUUID();server.serializeAttachment({id,member:claims.member,connection,role:board.role,name:String(claims.name||'成员').slice(0,80)});this.ctx.acceptWebSocket(server);server.send(JSON.stringify({type:'snapshot',...await readScene(this.env.DB,id,claims.member)}));await this.presence();await this.ctx.storage.setAlarm(Date.now()+10000);return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'knowhow'}});
 }catch(e){return error(e)}}
 async allowed(ws,write=false){const a=ws.deserializeAttachment();try{const board=await access(this.env.DB,a.id,a.member,write);if(a.role!==board.role){ws.serializeAttachment({...a,role:board.role});ws.send(JSON.stringify({type:'role',role:board.role}))}return board}catch{ws.close(4003,'权限已撤销');return null}}
 async webSocketMessage(ws,message){await this.serialize(async()=>{
  try{if(typeof message!=='string'||message.length>2*1024*1024)throw Object.assign(Error('协作消息过大'),{status:413});const input=JSON.parse(message),a=ws.deserializeAttachment();
   if(!await this.allowed(ws,input.type==='update'))return;
   if(input.type==='ping'){ws.send(JSON.stringify({type:'pong'}));return}
   if(input.type==='cursor'){const p=input.pointer;if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;const now=Date.now();if(now-(a.lastCursor||0)<40)return;ws.serializeAttachment({...a,lastCursor:now});this.broadcast({type:'cursor',connection:a.connection,name:a.name,pointer:{x:p.x,y:p.y},selectedElementIds:{}},ws);return}
   if(input.type!=='update')throw Object.assign(Error('消息类型无效'),{status:400});const saved=await applyDelta(this.env.DB,a.id,a.member,input.payload);ws.send(JSON.stringify({type:'ack',requestId:input.payload.requestId,...saved}));await this.broadcastScene(a.id,ws);
  }catch(e){try{ws.send(JSON.stringify({type:'error',error:e.status?e.message:'同步失败，草稿已保留'}))}catch{}}
 })}
 async broadcastScene(id,except){for(const ws of this.ctx.getWebSockets()){if(ws===except)continue;if(await this.allowed(ws)){const a=ws.deserializeAttachment();try{ws.send(JSON.stringify({type:'snapshot',...await readScene(this.env.DB,id,a.member)}))}catch{}}}}
 broadcast(value,except){for(const ws of this.ctx.getWebSockets())if(ws!==except)try{ws.send(JSON.stringify(value))}catch{}}
 async presence(){this.broadcast({type:'presence',members:this.ctx.getWebSockets().map(ws=>{const a=ws.deserializeAttachment();return {connection:a.connection,name:a.name}})})}
 async checkPermissions(){for(const ws of this.ctx.getWebSockets())await this.allowed(ws);await this.presence()}
 async alarm(){await this.checkPermissions();if(this.ctx.getWebSockets().length)await this.ctx.storage.setAlarm(Date.now()+10000)}
 async webSocketClose(ws){try{ws.close()}catch{}await this.presence()}
 async webSocketError(ws){try{ws.close(1011,'连接中断')}catch{}}
}
