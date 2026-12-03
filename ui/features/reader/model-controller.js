// Explicit runtime ports keep this component independently testable.
export function createReaderModelController(runtime){
async function requestReaderAssist(owner,epoch,input,signal){
 const requireCurrent=()=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');if(runtime.session.expired||!runtime.sessionRequestCurrent(epoch,owner))throw Error('登录账号已变化，请重新打开阅读器')};
 requireCurrent();
 const config=await runtime.readProviderConfig(signal);
 requireCurrent();
 const provider=config.secureStorage&&config.providers.find(p=>p.active&&p.hasKey);
 if(!provider)throw Error('请在设置中启用 AI 服务');
 try{
  const response=await runtime.api('/api/reader/assist',{method:'POST',signal,body:JSON.stringify({...input,...runtime.providerSnapshot(provider)})});
  requireCurrent();
  if(typeof response?.result!=='string'||!response.result.trim())throw Error('模型没有返回有效文本');
  return {result:response.result};
 }catch(error){requireCurrent();throw error}
}
async function openPapergraphModel(owner,epoch,attachmentId,signal){
 const assertCurrent=()=>{signal.throwIfAborted();if(runtime.session.expired||!runtime.sessionRequestCurrent(epoch,owner))throw Error('登录账号已变化，请重新打开阅读器')};
 assertCurrent();
 const config=await runtime.readProviderConfig(signal);
 assertCurrent();
 const provider=config.secureStorage&&config.providers.find(p=>p.active&&p.hasKey);
 if(!provider)throw Error('请在设置中启用 AI 服务');
 return async (stage,payload)=>{
  assertCurrent();
  const response=await runtime.api('/api/reader/papergraph',{method:'POST',signal,body:JSON.stringify({attachmentId,stage,payload,...runtime.providerSnapshot(provider)})});
  assertCurrent();
  if(!response?.result||typeof response.result!=='object'||Array.isArray(response.result))throw Error('没有收到有效的证据图结果');
  return response.result;
 };
}
return {requestReaderAssist,openPapergraphModel};
}
