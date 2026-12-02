// Test-only gateway: never imported by either production worker.
import collaboration,{CanvasRoom} from '../../collab/worker.mjs';
import {handleWhiteboards} from '../../lib/whiteboard/api.mjs';
export {CanvasRoom};
export default {async fetch(request,env){
 if(env.TEST_UI){const path=new URL(request.url).pathname;if(path==='/')return new Response(env.TEST_UI,{headers:{'content-type':'text/html'}});if(path.startsWith('/whiteboard/'))return env.TEST_ASSETS.fetch(request);env={...env,ALLOWED_ORIGINS:new URL(request.url).origin,...(env.TEST_COLLABORATION?{COLLAB_SERVICE_URL:new URL(request.url).origin}:{})}}
 if(new URL(request.url).pathname.startsWith('/rooms/'))return collaboration.fetch(request,env);
 const id=request.headers.get('x-test-member')||'alice';
 try{return await handleWhiteboards({request,E:env,user:{id,displayName:'测试研究员'},readWorkspace:async member=>{const r=await env.DB.prepare('SELECT * FROM workspaces WHERE owner=?').bind(member).first();return {state:JSON.parse(r.payload),revision:r.revision}}})||new Response('Not found',{status:404})}catch(e){return Response.json({error:e.message,code:e.code},{status:e.status||500})}
}};
