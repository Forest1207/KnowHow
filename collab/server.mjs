import {createBridgeClient} from '../lib/whiteboard/bridge.mjs';
import {verifyTicket} from '../lib/whiteboard/store.mjs';
import {digest,fail} from '../lib/whiteboard/model.mjs';
import {readJsonBody} from '../lib/request-body.mjs';
import {RelayHub} from './relay.mjs';
const E=process.env,json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const configured=Boolean(E.SITES_ORIGIN&&E.COLLAB_SIGNING_KEY?.length>=32&&E.COLLAB_BRIDGE_KEY?.length>=32);
const rpc=configured?createBridgeClient({url:E.SITES_ORIGIN,secret:E.COLLAB_BRIDGE_KEY}):async()=>fail('服务未配置',503);
const hub=new RelayHub(rpc);
const server=Bun.serve({port:Number(E.PORT||3000),hostname:'0.0.0.0',
 async fetch(request,server){try{
  const url=new URL(request.url);
  if(url.pathname==='/healthz')return json({ready:configured,service:'knowhow-collaboration',protocol:2},configured?200:503);
  if(url.pathname==='/readyz'){const result=await rpc('health','health','service');return json({ready:result.ready===true,protocol:2,storage:'sites-rpc'})}
  const route=/^\/rooms\/([\w-]+)\/(connect|update|health|permissions)$/.exec(url.pathname);if(!route)fail('Not found',404);if(!configured)fail('服务未配置',503);
  const [,board,action]=route,connect=action==='connect';if(request.method!==(connect?'GET':'POST'))fail('Method not allowed',405);
  if(connect&&!(E.ALLOWED_ORIGINS||E.SITES_ORIGIN).split(',').includes(request.headers.get('origin')))fail('不允许的协作来源',403);
  const token=connect?request.headers.get('sec-websocket-protocol')?.split(',').map(s=>s.trim())[1]:request.headers.get('authorization')?.replace(/^Bearer /,'');
  const claims=await verifyTicket(E.COLLAB_SIGNING_KEY,token);if(claims.board!==board||claims.action!==action)fail('票据用途不符',403);
  if(connect){const b=await rpc('access',board,claims.member);if(b.aclVersion!==claims.acl)fail('共享权限已变化，请重新连接',409);if(server.upgrade(request,{data:{claims},headers:{'Sec-WebSocket-Protocol':'knowhow'}}))return;fail('WebSocket required',426)}
  const body=await readJsonBody(request,2*1024*1024);if(claims.payloadHash!==await digest(body))fail('请求内容与签名不符',403);
  if(action==='update')return json(await hub.update(board,claims.member,body));
  const b=await rpc('access',board,claims.member);if(action==='health')return json({ready:true,protocol:2});
  if(b.role!=='owner')fail('只有所有者可管理权限',403);await hub.check(board);return json({ok:true});
 }catch(e){return json({error:e.status&&e.status<500?e.message:'协作服务暂不可用'},e.status||503)}},
 websocket:{maxPayloadLength:2*1024*1024,backpressureLimit:4*1024*1024,closeOnBackpressureLimit:true,idleTimeout:45,
  open(ws){void hub.connect(ws,ws.data.claims).catch(()=>ws.close(1013,'连接暂不可用'))},
  message(ws,message){void hub.message(ws,message)},
  close(ws){if(ws.data.client){ws.data.client.closed=true;hub.remove(ws.data.client)}}
 }
});
const timer=setInterval(()=>void hub.poll().catch(()=>{}),3000);
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{clearInterval(timer);hub.shutdown();server.stop(true);process.exit(0)});
console.log('KnowHow collaboration listening on port '+server.port);
