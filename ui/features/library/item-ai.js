import {createUnsavedAIWindow} from '../../components/AIWindows.jsx';
import {createAIConsentContent,aiMetadataLabels} from '../../components/AIConsent.jsx';
// Explicit runtime ports keep this component independently testable.

export function createItemAIController(runtime){
const unsavedAIResults=new Map(), surfaces=new Map(),unsavedWindow=createUnsavedAIWindow(runtime);
function pendingResult(id){const value=unsavedAIResults.get(id);if(value&&(value.owner!==runtime.session.user?.id||value.epoch!==runtime.session.epoch||runtime.session.expired)){unsavedAIResults.delete(id);return null}return value}

function validateAIPreparation(prepared,item,expectedRevision,provider){if(!prepared?.requestProvider||!provider||['id','baseUrl','model'].some(key=>typeof prepared.requestProvider[key]!=='string'||prepared.requestProvider[key]!==provider[key]))throw Error('AI 服务已变化，请重新准备并确认');if(!prepared||typeof prepared.requestPreview!=='string'||!prepared.requestPreview||typeof prepared.requestTemplateHash!=='string'||!prepared.requestTemplateHash||!prepared.requestLimits||!Number.isInteger(prepared.requestLimits.maxTokens)||prepared.requestLimits.maxTokens<1||typeof prepared.requestLimits.model!=='string'||!prepared.requestLimits.model||typeof prepared.requestLimits.thinking!=='string'||typeof prepared.promptPreview!=='string'||typeof prepared.templateHash!=='string'||!prepared.templateHash||!prepared.fixedRules||!['system','schema','transport','dataScope'].every(key=>typeof prepared.fixedRules[key]==='string')||prepared.revision!==expectedRevision||typeof prepared.inputFingerprint!=='string'||!prepared.inputFingerprint||!prepared.metadata||!aiMetadataLabels.every(([key])=>typeof prepared.metadata[key]==='string')||!Array.isArray(prepared.attachments)||typeof prepared.abstractTruncated!=='boolean')throw Error('资料准备响应不完整，请刷新后重试');const ids=prepared.attachments.map(a=>a?.id);if(new Set(ids).size!==ids.length||JSON.stringify([...ids].sort())!==JSON.stringify((item.attachments||[]).map(a=>a.id).sort())||prepared.attachments.some(a=>typeof a.id!=='string'||typeof a.name!=='string'||typeof a.mime!=='string'||!Number.isSafeInteger(a.size)||a.size<0||!['pdf_text','text','image'].includes(a.mode)||typeof a.extractionVersion!=='string'||typeof a.sha256!=='string'||!a.sha256))throw Error('附件准备响应不完整，未发送资料；请刷新后重试');return prepared}
function renderItemAI(parent,item){
 let surface=surfaces.get(parent);
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 if(surface&&(surface.itemId!==item.id||surface.owner!==owner||surface.epoch!==epoch)){surface.dispose();surface=null}
 if(!surface){
  const container=runtime.el('div','library-item-ai');parent.append(container);
  surface={container,itemId:item.id,owner,epoch};
  surface.dispose=()=>{if(surfaces.get(parent)!==surface)return;runtime.disposeItemAIView(container);container.remove();surfaces.delete(parent)};
  surfaces.set(parent,surface);
 }
 const current=()=>surfaces.get(parent)===surface&&surface.container.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.workspace.data?.items.some(entry=>entry.id===item.id&&!entry.deletedAt);
 runtime.renderItemAIView(surface.container,{item,pending:Boolean(pendingResult(item.id)),formatTime:formatAITime,showHeading:parent.tagName!=='DETAILS',
  onRun:()=>{if(current())void runItemAI(item.id)},onRecover:()=>{if(current())showUnsavedAI(item.id)},onSettings:()=>{if(current())globalThis.window?.openSettingsPanel?.('ai')}
 });
 return surface.dispose;
}
function disposeViews(){for(const surface of [...surfaces.values()])surface.dispose()}
function formatAITime(value){if(!value)return'未记录';const date=new Date(value);return Number.isNaN(date.getTime())?String(value):date.toLocaleString('zh-CN',{hour12:false})}
async function runItemAI(itemId){
 if(runtime.libraryDrafts.get(itemId)?.dirty){runtime.notify('请先保存当前修改，再解析条目。',true);return}
 if(runtime.workspace.busy||runtime.aiConfirmation||runtime.session.expired||!runtime.workspace.data)return;const item=runtime.workspace.data.items.find(x=>x.id===itemId);if(!item)return;
 const previewRevision=runtime.workspace.revision,base=runtime.workspace.data,owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 const unchanged=()=>current()&&runtime.workspace.revision===previewRevision&&runtime.workspace.data===base&&!runtime.libraryDrafts.get(itemId)?.dirty;
 runtime.lock(true);let provider,prepared;
 try{const config=await runtime.readProviderConfig();if(!unchanged())return;runtime.providerConfig=config;if(!runtime.providerConfig.secureStorage)throw Error('安全密钥存储尚未配置。请先到「设置 → AI 服务」完成配置。');provider=runtime.providerConfig.providers.find(p=>p.active);if(!provider?.hasKey)throw Error('尚未启用可用的 AI 服务。请先到「设置 → AI 服务」添加并启用一个服务。');prepared=validateAIPreparation(await runtime.api('/api/ai/prepare',{method:'POST',body:JSON.stringify({itemId,expectedRevision:previewRevision})}),item,previewRevision,provider)}catch(e){if(current())runtime.notify(e.message,true);return}finally{if(current())runtime.lock(false)}
 if(!unchanged())return;
 const consent=createAIConsentContent({provider,prepared});let confirmed;
 try{confirmed=await runtime.confirmAIAction(item.ai?.result?'重新解析这条资料？':'解析这条资料？',[consent.node],'确认并解析')}finally{consent.dispose()}
 if(!confirmed||runtime.workspace.busy||!current())return;if(!unchanged()){runtime.notify('资料或登录状态已变化，请重新准备并确认解析',true);return}runtime.lock(true);runtime.notify('正在进行 AI 解析，请稍候…');
 try{const data=await runtime.api('/api/ai',{method:'POST',body:JSON.stringify({itemId,confirmed:true,expectedRevision:prepared.revision,expectedInputFingerprint:prepared.inputFingerprint,expectedTemplateHash:prepared.templateHash,expectedRequestTemplateHash:prepared.requestTemplateHash,expectedAttachmentIds:prepared.attachments.map(a=>a.id),...runtime.providerSnapshot(prepared.requestProvider)})});if(!current())return;if(!data.state||data.revision===undefined||(!data.unsavedAI&&!data.state.items?.find(x=>x.id===itemId)?.ai?.result))throw Error('AI 解析响应不完整，请刷新');const verified=await runtime.verifyLibraryMutation(data,owner);if(!current()||verified.revision<runtime.workspace.revision)return;runtime.workspace.data=verified.state;runtime.workspace.revision=verified.revision;if(data.unsavedAI){unsavedAIResults.set(itemId,{owner,epoch,ai:data.unsavedAI,warning:data.warning||'解析结果未保存，请复制结果。'});runtime.render();showUnsavedAI(itemId);runtime.notify('解析结果未保存，请在弹窗中复制。',true)}else{unsavedAIResults.delete(itemId);runtime.render();runtime.notify('AI 解析已保存')}}catch(e){if(current())runtime.notify(e.message,true)}finally{if(current())runtime.lock(false)}}
function showUnsavedAI(itemId){const pending=pendingResult(itemId);if(!pending)return;const ai=pending.ai;unsavedWindow.open({warning:pending.warning,result:typeof ai.result==='string'?ai.result:JSON.stringify(ai.result??'',null,2),metadata:`来源：${ai.source||'标题、作者与摘要'} · 服务：${typeof ai.provider==='string'?ai.provider:ai.provider?.name||'未记录'} · 模型：${ai.model||'未记录'} · 时间：${formatAITime(ai.at)}`})}
function reset(){unsavedAIResults.clear();unsavedWindow.dispose();disposeViews()}

return {reset,disposeViews,validateAIPreparation,renderItemAI,formatAITime,runItemAI,showUnsavedAI};
}
