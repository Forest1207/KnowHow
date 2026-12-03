// Explicit runtime ports keep this component independently testable.
export function createWechatActions(runtime){
const pending=new Map();
function wechatAction(action,input){
 if(runtime.session.expired||!runtime.session.user)return Promise.resolve(false);
 const key=JSON.stringify([runtime.session.user.id,runtime.session.epoch,action,input]);
 if(pending.has(key))return Promise.resolve(false);
 const work=run(action,input).finally(()=>pending.delete(key));pending.set(key,work);return work;
}
async function run(action,input){
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 try{
  const result=await runtime.api('/api/wechat/'+action,{method:'POST',body:JSON.stringify(input)});
  if(!runtime.sessionRequestCurrent(epoch,owner)||runtime.session.expired)return false;
  if(!result.state||!Number.isSafeInteger(result.revision))throw Error('操作响应不完整，请刷新核实');
  if(runtime.workspaceResponseCanAdvance(result)){runtime.workspace.data=result.state;runtime.workspace.revision=result.revision}
  runtime.render();return true;
 }catch(e){if(!runtime.session.expired&&runtime.sessionRequestCurrent(epoch,owner))runtime.notify(e.message,true);return false}
}
return {wechatAction};
}
