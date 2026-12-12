import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {createNoteSaveActions} from '../../ui/features/notes/save-action.js';

const window=new Window();
globalThis.document=window.document;
after(()=>window.happyDOM.close());

function fixture(){
 const session={epoch:1,user:{id:'owner'}},workspace={revision:7,data:{notes:[]}};
 const writes=[],opened=[],errors=[];
 const actions=createNoteSaveActions({
  session,workspace,renderNoteList(){},notify:message=>errors.push(message),
  api:async(path,options)=>{
   const {note,revision}=JSON.parse(options.body);
   writes.push({path,method:options.method,note,revision});
   return {note,revision:revision+1};
  },
  openReaderNote:async id=>{opened.push(id)}
 });
 return {...actions,session,workspace,writes,opened,errors};
}

test('first reader save accepts the compact PATCH response before loading the editor and opens exactly once',async()=>{
 const f=fixture(),button=f.readerNoteAction('# 讲解');
 await Promise.all([button.onclick(),button.onclick()]);
 assert.deepEqual(f.errors,[]);
 assert.equal(f.workspace.revision,8);
 assert.equal(f.workspace.data.notes.length,1);
 const [note]=f.workspace.data.notes;
 assert.equal(note.body,'# 讲解');
 assert.deepEqual(f.writes,[{path:'/api/notes',method:'PATCH',note,revision:7}]);
 assert.deepEqual(f.opened,[]);
 assert.equal(button.dataset.noteSaved,'true');
 assert.equal(button.textContent,'打开笔记');
 await Promise.all([button.onclick(),button.onclick()]);
 assert.deepEqual(f.opened,[note.id]);
 assert.equal(f.writes.length,1);
 assert.equal(button.disabled,false);
 f.session.expired=true;
 await button.onclick();
 assert.deepEqual(f.opened,[note.id]);
});

test('a late reader note response cannot update another session',async()=>{
 const f=fixture(),button=f.readerNoteAction('excerpt');
 const saving=button.onclick();
 f.session.epoch++;
 await saving;
 assert.deepEqual(f.workspace.data.notes,[]);
 assert.equal(f.workspace.revision,7);
 assert.equal(button.dataset.noteSaved,undefined);
 assert.deepEqual(f.errors,[]);
});

test('research answers keep the disabled saved state across rerenders',async()=>{
 const f=fixture(),button=f.researchNoteAction('answer','answer-turn-1');
 await button.onclick();
 for(const action of [button,f.researchNoteAction('answer','answer-turn-1')]){
  assert.equal(action.textContent,'已保存为笔记');
  assert.equal(action.disabled,true);
  assert.equal(action.dataset.noteSaved,undefined);
  await action.onclick();
 }
 assert.equal(f.writes.length,1);
 assert.deepEqual(f.opened,[]);
});
