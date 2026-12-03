import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAttachmentParentEditor} from '../../ui/features/library/attachment-parent.js';
function fixture(){
 let handler,generation=0,closed=0;const calls=[],fields=[];
 const source={id:'source',title:'Source'},target={id:'target',title:'Target'};
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{revision:3},liveItems:()=>[source,target],
  openLibraryEditor:(title,submit)=>{generation++;handler=submit},editorGuard:()=>{const own=generation;return()=>own===generation},
  selectField:(...args)=>{fields.push(args);return {parentElement:{classList:{add(){}}}}},
  moveLibraryAttachment:async(...args)=>{calls.push(args);return true},$:()=>({close:()=>closed++})};
 const open=createAttachmentParentEditor(host);return {host,fields,calls,get closed(){return closed},open:()=>open(source,{id:'file'}),submit:()=>handler(new Map([['itemId','target']]))};
}
await test('attachment parent picker excludes the current item and submits the selected target',async()=>{
 const f=fixture();f.open();assert.deepEqual(f.fields,[['itemId','所属条目',[['target','Target']],'target']]);await f.submit();assert.deepEqual(f.calls,[['file','source','target']]);assert.equal(f.closed,1);
});
await test('a completed move never closes a replacement editor',async()=>{
 const f=fixture();let resolve;f.host.moveLibraryAttachment=()=>new Promise(done=>resolve=done);f.open();const task=f.submit();f.host.openLibraryEditor('Another editor',()=>{});resolve(true);await task;assert.equal(f.closed,0);
});
await test('same-account session changes and changed revisions invalidate the target selection',async()=>{
 for(const change of [f=>f.host.session.epoch++,f=>f.host.session.expired=true,f=>f.host.workspace.revision++]){const f=fixture();f.open();change(f);await assert.rejects(f.submit(),/资料或账号已变化/);assert.equal(f.calls.length,0);assert.equal(f.closed,0)}
});
