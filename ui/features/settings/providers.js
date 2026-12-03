import {createAIConsentContent} from '../../components/AIConsent.jsx';
// Explicit runtime ports keep this component independently testable.
export function createProvidersController(runtime){
let formSaving=false,formVersion=0;
const sessionScope=()=>{const owner=runtime.session.user?.id,epoch=runtime.session.epoch;return ()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch};
const providerScope=provider=>{const session=sessionScope(),snapshot=providerSnapshot(provider);return ()=>session()&&runtime.providerConfig?.providers.some(p=>p.id===snapshot.expectedProviderId&&p.baseUrl===snapshot.expectedBaseUrl&&p.model===snapshot.expectedModel&&p.hasKey===provider.hasKey)};
function setFormSaving(value){formSaving=value;runtime.$('#providerForm')?.setAttribute('aria-busy',String(value));document.querySelectorAll('#providerForm input,#providerForm select,#providerForm button').forEach(node=>{node.disabled=value});if(!value)providerDraftRules()}

function providerBase(value){try{const u=new URL(String(value).trim());if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;return u.href.replace(/\/+$/,'')}catch{return null}}
function providerSnapshot(provider){return {expectedProviderId:provider.id,expectedBaseUrl:provider.baseUrl,expectedModel:provider.model}}
function providerMessage(message,error=false){runtime.notify(message,error)}
async function readProviderConfig(signal){const data=await runtime.api('/api/providers',{signal});if(!Array.isArray(data.providers)||typeof data.secureStorage!=='boolean')throw Error('AI 服务配置响应不完整，请刷新后重试');return {secureStorage:data.secureStorage,providers:data.providers.map(p=>({id:String(p.id||''),name:String(p.name||''),baseUrl:String(p.baseUrl||''),model:String(p.model||''),protocol:'openai',hasKey:p.hasKey===true,active:p.active===true}))}}
function renderProviderPanel(){
 const area=runtime.$('#providerContent');if(!area)return;
 runtime.disableControl(runtime.$('#addProvider'),runtime.providerLoading||!runtime.providerConfig);
 runtime.mountReact(area,runtime.React.createElement(runtime.ProviderPanel,{
  loading:runtime.providerLoading,
  config:runtime.providerConfig,
  loadError:runtime.providerLoadFailed,
  isOwner:runtime.session.user?.role==='owner',
  onActivate:activateProvider,
  onEdit:openProviderEditor,
  onTest:testProvider,
  onDiagnose:diagnoseProviderNetwork,
  onReload:loadProviderList,
 }));
}
async function loadProviderList(){const sequence=++runtime.providerLoadSequence,epoch=runtime.session.epoch,owner=runtime.session.user?.id;runtime.providerLoading=true;runtime.providerLoadFailed=false;renderProviderPanel();try{const config=await readProviderConfig();if(sequence!==runtime.providerLoadSequence||runtime.session.expired||runtime.session.epoch!==epoch||runtime.session.user?.id!==owner)return;runtime.providerConfig=config;runtime.providerLoading=false;runtime.providerLoadFailed=false;renderProviderPanel()}catch(e){if(sequence!==runtime.providerLoadSequence||runtime.session.expired||runtime.session.epoch!==epoch||runtime.session.user?.id!==owner)return;runtime.providerConfig=null;runtime.providerLoading=false;runtime.providerLoadFailed=true;renderProviderPanel();providerMessage(e.message,true)}}
function providerDraftRules(){if(!runtime.$('#providerEditor')?.open)return;const secure=runtime.providerConfig?.secureStorage===true;const changed=Boolean(runtime.providerDraft)&&providerBase(runtime.$('#providerBaseUrl').value)!==providerBase(runtime.providerDraft.baseUrl);const needsKey=!runtime.providerDraft?.hasKey||changed;const key=runtime.$('#providerKey');key.required=needsKey;runtime.disableControl(key,!secure);runtime.disableControl(runtime.$('#saveProvider'),!secure);runtime.$('#providerSecurityNotice').hidden=secure;runtime.$('#providerSecurityNotice').textContent='密钥存储未连接';runtime.$('#providerKeyHint').textContent='';runtime.$('#providerKeyHint').hidden=!runtime.$('#providerKeyHint').textContent;key.placeholder=runtime.providerDraft?.hasKey&&!changed?'已配置':'API Key'}
function applyProviderPreset(value){const preset=runtime.providerPresets[value]||runtime.providerPresets.custom;runtime.$('#providerName').value=preset.name;runtime.$('#providerBaseUrl').value=preset.baseUrl;runtime.$('#providerModel').value=preset.model;runtime.$('#providerKey').value='';providerDraftRules()}
function openProviderEditor(provider=null){if(runtime.session.expired||formSaving||runtime.workspace.busy||runtime.providerLoading||!runtime.providerConfig)return;if(provider){provider=runtime.providerConfig.providers.find(p=>p.id===provider.id);if(!provider)return}formVersion++;runtime.providerDraft=provider?{...provider}:null;runtime.$('#providerTitle').textContent=provider?'编辑 AI 服务':'添加 AI 服务';runtime.$('#providerFormError').hidden=true;runtime.$('#providerKey').value='';if(provider){runtime.$('#providerName').value=provider.name;runtime.$('#providerBaseUrl').value=provider.baseUrl;runtime.$('#providerModel').value=provider.model;runtime.$('#providerPreset').value=Object.entries(runtime.providerPresets).find(([name,p])=>name!=='custom'&&providerBase(p.baseUrl)===providerBase(provider.baseUrl))?.[0]||'custom'}else{runtime.$('#providerPreset').value='openai';applyProviderPreset('openai')}runtime.$('#providerEditor').showModal();providerDraftRules();runtime.$('#providerName').focus()}
function clearProviderDraft(){if(runtime.$('#providerKey'))runtime.$('#providerKey').value='';runtime.providerDraft=null;runtime.$('#providerFormError').hidden=true}
async function saveProviderConfig(event){event.preventDefault();if(formSaving)return;const session=sessionScope(),draft=runtime.providerDraft,version=formVersion,dialog=runtime.$('#providerEditor'),current=()=>session()&&runtime.providerDraft===draft&&formVersion===version&&dialog?.isConnected&&dialog.open;return runtime.runTask('providers','保存 AI 配置',async()=>{if(!current())return;setFormSaving(true);const error=runtime.$('#providerFormError');error.hidden=true;try{if(!runtime.providerConfig?.secureStorage)throw Error('安全密钥存储尚未配置，当前无法保存 API Key');const name=runtime.$('#providerName').value.trim(),baseUrl=providerBase(runtime.$('#providerBaseUrl').value),model=runtime.$('#providerModel').value.trim(),apiKey=runtime.$('#providerKey').value.trim();if(!name||!model)throw Error('请填写显示名称和模型 ID');if(!baseUrl)throw Error('请输入有效的 HTTPS API 基础地址，不要包含账号、密码、查询参数或片段');if(/\/chat\/completions$/i.test(baseUrl))throw Error('请填写 API 基础地址，不要包含 /chat/completions');if((!runtime.providerDraft?.hasKey||baseUrl!==providerBase(runtime.providerDraft.baseUrl))&&!apiKey)throw Error('添加服务或更改 API 地址时，必须填写新的 API Key');const payload={...(runtime.providerDraft?{id:runtime.providerDraft.id}:{}),name,baseUrl,model,protocol:'openai',...(apiKey?{apiKey}:{})};runtime.$('#providerKey').value='';await runtime.api('/api/providers',{method:'POST',body:JSON.stringify(payload)});if(!current())return;runtime.$('#providerEditor').close();clearProviderDraft();await loadProviderList();if(session()&&runtime.providerConfig)providerMessage('配置已保存')}catch(e){if(current())runtime.notify(e.message,true)}finally{if(session()&&formVersion===version)setFormSaving(false)}});}
async function activateProvider(provider){const current=providerScope(provider);return runtime.runTask('providers','切换 AI 服务',async()=>{if(!current()||!runtime.providerConfig?.secureStorage||!provider.hasKey)return;try{await runtime.api('/api/providers/activate',{method:'POST',body:JSON.stringify({id:provider.id})});if(!current())return;await loadProviderList();if(!current())return;if(runtime.providerConfig?.providers.some(p=>p.id===provider.id&&p.active))providerMessage(`已切换为 ${provider.name} · ${provider.model}`);else if(runtime.providerConfig)providerMessage('切换请求已提交，但未能核实当前服务，请刷新查看。',true)}catch(e){if(current())providerMessage(e.message,true)}});}
async function diagnoseProviderNetwork(provider){const current=providerScope(provider);return runtime.runTask('providers','检查 AI 网络',async()=>{
 if(!current()||runtime.session.user?.role!=='owner')return;
 runtime.notify('正在检查公网 DNS…');renderProviderPanel();
 try{
  const result=await runtime.api('/api/providers/diagnose',{method:'POST',body:JSON.stringify({id:provider.id})});
  if(!current())return;
  if(result.version!==1||!Array.isArray(result.attempts)||result.attempts.length>4)throw Error('网络诊断响应无效');
  const reasons={request_setup:'请求初始化失败',fetch:'网络请求异常',http:'HTTP 错误',json:'响应不是有效 JSON',schema:'DNS 响应结构无效',dns_status:'DNS 返回错误',nxdomain:'域名不存在',unsafe_address:'非公网地址，已拒绝',timeout:'请求超时',public_address:'公网地址通过',no_address:'此地址族没有记录'};
  const lines=result.attempts.map(a=>`${a.resolver==='cloudflare'?'Cloudflare':a.resolver==='google'?'Google':'未知解析器'} ${a.family==='A'?'A':a.family==='AAAA'?'AAAA':'?'}：${reasons[a.reason]||'未知结果'}${Number.isInteger(a.httpStatus)?' / HTTP '+a.httpStatus:''}${Number.isInteger(a.dnsStatus)?' / DNS '+a.dnsStatus:''}${['Error','TypeError','SyntaxError','TimeoutError','AbortError','RangeError','Other'].includes(a.exception)?' / '+a.exception:''}`);
  runtime.notify((result.ok?'DNS 验证通过，尚未验证模型连接。':'DNS 验证未通过。')+' '+lines.join('；'),!result.ok);
 }catch(e){if(current())runtime.notify(e.message,true)}finally{if(current())renderProviderPanel()}
});}
async function testProvider(provider){const current=providerScope(provider);return runtime.runTask('providers','测试 AI 连接',async()=>{
 if(!current()||!runtime.providerConfig?.secureStorage||!provider.hasKey)return;
 const consent=createAIConsentContent({provider});let confirmed;
 try{confirmed=await runtime.confirmAIAction('测试服务连接',[consent.node],'确认并测试')}finally{consent.dispose()}
 if(!confirmed||!current()||!runtime.providerConfig?.secureStorage)return;runtime.notify('正在测试连接…');renderProviderPanel();
 try{await runtime.api('/api/providers/test',{method:'POST',body:JSON.stringify({id:provider.id,confirmed:true,...providerSnapshot(provider)})});if(current())runtime.notify('连接成功')}catch(e){if(current())runtime.notify(e.message,true)}finally{if(current())renderProviderPanel()}
});}

function initProviderUI(){if(!runtime.$('#providerForm'))return;runtime.mountProviderForm(runtime.$('#providerForm'));runtime.$('#addProvider').onclick=()=>openProviderEditor();runtime.disableControl(runtime.$('#addProvider'),true);runtime.$('#providerForm').onsubmit=saveProviderConfig;runtime.$('#providerPreset').onchange=e=>applyProviderPreset(e.target.value);runtime.$('#providerBaseUrl').oninput=providerDraftRules;runtime.$('#providerBaseUrl').onchange=()=>{runtime.$('#providerKey').value='';providerDraftRules()};runtime.$('#closeProvider').onclick=runtime.$('#cancelProvider').onclick=()=>{if(!formSaving&&!runtime.workspace.busy){runtime.$('#providerKey').value='';runtime.$('#providerEditor').close();clearProviderDraft()}};runtime.$('#providerEditor').addEventListener('cancel',e=>{if(formSaving||runtime.workspace.busy)e.preventDefault();else clearProviderDraft()});runtime.$('#providerEditor').addEventListener('close',()=>{if(!runtime.$('#providerEditor').open)clearProviderDraft()})}
function resetProviders(){formVersion++;runtime.providerLoadSequence++;runtime.providerConfig=null;runtime.providerLoading=false;runtime.providerLoadFailed=false;setFormSaving(false);clearProviderDraft();renderProviderPanel()}
return {resetProviders,providerBase,providerSnapshot,providerMessage,readProviderConfig,renderProviderPanel,loadProviderList,providerDraftRules,applyProviderPreset,openProviderEditor,clearProviderDraft,saveProviderConfig,activateProvider,diagnoseProviderNetwork,testProvider,initProviderUI};
}
