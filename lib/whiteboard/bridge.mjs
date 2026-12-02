import {verifyTicket,signTicket,access,publicBoard,readScene,applyDelta} from './store.mjs';
import {digest,fail} from './model.mjs';
import {readJsonBody} from '../request-body.mjs';
export const BRIDGE_PROTOCOL=2;
const projection=value=>({...value,legacyScope:null});
export async function bridgeToken(secret,board,member,action,body){
 return signTicket(secret,{board,member,action:'bridge:'+action,payloadHash:await digest(body),exp:Date.now()+60000});
}
// This route deliberately precedes browser login. A separate server-only key,
// purpose + path + body digest replaces visitor cookies, never workspace ACLs.
export async function handleCollaborationBridge(request,E){
 const route=/^\/api\/internal\/collaboration\/([\w-]+)\/(health|access|scene|update)$/.exec(new URL(request.url).pathname);
 if(!route)fail('协作接口不存在',404);
 if(request.method!=='POST')fail('Method not allowed',405);
 if(!E.COLLAB_BRIDGE_KEY||E.COLLAB_BRIDGE_KEY.length<32)fail('协作桥接尚未配置',503);
 const claims=await verifyTicket(E.COLLAB_BRIDGE_KEY,request.headers.get('authorization')?.replace(/^Bearer /,''));
 const [,board,action]=route;
 if(claims.board!==board||claims.action!=='bridge:'+action)fail('协作票据用途不符',403);
 const input=await readJsonBody(request,2*1024*1024);
 if(claims.payloadHash!==await digest(input))fail('协作请求签名与内容不符',403);
 let result;
 if(action==='health'){await E.DB.prepare('SELECT id FROM whiteboards LIMIT 0').all();result={ready:true,protocol:BRIDGE_PROTOCOL}}
 else if(action==='access')result=projection(publicBoard(await access(E.DB,board,claims.member,input.write===true)));
 else if(action==='scene')result=projection(await readScene(E.DB,board,claims.member));
 else result=projection(await applyDelta(E.DB,board,claims.member,input));
 return Response.json(result,{headers:{'Cache-Control':'no-store'}});
}
export function createBridgeClient({url,secret,fetchImpl=fetch}){
 const base=new URL(url);if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Bridge requires HTTPS');
 return async(action,board,member,input={})=>{
  const token=await bridgeToken(secret,board,member,action,input);
  const response=await fetchImpl(new URL('/api/internal/collaboration/'+board+'/'+action,base),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(10000)});
  let result;try{result=await response.json()}catch{fail('协作存储返回无效响应',502)}
  if(!response.ok)fail(response.status<500?(result.error||'协作权限已失效'):'协作存储暂不可用',response.status);
  return result;
 };
}
