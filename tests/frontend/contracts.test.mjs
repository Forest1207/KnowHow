import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-test-',import.meta.url).pathname);
await build({entryPoints:['ui/components/ConnectionStatus.tsx','ui/core/store.ts','ui/core/feature-loader.ts','ui/components/ModeNavigation.tsx','ui/components/PromptDialog.tsx','ui/features/settings/AccountPanels.tsx','ui/features/settings/ProviderForm.tsx','ui/features/settings/TemplatePanel.tsx','ui/features/research/HistoryPanel.tsx'],outdir:temp,bundle:true,splitting:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const store=await import(pathToFileURL(temp+'/core/store.js'));
const {createFeatureLoader}=await import(pathToFileURL(temp+'/core/feature-loader.js'));
const window=new Window({url:'https://knowhow.test'});
for(const key of ['MutationObserver','document','HTMLElement','HTMLDialogElement','Event','KeyboardEvent','MouseEvent'])globalThis[key]=window[key];
globalThis.window=window;
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
try{
await test('state domains batch notifications without losing updates',async()=>{
 const a=store.createStore({count:0}),b=store.createStore({count:9});let calls=0;a.subscribe(()=>calls++);const before=a.getSnapshot();a.state.count=1;a.state.count=2;await tick();assert.equal(calls,1);assert.equal(before.count,0);assert.equal(a.getSnapshot().count,2);assert.equal(b.state.count,9);
});
await test('task lanes reject duplicates, permit independent work, and release on error',async()=>{
 const wait=deferred();let duplicate=false;const first=store.runTask('providers','testing',()=>wait.promise);await store.runTask('providers','duplicate',async()=>{duplicate=true});assert.equal(duplicate,false);assert.equal(await store.runTask('document','saving',async()=>42),42);wait.resolve();await first;await assert.rejects(store.runTask('providers','testing',async()=>{throw Error('failed')}));assert.deepEqual(store.taskStore.state.active,{});
});
await test('late feature load cannot paint another route or account',async()=>{
 const wait=deferred();let scope='account-a',draws=0;const host=document.createElement('main');document.body.appendChild(host);const loader=createFeatureLoader({research:()=>wait.promise},{},()=>scope);loader.render('research','draw',host);scope='account-b';wait.resolve({createFeature:()=>({draw:()=>draws++})});await tick();assert.equal(draws,0);loader.render('research','draw',host);assert.equal(draws,1);host.remove();
});
await test('feature factory failure is retryable and successful module is cached',async()=>{
 let calls=0;const host=document.createElement('main');document.body.appendChild(host);const loader=createFeatureLoader({library:async()=>({createFeature:()=>{if(++calls===1)throw Error('factory failed');return {draw:el=>{el.textContent='ready'}}}})},{});loader.render('library','draw',host);await tick();assert.ok(host.querySelector('button'));host.querySelector('button').click();await tick();assert.equal(host.textContent,'ready');await loader.load('library');assert.equal(calls,2);host.remove();
});
await test('old feature retries cannot load after scope changes or invalidation',async()=>{
 for(const change of ['scope','invalidate','detach']){
  let scope='one',loads=0;const host=document.createElement('main');document.body.append(host);const loader=createFeatureLoader({page:async()=>{loads++;throw Error('offline')}},{},()=>scope);loader.render('page','draw',host);await tick();const retry=host.querySelector('button');assert.ok(retry);
  if(change==='scope')scope='two';else if(change==='invalidate')loader.invalidate();else host.remove();retry.click();await tick();assert.equal(loads,1);loader.invalidate();host.remove();
 }
});
await test('feature render failures show a React retry without reloading a cached factory',async()=>{
 let loads=0,draws=0;const host=document.createElement('main');document.body.append(host);const loader=createFeatureLoader({page:async()=>{loads++;return {createFeature:()=>({draw:node=>{if(++draws===1)throw Error('draw failed');node.textContent='ready'}})}}},{});
 loader.render('page','draw',host);await tick();assert.match(host.textContent,/页面暂时无法加载/);assert.equal(host.querySelector('[role=status]').getAttribute('aria-live'),'polite');host.querySelector('button').click();await tick();assert.equal(host.textContent,'ready');assert.equal(loads,1);assert.equal(draws,2);loader.invalidate();host.remove();
});
await test('invalidating a pending feature releases its status and prevents late painting',async()=>{
 const wait=deferred();let draws=0;const host=document.createElement('main');document.body.append(host);const loader=createFeatureLoader({page:()=>wait.promise},{});loader.render('page','draw',host);await tick();const status=host.firstElementChild;loader.invalidate();assert.equal(status.childElementCount,0);assert.equal(status.isConnected,false);wait.resolve({createFeature:()=>({draw:()=>draws++})});await tick();assert.equal(draws,0);assert.equal(host.childElementCount,0);host.remove();
});
await test('connection error uses live React callbacks and releases replaced panels',async()=>{
 const {renderConnectionError}=await import(pathToFileURL(temp+'/components/ConnectionStatus.js'));const host=document.createElement('section');document.body.append(host);let old=0,next=0;
 renderConnectionError(host,()=>old++);await tick();assert.equal(host.querySelector('h2').textContent,'暂时无法打开云端资料库');const button=host.querySelector('button');button.click();assert.equal(old,1);
 renderConnectionError(host,()=>next++);await tick();assert.equal(host.querySelector('button'),button);button.click();assert.equal(old,1);assert.equal(next,1);host.remove();button.click();assert.equal(next,1);await tick();assert.equal(host.childElementCount,0);
});
await test('React navigation retains button identity and supports keyboard selection',async()=>{
 const {mountNavigation}=await import(pathToFileURL(temp+'/components/ModeNavigation.js'));const host=document.createElement('nav');document.body.appendChild(host);const modes={organize:{label:'资料',views:['library']},research:{label:'研究',views:['research']}};const props={modes,icons:{organize:'',research:''},onNavigate:key=>{store.route.view=modes[key].views[0]}};mountNavigation(host,props);await tick();const first=host.firstElementChild;first.focus();first.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));await tick();assert.equal(host.children[1].getAttribute('aria-selected'),'true');assert.equal(document.activeElement,host.children[1]);mountNavigation(host,props);await tick();assert.equal(host.firstElementChild,first);host.remove();
});
await test('prompt cancels when account changes',async()=>{
 const {promptDialog}=await import(pathToFileURL(temp+'/components/PromptDialog.js'));const pending=promptDialog({title:'重命名',value:'研究'});await tick();assert.ok(document.querySelector('dialog'));store.session.epoch++;await tick();assert.equal(await pending,null);await tick();assert.equal(document.querySelector('dialog'),null);
});
await test('prompt opened before an account change cancels even before its first commit',async()=>{
 const {promptDialog}=await import(pathToFileURL(temp+'/components/PromptDialog.js'));const pending=promptDialog({title:'Before commit'});store.session.epoch++;await tick();assert.equal(await pending,null);await tick();assert.equal(document.querySelector('dialog.workbench-dialog'),null);
});
await test('prompt rejects same-tick submit after session changes before notification',async()=>{
 const {promptDialog}=await import(pathToFileURL(temp+'/components/PromptDialog.js'));const pending=promptDialog({title:'Submit'});await tick();const dialog=document.querySelector('dialog.workbench-dialog');assert.equal(dialog.open,true);store.session.epoch++;dialog.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));assert.equal(await pending,null);await tick();
});
await test('prompt leaves the modal layer before resolving its result',async()=>{
 const {promptDialog}=await import(pathToFileURL(temp+'/components/PromptDialog.js'));
 const pending=promptDialog({title:'继续操作',confirmLabel:'继续'});await tick();
 const dialog=document.querySelector('dialog.workbench-dialog');assert.equal(dialog.open,true);
 dialog.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(await pending,'confirmed');assert.equal(dialog.open,false);await tick();
});
await test('API discards responses from previous account and preserves conflict metadata',async()=>{
 const {createApiClient}=await import('../../ui/core/api.js');globalThis.File=window.File;const session={user:{id:'a'},epoch:1,expired:false};const host={session,sessionRequestCurrent:(epoch,owner)=>epoch===session.epoch&&owner===session.user.id,expireSession:()=>{session.expired=true}};const {api}=createApiClient(host);const wait=deferred();globalThis.fetch=()=>wait.promise;const pending=api('/api/research/conversations');session.epoch++;wait.resolve(new Response('{}'));await assert.rejects(pending,/登录/);globalThis.fetch=async()=>new Response(JSON.stringify({code:'revision_conflict'}),{status:409});await assert.rejects(api('/api/state'),error=>error.status===409&&error.code==='revision_conflict');globalThis.fetch=async()=>new Response('{}',{status:401});await assert.rejects(api('/api/session'));assert.equal(session.expired,true);
});
await test('React account and invitation panels reflect actions and busy state',async()=>{
 const {mountAccountMethods,mountInvitations}=await import(pathToFileURL(temp+'/features/settings/AccountPanels.js'));
 const account=document.createElement('div'),invites=document.createElement('div');document.body.append(account,invites);let chosen='';
 const data={methods:[{provider:'chatgpt',email:'test@example.test'}],currentMethod:'chatgpt',chatgptCandidate:null,chatgptSignInPath:'/signin-with-chatgpt?return_to=%2F%23link-chatgpt'};
 mountAccountMethods(account,{data,loading:false,busy:false,onLink:provider=>{chosen=provider},canNavigate:()=>true});await tick();assert.equal(account.querySelectorAll('.account-login-method').length,2);account.querySelector('button').click();assert.equal(chosen,'password');
 const invitation={id:'test-invite',email:'invite@example.test',expiresAt:'2099-01-01'};const props={invitations:[invitation],busy:true,status:()=> '待接受',formatTime:value=>value,onRevoke:()=>{chosen='revoked'}};
 mountInvitations(invites,props);await tick();assert.equal(invites.querySelector('button').disabled,true);const button=invites.querySelector('button');mountInvitations(invites,{...props,busy:false});await tick();assert.equal(invites.querySelector('button'),button);button.click();assert.equal(chosen,'revoked');account.remove();invites.remove();
});
await test('notification timeout and dismissal never hide a newer notification',async()=>{
 const {createFeedback}=await import('../../ui/components/feedback.js');const notice=document.createElement('div'),error=document.createElement('div');notice.id='notice';error.id='error';document.body.append(notice,error);const scheduled=[];const feedback=createFeedback({document,setTimer:fn=>{scheduled.push(fn);return scheduled.length},clearTimer:()=>{}});
 feedback.notify('first');feedback.notify('second',true);scheduled[0]();assert.equal(error.hidden,false);assert.ok(error.textContent.includes('second'));error.querySelector('button').click();assert.equal(error.hidden,true);feedback.dispose();notice.remove();error.remove();
});
await test('provider form mounts once and preserves native input state',async()=>{
 const {mountProviderForm}=await import(pathToFileURL(temp+'/features/settings/ProviderForm.js'));const host=document.createElement('form');document.body.appendChild(host);mountProviderForm(host);const input=host.querySelector('#providerName');input.value='draft';mountProviderForm(host);assert.equal(host.querySelector('#providerName'),input);assert.equal(input.value,'draft');assert.equal(host.querySelector('#providerKey').type,'password');assert.equal(host.querySelector('#providerKey').autocomplete,'new-password');assert.equal(host.querySelector('#providerBaseUrl').type,'url');host.remove();
});
await test('template panel renders fixed rules as text and updates loading state',async()=>{
 const {mountTemplatePanel}=await import(pathToFileURL(temp+'/features/settings/TemplatePanel.js'));const host=document.createElement('section');document.body.appendChild(host);let viewed=false;const props={title:'提示词',loading:true,available:true,rules:{system:'<script>untrusted</script>',schema:'schema',transport:'transport',dataScope:'scope'},onView:()=>{viewed=true},onReload:()=>{}};mountTemplatePanel(host,props);await tick();assert.ok(host.querySelector('[role=status]'));mountTemplatePanel(host,{...props,loading:false});await tick();assert.equal(host.querySelector('script'),null);assert.ok(host.querySelector('pre').textContent.includes('<script>'));host.querySelector('button').click();assert.equal(viewed,true);host.remove();
});
await test('research history updates retain search focus and row identity',async()=>{
 const {mountHistoryPanel}=await import(pathToFileURL(temp+'/features/research/HistoryPanel.js'));const host=document.createElement('section');document.body.appendChild(host);let opened='';const props={rows:[{id:'chat-1',title:'Research'}],selectedId:'chat-1',query:'retained query',project:'',topics:[],navigationBlocked:false,loading:false,pending:false,hasMore:false,icon:'',onNew(){},onRefresh(){},onQuery(){},onProject(){},onOpen:id=>{opened=id},onHit(){},onMore(){}};
 mountHistoryPanel(host,props);await tick();const input=host.querySelector('input'),row=host.querySelector('.research-history-item');input.focus();input.setSelectionRange(2,5);mountHistoryPanel(host,{...props,rows:[...props.rows,{id:'chat-2',title:'New result'}]});await tick();assert.equal(host.querySelector('input'),input);assert.equal(document.activeElement,input);assert.equal(input.selectionStart,2);assert.equal(host.querySelector('.research-history-item'),row);row.click();assert.equal(opened,'chat-1');host.remove();
});
}finally{await window.happyDOM.close();await rm(temp,{recursive:true,force:true})}
