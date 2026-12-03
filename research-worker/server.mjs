import {researchBridgeToken} from '../lib/research-protocol.mjs';

export function createResearchWorker({origin,secret,fetchImpl=fetch,interval=1500,concurrency=4}) {
 let stopped=false,claiming=false;
 const active=new Set();
 const rpc=async(action,input={},signal)=>{
  const token=await researchBridgeToken(secret,action,input);
  return fetchImpl(new URL('/api/internal/research/'+action,origin),{
   method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify(input),signal:signal||AbortSignal.timeout(10000)
  });
 };
 async function tick(){
  if(stopped||claiming||active.size>=concurrency)return;
  let task;
  try{
   claiming=true;
   try{const response=await rpc('claim');if(!response.ok)return;task=(await response.json()).job;}
   finally{claiming=false}
   if(!task)return;
   active.add(task.id);
   const input={id:task.id,owner:task.owner,leaseToken:task.lease_token},controller=new AbortController();
   const heartbeat=setInterval(()=>void rpc('heartbeat',input).then(async response=>{
    if(!response.ok||!(await response.json()).active)controller.abort();
   }).catch(()=>controller.abort()),10000);
   try{
    const response=await rpc('execute',input,controller.signal);
    if(!response.ok)throw Error('execution rejected');
    const reader=response.body.getReader();
    try{while(!(await reader.read()).done){/* Sites persists authoritative progress. */}}
    finally{reader.releaseLock()}
   }finally{clearInterval(heartbeat)}
  }catch{
   console.warn('Research worker connection interrupted; dispatched jobs are not replayed');
  }finally{if(task)active.delete(task.id)}
 }
 const timer=setInterval(()=>void tick(),interval);void tick();
 return {
  health:async()=>{const response=await rpc('health');return response.ok},
  stop(){stopped=true;clearInterval(timer)},get active(){return active.size}
 };
}

if(import.meta.main){
 const E=process.env;
 if(!E.SITES_ORIGIN||!E.RESEARCH_BRIDGE_KEY||E.RESEARCH_BRIDGE_KEY.length<32)throw Error('Research worker configuration missing');
 const worker=createResearchWorker({origin:E.SITES_ORIGIN,secret:E.RESEARCH_BRIDGE_KEY});
 Bun.serve({port:Number(E.PORT||3000),hostname:'0.0.0.0',async fetch(request){
  const path=new URL(request.url).pathname;
  if(path==='/healthz')return Response.json({ready:true,active:worker.active});
  if(path==='/readyz'){const ready=await worker.health().catch(()=>false);return Response.json({ready},{status:ready?200:503})}
  return new Response('Not found',{status:404});
 }});
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{worker.stop();setTimeout(()=>process.exit(0),25000)});
}
