import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';

// Synthetic DOM-contract tests only. No network, real credentials, or production changes.
const html=readFileSync('ui/index.html','utf8');
const source=readFileSync('ui/app.js','utf8').replace(/init\(\);\s*$/,'');
class Element{
 constructor(tag='div',attrs=''){this.tagName=tag;this.children=[];this.attrs={};this.value='';this.hidden=/\bhidden\b/.test(attrs);this.disabled=false;this.checked=false;this.className='';this.dataset={};this.events={};this._text='';this.classList={remove(){},toggle(){return true}};this.readOnly=/\breadonly\b/.test(attrs);this.type=attrs.match(/\btype="([^"]+)"/)?.[1]||'';this.href=attrs.match(/\bhref="([^"]+)"/)?.[1]||'';this.id=attrs.match(/\bid="([^"]+)"/)?.[1]||''}
 set textContent(value){this._text=String(value);this.children=[]}get textContent(){return this._text+this.children.map(child=>child.textContent||'').join('')}
 append(...children){this.children.push(...children)}prepend(...children){this.children.unshift(...children)}replaceChildren(...children){this._text='';this.children=children}setAttribute(key,value){this.attrs[key]=String(value)}add(child){this.append(child)}
 addEventListener(name,fn){(this.events[name]||=[]).push(fn)}async dispatch(name,event={}){for(const fn of this.events[name]||[])await fn(event)}showModal(){this.open=true}close(){this.open=false;this.dispatch('close')}focus(){this.focused=true}click(){return this.onclick?.({preventDefault(){}})}remove(){}scrollIntoView(){}
}
const response=(data,status=200)=>({status,ok:status>=200&&status<300,type:'basic',json:async()=>data});
const baseMethods=(method='chatgpt',overrides={})=>({methods:[{provider:method,email:'member@example.test'}],currentMethod:method,email:'member@example.test',passwordAccountExists:false,chatgptCandidate:null,chatgptSignInPath:'/signin-with-chatgpt?return_to=%2F%23link-chatgpt',...overrides});
function fixture({method='chatgpt',methods=baseMethods(method),handler,href='https://atlas.example/'}={}){
 const roots=new Map([...html.matchAll(/<(\w+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)].map(([,tag,attrs,id])=>[id,new Element(tag,attrs)]));
 const accountTab=new Element('button'),calls=[],storageWrites=[],openedPanels=[],windowEvents={},documentEvents={};let storedMethods=methods;
 function walk(node){return[node,...node.children.flatMap(child=>child instanceof Element?walk(child):[])]}const all=()=>[...roots.values()].flatMap(walk);
 const location=new URL(href),history={replaceState(_a,_b,path){location.href=new URL(path,location).href}};
 const document={body:new Element('body'),documentElement:{dataset:{}},createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),addEventListener(name,fn){documentEvents[name]=fn},querySelector(selector){if(selector.startsWith('#'))return roots.get(selector.slice(1))||all().find(node=>node.id===selector.slice(1));if(selector==='[data-setting="account"]')return accountTab;if(selector==='dialog[open]')return all().find(node=>node.tagName==='dialog'&&node.open);return null},querySelectorAll(selector){if(selector==='#accountLink input,#accountLink button')return [...roots].filter(([id,node])=>/accountLink|submitAccountLink|closeAccountLink|cancelAccountLink/i.test(id)&&['input','button'].includes(node.tagName)).map(([,node])=>node);if(selector.startsWith('button,'))return all().filter(node=>node.tagName==='button');return[]}};
 const context=vm.createContext({document,URL,URLSearchParams,location,history,console,crypto:webcrypto,File:class{},Option:class extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value}},matchMedia:()=>({matches:false}),setTimeout,Blob,
  window:{top:{location:{}},openSettingsPanel(panel){openedPanels.push(panel);roots.get('settings').showModal()},addEventListener(name,fn){windowEvents[name]=fn}},
  localStorage:{getItem:()=>null,setItem:(...args)=>storageWrites.push(args)},sessionStorage:{removeItem(){},setItem:(...args)=>storageWrites.push(args)},
  fetch:async(path,options={})=>{const call={path,options,body:options.body?JSON.parse(options.body):undefined};calls.push(call);if(handler){const handled=await handler(call,{roots,methods:storedMethods});if(handled)return handled}if(path==='/api/account/login-methods')return response(storedMethods);if(path==='/api/session')return response({user:{id:'member-1',email:'member@example.test',displayName:'Member',role:'member',method}});if(path==='/api/state')return response({state:{items:[],collections:[],topics:[],edges:[],subscriptions:[]},revision:0});if(path.startsWith('/api/account/link-')){const provider=path.endsWith('chatgpt')?'chatgpt':'password';storedMethods={...storedMethods,methods:[...storedMethods.methods,{provider,email:provider==='chatgpt'?storedMethods.chatgptCandidate.email:storedMethods.email}]};return response({ok:true})}throw Error('Unexpected request: '+path)},
 });
 vm.runInContext(source,context);const run=code=>vm.runInContext(code,context);run(`sessionUser={id:'member-1',email:'member@example.test',displayName:'Member',role:'member',method:${JSON.stringify(method)}};state={items:[],collections:[],topics:[],edges:[],subscriptions:[]};revision=0;`);
 return{run,roots,node:id=>roots.get(id),all,calls,storageWrites,openedPanels,windowEvents,documentEvents,accountTab,location};
}
async function open(f,provider='password'){await f.run('loadAccountLoginMethods()');f.run(`openAccountLink(${JSON.stringify(provider)})`)}
function fill(f,{password='synthetic-password-123',repeat=password,confirmed=true}={}){f.node('accountLinkPassword').value=password;f.node('accountLinkRepeat').value=repeat;f.node('accountLinkConfirm').checked=confirmed}
const submit=f=>f.run('submitAccountLink({preventDefault(){}})');

