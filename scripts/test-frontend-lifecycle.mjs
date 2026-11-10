import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';

const source=await readFile(process.env.UI_APP_SOURCE||new URL('../ui/app.js',import.meta.url),'utf8');
const ast=parse(source,{ecmaVersion:'latest',sourceType:'script'});
const clone=value=>JSON.parse(JSON.stringify(value));
const noop=()=>{};
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
function harness(names,values={}){
 const timers=new Map(),messages=[];let timerId=0;
 const context=vm.createContext({clone,Date,URL,File:class File{},sessionUser:{id:'owner'},sessionExpired:false,sessionEpoch:0,busy:false,
  $:()=>null,lock(value){context.busy=value},render:noop,notify:(...args)=>messages.push(args),
  setTimeout(callback){timers.set(++timerId,callback);return timerId},clearTimeout:id=>timers.delete(id),
  ...values});
 vm.runInContext(ast.body.filter(node=>node.type==='FunctionDeclaration'&&names.includes(node.id.name)).map(node=>source.slice(node.start,node.end)).join('\n'),context);
 return {context,timers,messages};
}
function workspace(body='base'){return {items:[],topics:[],edges:[],collections:[],subscriptions:[],runs:[],notes:[{id:'a',body,createdAt:'1',updatedAt:'1'},{id:'b',body:'second',createdAt:'1',updatedAt:'1'}]}}
function noteHarness(){
 const pendingRequests=[],state=workspace(),draft={id:'a',owner:'owner',base:clone(state.notes[0]),body:'sent',blocks:['sent'],dirty:true,generation:1,error:'',isNew:false};
 const result=harness(['noteChanged','saveNote','flushNote','switchNote','refreshNoteConflict'],{state,revision:1,noteDraft:draft,noteTimer:null,noteSaving:false,
  view:'notes',noteSource:false,noteJoin:blocks=>blocks.join('\n\n'),noteTitle:body=>body,noteStatus:noop,drawNoteItems:noop,drawNoteOutline:noop,renderNoteList:noop,
  window:{closeMobileSidebar:noop},openNoteDraft(note){result.context.noteDraft={...clone(note),base:clone(note),owner:'owner',dirty:false,error:''}},
  api:async(path,options)=>{const request=deferred();pendingRequests.push(request);result.requests.push({path,options});return request.promise}});
 result.requests=[];
 result.complete=(index=0)=>{const payload=JSON.parse(result.requests[index].options.body);pendingRequests[index].resolve({state:payload.state,revision:payload.revision+1})};
 return result;
}

test('note switching retains input typed while the previous body is saving',async()=>{
 const h=noteHarness(),c=h.context,draft=c.noteDraft,pending=c.switchNote('b');
 draft.blocks=['newer'];c.noteChanged();h.complete();await pending;
 assert.equal(c.noteDraft,draft);assert.equal(draft.body,'newer');assert.equal(draft.dirty,true);assert.equal(c.state.notes[0].body,'sent');
 assert.equal(h.timers.size,1);
 const [id,callback]=[...h.timers][0];h.timers.delete(id);const autosave=callback();h.complete(1);await autosave;
 assert.equal(c.state.notes[0].body,'newer');assert.equal(draft.dirty,false);assert.equal(c.revision,3);assert.equal(h.timers.size,0);
 await c.switchNote('b');assert.equal(c.noteDraft.id,'b');
});
test('typing back to the old note body during save remains dirty against the acknowledged body',async()=>{
 const h=noteHarness(),c=h.context,draft=c.noteDraft,pending=c.saveNote();
 draft.blocks=['base'];c.noteChanged();assert.equal(draft.dirty,false);
 h.complete();await pending;
 assert.equal(draft.base.body,'sent');assert.equal(draft.body,'base');assert.equal(draft.dirty,true);assert.equal(h.timers.size,1);
});
test('repeated note edits that match the saved body do not schedule redundant autosaves',async()=>{
 const h=noteHarness(),c=h.context,draft=c.noteDraft,pending=c.saveNote();
 draft.blocks=['newer'];c.noteChanged();draft.blocks=['sent'];c.noteChanged();h.complete();await pending;
 assert.equal(draft.dirty,false);assert.equal(draft.base.body,'sent');assert.equal(h.timers.size,0);
});
test('note switching still proceeds after a completed save without newer edits',async()=>{
 const h=noteHarness(),c=h.context,pending=c.switchNote('b');h.complete();await pending;
 assert.equal(c.noteDraft.id,'b');assert.equal(c.state.notes[0].body,'sent');assert.equal(h.requests.length,1);
});
test('note navigation cannot replace a draft after its account expires during save',async()=>{
 const h=noteHarness(),c=h.context,draft=c.noteDraft,pending=c.switchNote('b');
 c.sessionExpired=true;h.complete();await pending;
 assert.equal(c.noteDraft,draft);assert.equal(c.state.notes[0].body,'base');assert.equal(draft.dirty,true);assert.equal(h.timers.size,0);
});
test('autosave completion does not undo newer mode or item navigation',async()=>{
 const h=noteHarness(),c=h.context,pending=c.saveNote();c.view='library';c.selected='different';h.complete();await pending;
 assert.equal(c.view,'library');assert.equal(c.selected,'different');assert.equal(c.state.notes[0].body,'sent');
});

