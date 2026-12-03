import {createAccountLinkForm} from './AccountLinkForm.jsx';
// Explicit runtime ports keep this component independently testable.
export function createAccountController(runtime){
let submission=null;
const formView=createAccountLinkForm(runtime,{submit:submitAccountLink,close:()=>{if(!runtime.accountLinkBusy){clearAccountLinkDraft();runtime.$('#accountLink').close()}},closed:draft=>{if(runtime.accountLinkDraft===draft)clearAccountLinkDraft()}});
function accountMethodsMessage(message,error=false){const node=runtime.$('#loginMethodsMessage');if(node)node.hidden=true;if(message)runtime.notify(message,error)}
function clearAccountLinkPasswords(){for(const id of ['accountLinkPassword','accountLinkRepeat']){const node=runtime.$('#'+id);if(node)node.value=''}if(runtime.$('#accountLinkConfirm'))runtime.$('#accountLinkConfirm').checked=false}
function clearAccountLinkDraft(){clearAccountLinkPasswords();runtime.accountLinkDraft=null;for(const id of ['accountLinkEmail','accountLinkCandidateEmail']){const node=runtime.$('#'+id);if(node){node.value='';node.textContent=''}}if(runtime.$('#accountLinkError'))runtime.$('#accountLinkError').hidden=true}
function renderAccountLoginMethods(){
 const area=runtime.$('#loginMethodsContent');if(!area)return;const owner=runtime.session.user?.id,epoch=runtime.session.epoch,data=runtime.accountLoginMethods,current=()=>area.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.accountLoginMethods===data;
 runtime.disableControl(runtime.$('#refreshLoginMethods'),runtime.accountMethodsLoading||runtime.accountLinkBusy);
 runtime.mountAccountMethods(area,{data:runtime.accountLoginMethods,loading:runtime.accountMethodsLoading,busy:runtime.workspace.busy||runtime.accountLinkBusy||runtime.session.expired,onLink:provider=>{if(current())openAccountLink(provider)},canNavigate:()=>current()&&!runtime.workspace.busy&&!runtime.accountLinkBusy&&!runtime.session.expired});
}
async function loadAccountLoginMethods(){
 if(!runtime.$('#loginMethodsContent')||!runtime.session.user||runtime.session.expired||runtime.accountLinkBusy)return false;
 const request=++runtime.accountMethodsRequest,epoch=runtime.session.epoch,owner=runtime.session.user.id;
 const current=()=>request===runtime.accountMethodsRequest&&epoch===runtime.session.epoch&&owner===runtime.session.user?.id&&!runtime.session.expired;runtime.accountMethodsLoading=true;runtime.accountLoginMethods=null;accountMethodsMessage('');renderAccountLoginMethods();
 try{
  const data=await runtime.api('/api/account/login-methods',{cache:'no-store'});
  if(!current())return false;
  if(!Array.isArray(data.methods)||!data.methods.every(method=>['chatgpt','password'].includes(method.provider)&&typeof method.email==='string')||!['chatgpt','password'].includes(data.currentMethod)||typeof data.email!=='string'||!data.email||typeof data.passwordAccountExists!=='boolean'||data.chatgptSignInPath!=='/signin-with-chatgpt?return_to=%2F%23link-chatgpt'||(data.chatgptCandidate!==null&&(!data.chatgptCandidate||typeof data.chatgptCandidate.subject!=='string'||!data.chatgptCandidate.subject||typeof data.chatgptCandidate.email!=='string'||!data.chatgptCandidate.email)))throw Error('登录方式响应不完整，请刷新后重试');
  runtime.accountLoginMethods=data;return true;
 }catch(error){if(current())accountMethodsMessage(error.message,true);return false}
 finally{if(current()){runtime.accountMethodsLoading=false;renderAccountLoginMethods()}}
}
function openAccountLink(provider){
 if(!['password','chatgpt'].includes(provider)||runtime.workspace.busy||runtime.accountLinkBusy||runtime.accountMethodsLoading||runtime.session.expired||!runtime.accountLoginMethods||!runtime.session.user||runtime.accountLoginMethods.methods.some(method=>method.provider===provider))return;
 const data=runtime.accountLoginMethods;if(provider==='password'&&data.currentMethod!=='chatgpt'||provider==='chatgpt'&&(data.currentMethod!=='password'||!data.chatgptCandidate))return;
 clearAccountLinkDraft();runtime.accountLinkDraft={provider,epoch:runtime.session.epoch,memberId:runtime.session.user.id,email:data.email,passwordAccountExists:data.passwordAccountExists,chatgptCandidate:provider==='chatgpt'?{...data.chatgptCandidate}:null};
 formView.mount(runtime.accountLinkDraft);runtime.$('#accountLink').showModal();runtime.$('#accountLinkPassword').focus();
}
function accountLinkLock(value){runtime.accountLinkBusy=value;runtime.lock(value);runtime.$('#accountLink')?.setAttribute('aria-busy',String(value));document.querySelectorAll('#accountLink input,#accountLink button').forEach(node=>node.disabled=value);runtime.disableControl(runtime.$('#refreshLoginMethods'),value||runtime.accountMethodsLoading)}
async function submitAccountLink(event){
 event.preventDefault();if(runtime.workspace.busy||runtime.accountLinkBusy||formView.composing())return;
 const draft=runtime.accountLinkDraft;if(!draft){clearAccountLinkPasswords();return}
 const sameSession=()=>!runtime.session.expired&&runtime.session.user?.id===draft.memberId&&runtime.session.epoch===draft.epoch;
 const current=()=>sameSession()&&runtime.accountLinkDraft===draft&&runtime.$('#accountLink')?.open;
 if(!current())return;
 const token={};let submitted=false,saved=false,completed=false;runtime.$('#accountLinkError').hidden=true;
 try{
  const password=runtime.$('#accountLinkPassword').value,repeat=runtime.$('#accountLinkRepeat').value;
  if(!password||password.length>128||(draft.provider==='password'&&!draft.passwordAccountExists&&password.length<12))throw Error(draft.provider==='password'&&!draft.passwordAccountExists?'密码需为 12–128 个字符':'请输入有效的现有密码');
  if(draft.provider==='password'&&password!==repeat)throw Error('两次输入的密码不一致，请重新填写');
  if(!runtime.$('#accountLinkConfirm').checked)throw Error('请先确认关联后的登录方式和资料库');
  const payload={password,confirmed:true,...(draft.provider==='chatgpt'?{expectedChatgptId:draft.chatgptCandidate.subject}:{})};
  clearAccountLinkPasswords();accountLinkLock(true);submission=token;submitted=true;
  await runtime.api('/api/account/link-'+draft.provider,{method:'POST',body:JSON.stringify(payload)});if(!current()||submission!==token)return;saved=true;
  await runtime.checkSession();if(!current()||submission!==token)return;
  runtime.$('#accountLink').close();clearAccountLinkDraft();completed=true;
 }catch(error){if(current()){const prefix=saved?'关联已提交，请刷新确认。':'';runtime.notify(prefix+(prefix?' ':'')+error.message,true)}}
 finally{if(current())clearAccountLinkPasswords();if(submitted&&submission===token&&sameSession()){submission=null;accountLinkLock(false)}}
 if(completed&&sameSession()&&!runtime.accountLinkDraft){const verified=await loadAccountLoginMethods();if(!sameSession()||runtime.accountLinkDraft)return;if(verified&&runtime.accountLoginMethods.methods.some(method=>method.provider===draft.provider))accountMethodsMessage('登录方式已关联，可访问当前同一份资料库');else accountMethodsMessage('关联已提交，请刷新查看。',true)}
}

async function handleAccountLinkReturn(){
 if(typeof location==='undefined'||location.hash!=='#link-chatgpt'||!runtime.session.user||runtime.session.expired||!window.openSettingsPanel)return;
 window.openSettingsPanel('account');try{history.replaceState(null,'',location.pathname+location.search)}catch{}
 if(await loadAccountLoginMethods()){if(runtime.accountLoginMethods.currentMethod==='password'&&runtime.accountLoginMethods.chatgptCandidate&&!runtime.accountLoginMethods.methods.some(method=>method.provider==='chatgpt'))openAccountLink('chatgpt');else if(runtime.accountLoginMethods.methods.some(method=>method.provider==='chatgpt'))accountMethodsMessage('ChatGPT 登录方式已关联')}
}
function initAccountLinking(){
 if(!runtime.$('#accountLinkForm'))return;
 runtime.$('#refreshLoginMethods').onclick=()=>{if(!runtime.workspace.busy)loadAccountLoginMethods()};
 document.querySelector('[data-setting="account"]')?.addEventListener('click',()=>loadAccountLoginMethods());
 runtime.$('#openSettings')?.addEventListener('click',()=>loadAccountLoginMethods());
 document.addEventListener('DOMContentLoaded',()=>{if(!runtime.workspace.busy&&!runtime.accountLinkBusy)return handleAccountLinkReturn()});
 window.addEventListener?.('hashchange',()=>{if(!runtime.workspace.busy&&!runtime.accountLinkBusy)handleAccountLinkReturn()});
}
function resetAccount(){submission=null;if(runtime.accountLinkBusy)accountLinkLock(false);runtime.$('#accountLink')?.close();formView.dispose();runtime.accountMethodsRequest++;runtime.accountMethodsLoading=false;runtime.accountLoginMethods=null;clearAccountLinkDraft();renderAccountLoginMethods()}
return {dispose:formView.dispose,resetAccount,accountMethodsMessage,clearAccountLinkPasswords,clearAccountLinkDraft,renderAccountLoginMethods,loadAccountLoginMethods,openAccountLink,accountLinkLock,submitAccountLink,handleAccountLinkReturn,initAccountLinking};
}