test('account settings list linked methods and only offer the missing entry point',async()=>{
 const f=fixture();await f.run('loadAccountLoginMethods()');assert.match(f.node('loginMethodsContent').textContent,/ChatGPT.*已关联.*邮箱和密码.*未关联.*添加邮箱和密码/);assert.equal(f.calls[0].options.cache,'no-store');assert.equal(f.calls[0].options.credentials,'same-origin');assert.equal(f.calls[0].options.headers['X-PKM-User'],'member-1');
 const linked=fixture({methods:baseMethods('chatgpt',{methods:[{provider:'chatgpt',email:'member@example.test'},{provider:'password',email:'member@example.test'}]})});await linked.run('loadAccountLoginMethods()');assert.doesNotMatch(linked.node('loginMethodsContent').textContent,/添加邮箱和密码|关联 ChatGPT/);
});
test('a new password is for the fixed trusted email and makes same-library effects explicit',async()=>{
 const f=fixture();await open(f);assert.equal(f.node('accountLink').open,true);assert.equal(f.node('accountLinkEmail').value,'member@example.test');assert.equal(f.node('accountLinkEmail').readOnly,true);assert.equal(f.node('accountLinkPassword').minLength,12);assert.equal(f.node('accountLinkRepeat').required,true);assert.equal(f.node('accountLinkRepeatField').hidden,false);assert.equal(f.node('accountLinkCandidate').hidden,true);assert.match(f.node('accountLinkConfirmText').textContent,/同一份资料库/);assert.match(html,/不会合并两份资料库/);assert.equal(f.node('accountLinkConfirm').checked,false);
});
test('consent, new-password length, and matching confirmation are independently required and clear secrets',async()=>{
 for(const values of [{confirmed:false},{password:'short'},{repeat:'does-not-match'},{password:'x'.repeat(129)}]){const f=fixture();await open(f);fill(f,values);await submit(f);assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);assert.equal(f.node('error').hidden,false);assert.equal(f.node('accountLinkPassword').value,'');assert.equal(f.node('accountLinkRepeat').value,'');assert.equal(f.node('accountLinkConfirm').checked,false)}
});
test('password linking posts no client-controlled email, clears secrets before fetch, then verifies identity and methods',async()=>{
 const f=fixture({handler:call=>{if(call.path==='/api/account/link-password'){assert.equal(f.node('accountLinkPassword').value,'');assert.equal(f.node('accountLinkRepeat').value,'');assert.equal(f.node('accountLinkConfirm').checked,false)}}});await open(f);f.node('accountLinkEmail').value='tampered@example.test';fill(f);await submit(f);
 assert.deepEqual(f.calls.map(call=>call.path),['/api/account/login-methods','/api/account/link-password','/api/session','/api/account/login-methods']);assert.deepEqual(f.calls[1].body,{password:'synthetic-password-123',confirmed:true});assert.equal(f.calls[1].options.headers['X-PKM-User'],'member-1');assert.equal(f.node('accountLink').open,false);assert.match(f.node('notice').textContent,/已关联/);assert.equal(f.run('sessionUser.id'),'member-1');assert.equal(f.storageWrites.length,0);
});
test('an existing password account asks for proof rather than changing its password',async()=>{
 const f=fixture({methods:baseMethods('chatgpt',{passwordAccountExists:true})});await open(f);assert.match(f.node('accountLinkIntro').textContent,/现有密码.*不会修改原密码/);assert.equal(f.node('accountLinkPassword').minLength,1);assert.equal(f.node('accountLinkPassword').autocomplete,'current-password');fill(f,{password:'older-pw'});await submit(f);assert.equal(f.calls[1].body.password,'older-pw');
});
test('invalid-password failures are retryable and do not expire the signed-in member',async()=>{
 const f=fixture({handler:call=>call.path==='/api/account/link-password'?response({code:'invalid_password',error:'现有密码不正确'},403):undefined});await open(f);fill(f);await submit(f);assert.equal(f.run('sessionExpired'),false);assert.equal(f.node('accountLink').open,true);assert.equal(f.node('error').textContent,'现有密码不正确');assert.equal(f.node('accountLinkPassword').value,'');assert.equal(f.node('accountLinkRepeat').value,'');assert.equal(f.node('accountLinkConfirm').checked,false);assert.equal(f.node('submitAccountLink').disabled,false);
});
test('another member library conflict is not misreported as a data-revision conflict',async()=>{
 const f=fixture({handler:call=>call.path==='/api/account/link-password'?response({code:'identity_already_linked',error:'此登录方式已关联其他账户，不能合并资料库'},409):undefined});await open(f);fill(f);await submit(f);assert.match(f.node('error').textContent,/已关联其他账户/);assert.doesNotMatch(f.node('error').textContent,/云端数据已被其他页面更新/);assert.equal(f.run('sessionExpired'),false);
});
test('ChatGPT entry is a normal top-level anchor and never clears the existing password cookie',async()=>{
 const f=fixture({method:'password'});await f.run('loadAccountLoginMethods()');const anchor=f.all().find(node=>node.id==='linkChatgptSignIn');assert.equal(anchor.tagName,'a');assert.equal(anchor.href,'/signin-with-chatgpt?return_to=%2F%23link-chatgpt');assert.equal(anchor.target,'_top');let prevented=false;anchor.onclick({preventDefault(){prevented=true}});assert.equal(prevented,false);assert.deepEqual(f.calls.map(call=>call.path),['/api/account/login-methods']);assert.equal(f.storageWrites.length,0);
});
test('the hash return opens account settings and shows the exact candidate in a separate explicit consent form',async()=>{
 const candidate={subject:'chatgpt-candidate-7',email:'different@example.test'};const f=fixture({method:'password',methods:baseMethods('password',{chatgptCandidate:candidate}),href:'https://atlas.example/#link-chatgpt'});await f.run('handleAccountLinkReturn()');assert.deepEqual(f.openedPanels,['account']);assert.equal(f.location.hash,'');assert.equal(f.node('accountLink').open,true);assert.equal(f.node('accountLinkEmail').value,'member@example.test');assert.equal(f.node('accountLinkCandidateEmail').textContent,'different@example.test');assert.equal(f.node('accountLinkCandidate').hidden,false);assert.equal(f.node('accountLinkRepeatField').hidden,true);assert.equal(f.node('accountLinkRepeat').required,false);assert.equal(f.node('accountLinkPassword').autocomplete,'current-password');assert.equal(f.node('accountLinkConfirm').checked,false);assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);assert.equal(f.run('accountLinkDraft.chatgptCandidate.subject'),'chatgpt-candidate-7');
});
test('ChatGPT linking requires proof and confirmation and pins the candidate subject without same-email auto merge',async()=>{
 const f=fixture({method:'password',methods:baseMethods('password',{chatgptCandidate:{subject:'candidate-subject',email:'member@example.test'}})});await open(f,'chatgpt');assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);fill(f,{confirmed:false});await submit(f);assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);fill(f);await submit(f);assert.deepEqual(f.calls[1].body,{password:'synthetic-password-123',confirmed:true,expectedChatgptId:'candidate-subject'});assert.equal(f.calls[1].path,'/api/account/link-chatgpt');assert.equal(f.node('accountLinkCandidateEmail').textContent,'');assert.equal(f.storageWrites.length,0);
});
test('returned hash without a candidate offers sign-in and cannot submit a link',async()=>{
 const f=fixture({method:'password',href:'https://atlas.example/#link-chatgpt'});await f.run('handleAccountLinkReturn()');assert.equal(f.node('accountLink').open,undefined);assert.ok(f.all().find(node=>node.id==='linkChatgptSignIn'));f.run("openAccountLink('chatgpt')");fill(f);await submit(f);assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);
});
test('close, cancel, pagehide, and password edits clear secrets or reset informed consent',async()=>{
 for(const action of ['close','cancel','escape','pagehide']){const f=fixture();await open(f);fill(f);if(action==='close')f.node('closeAccountLink').click();if(action==='cancel')f.node('cancelAccountLink').click();if(action==='escape')await f.node('accountLink').dispatch('cancel',{preventDefault(){}});if(action==='pagehide')f.windowEvents.pagehide();assert.equal(f.node('accountLinkPassword').value,'');assert.equal(f.node('accountLinkRepeat').value,'');assert.equal(f.node('accountLinkConfirm').checked,false)}
 const f=fixture();await open(f);fill(f);f.node('accountLinkPassword').oninput();assert.equal(f.node('accountLinkConfirm').checked,false);
});
test('session identity changes after linking fail closed and never claim success',async()=>{
 const f=fixture({handler:call=>call.path==='/api/session'?response({user:{id:'other-member',email:'other@example.test',method:'password'}}):undefined});await open(f);fill(f);await submit(f);assert.equal(f.run('sessionExpired'),true);assert.equal(f.run('sessionUser.id'),'member-1');assert.match(f.node('error').textContent,/尚未核实登录状态.*登录账号已变化/);assert.equal(f.node('accountLinkPassword').value,'');assert.doesNotMatch(f.node('loginMethodsMessage').textContent,/登录方式已关联/);
});
test('session-expired responses still stop linking, while unexpected or external sign-in metadata fails closed',async()=>{
 const f=fixture({handler:call=>call.path==='/api/account/link-password'?response({},401):undefined});await open(f);fill(f);await submit(f);assert.equal(f.run('sessionExpired'),true);assert.equal(f.node('accountLinkPassword').value,'');
 const external=fixture({method:'password',methods:baseMethods('password',{chatgptSignInPath:'https://attacker.example/'})});assert.equal(await external.run('loadAccountLoginMethods()'),false);assert.equal(external.run('accountLoginMethods'),null);assert.match(external.node('error').textContent,/响应不完整/);assert.ok(!external.all().find(node=>node.id==='linkChatgptSignIn'));
});
test('load failures are recoverable by refresh, and normal settings events request current methods',async()=>{
 let fail=true;const f=fixture({handler:call=>call.path==='/api/account/login-methods'&&fail?response({error:'暂时无法读取'},503):undefined});assert.equal(await f.run('loadAccountLoginMethods()'),false);assert.equal(f.node('refreshLoginMethods').disabled,false);fail=false;await f.accountTab.dispatch('click');assert.match(f.node('loginMethodsContent').textContent,/添加邮箱和密码/);assert.equal(f.node('loginMethodsMessage').hidden,true);
});


test('the explicit hash return retries after the settings script becomes available without linking automatically',async()=>{
 const f=fixture({method:'password',methods:baseMethods('password',{chatgptCandidate:{subject:'candidate-id',email:'member@example.test'}}),href:'https://atlas.example/#link-chatgpt'});
 f.run('globalThis.savedSettingsOpener=window.openSettingsPanel;window.openSettingsPanel=undefined');await f.run('handleAccountLinkReturn()');assert.equal(f.location.hash,'#link-chatgpt');assert.deepEqual(f.openedPanels,[]);
 f.run('window.openSettingsPanel=savedSettingsOpener');await f.documentEvents.DOMContentLoaded();assert.deepEqual(f.openedPanels,['account']);assert.equal(f.node('accountLink').open,true);assert.equal(f.node('accountLinkConfirm').checked,false);assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);
 const ordinary=fixture({method:'password'});await ordinary.documentEvents.DOMContentLoaded();assert.deepEqual(ordinary.openedPanels,[]);assert.equal(ordinary.calls.length,0);
});