function historyHarness(){
 let saved=workspace();const writes=[];
 const h=harness(['mutate','verifyLibraryMutation','undoLibraryChange','redoLibraryChange'],{state:clone(saved),revision:1,
  libraryUndoStack:[],libraryRedoStack:[],libraryUndoBusy:false,
  api:async(path,options)=>{assert.equal(path,'/api/state');if(options?.method==='PUT'){const payload=JSON.parse(options.body);assert.equal(payload.revision,h.context.revision);saved=payload.state;writes.push(clone(saved));return {state:clone(saved),revision:h.context.revision+1}}return {state:clone(saved),revision:h.context.revision+1}}});
 return {...h,writes};
}
test('undo, redo, and undo retain the full revision chain',async()=>{
 const {context:c,writes}=historyHarness();
 assert.equal(await c.mutate(workspace('changed')),true);assert.equal(await c.undoLibraryChange(),true);assert.equal(c.state.notes[0].body,'base');
 assert.equal(await c.redoLibraryChange(),true);assert.equal(c.state.notes[0].body,'changed');
 assert.equal(await c.undoLibraryChange(),true);assert.equal(c.state.notes[0].body,'base');assert.equal(writes.length,4);
});
test('multiple undo and redo operations keep adjacent entries usable',async()=>{
 const {context:c}=historyHarness();
 await c.mutate(workspace('first'));await c.mutate(workspace('second'));
 for(const [operation,body] of [['undoLibraryChange','first'],['undoLibraryChange','base'],['redoLibraryChange','first'],['redoLibraryChange','second'],['undoLibraryChange','first'],['undoLibraryChange','base']]){
  assert.equal(await c[operation](),true);assert.equal(c.state.notes[0].body,body);
 }
});
test('redo cannot overwrite a later autosave or other non-history workspace update',async()=>{
 const {context:c,writes}=historyHarness();await c.mutate(workspace('changed'));await c.undoLibraryChange();
 c.state=workspace('later autosave');c.revision++;
 assert.equal(await c.redoLibraryChange(),false);assert.equal(c.state.notes[0].body,'later autosave');assert.equal(writes.length,2);assert.equal(c.libraryRedoStack.length,0);
});
test('redo from another owner remains blocked with its existing feedback',async()=>{
 const {context:c,messages}=historyHarness();await c.mutate(workspace('changed'));await c.undoLibraryChange();c.sessionUser={id:'other'};
 assert.equal(await c.redoLibraryChange(),false);assert.equal(messages.at(-1)[0],'账号已变化，重做记录已清除');
});

function apiHarness(fetch){return harness(['api','sessionRequestCurrent','expireSession','checkSession'],{fetch,noteTimer:null,
 clearWebReader:noop,closeAttachmentPreview:noop,closeCollectionMenu:noop,closeMacFilePicker:noop,resetResearch:noop,clearPendingInvite:noop})}
const response=(data,status=200)=>({status,ok:status>=200&&status<300,json:async()=>data});
test('an old request cannot apply success after session expiry',async()=>{
 const request=deferred(),{context:c}=apiHarness(()=>request.promise),pending=c.api('/api/state');c.expireSession();request.resolve(response({state:workspace(),revision:2}));
 await assert.rejects(pending,/登录已失效/);
});
test('session changes while JSON is being read also invalidate the response',async()=>{
 const body=deferred(),{context:c}=apiHarness(async()=>({status:200,ok:true,json:()=>body.promise})),pending=c.api('/api/state');
 await Promise.resolve();c.expireSession();body.resolve({state:workspace(),revision:2});await assert.rejects(pending,/登录已失效/);
});
test('a late pre-expiry session check cannot reactivate an invalid session',async()=>{
 const request=deferred(),{context:c}=apiHarness(()=>request.promise),pending=c.checkSession();c.expireSession();request.resolve(response({user:{id:'owner'}}));
 await assert.rejects(pending,/登录已失效/);assert.equal(c.sessionExpired,true);
});
test('a late old-account response is not accepted under a different owner',async()=>{
 const request=deferred(),{context:c}=apiHarness(()=>request.promise),pending=c.api('/api/state');c.sessionUser={id:'other'};request.resolve(response({state:workspace(),revision:2}));
 await assert.rejects(pending,/登录已失效/);
});
test('session can be rechecked after expiry but old requests stay invalid',async()=>{
 const old=deferred();let calls=0;
 const {context:c}=apiHarness(async()=>++calls===1?old.promise:response({user:{id:'owner'}}));
 const pending=c.api('/api/state');c.expireSession();await c.checkSession();assert.equal(c.sessionExpired,false);
 old.resolve(response({state:workspace(),revision:2}));await assert.rejects(pending,/登录已失效/);
});
test('a late authentication failure cannot invalidate a subsequently rechecked session',async()=>{
 const old=deferred();let calls=0;
 const {context:c}=apiHarness(async()=>++calls===1?old.promise:response({user:{id:'owner'}}));
 const pending=c.api('/api/state');c.expireSession();await c.checkSession();const epoch=c.sessionEpoch;
 old.resolve(response({},401));await assert.rejects(pending,/登录已失效/);assert.equal(c.sessionExpired,false);assert.equal(c.sessionEpoch,epoch);
});
test('normal API headers and state conflict semantics remain unchanged',async()=>{
 let options;const {context:c}=apiHarness(async(path,value)=>{options=value;return response({},409)});
 await assert.rejects(c.api('/api/state',{method:'PUT',body:'{}'}),error=>error.status===409&&error.message==='云端数据已被其他页面更新。请刷新后重试；本次改动未保存。');
 assert.equal(options.headers['X-PKM-User'],'owner');assert.equal(options.headers['Content-Type'],'application/json');assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'manual');
});
test('research network failures retain their uncertain-outcome semantics',async()=>{
 const {context:c}=apiHarness(async()=>{throw Error('offline')});
 await assert.rejects(c.api('/api/research/chat'),error=>error.uncertain===true&&error.message==='本轮请求结果尚未确认，可能已产生费用。请先恢复对话，不要重复发送。');
});
