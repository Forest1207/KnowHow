import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-attachment-list-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/attachment-list.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window({url:'https://knowhow.test'});globalThis.window=window;globalThis.document=window.document;
const {createAttachmentList}=await import(pathToFileURL(temp+'/attachment-list.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
function fixture(saved=true) {
 document.body.innerHTML='<div id="files"></div>';const container=document.querySelector('#files'),calls=[];
 const item={id:'a',attachments:[{id:'pdf/id',name:'Paper.pdf'},{id:'link',kind:'link',url:'https://example.org/paper',name:'Article'},{id:'bad',kind:'link',url:'javascript:alert(1)',name:'<img src=x>'}]};
 const draft={item,owner:'u',epoch:1,isNew:!saved,dirty:false};
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{data:{items:saved?[item]:[]}},route:{selected:'a'},libraryDrafts:new Map([['a',draft]]),safeURL:value=>/^https?:\/\//.test(value),routeToBrowser:(node,url)=>{node.onclick=e=>{e.preventDefault();calls.push(['navigate',url])}},previewAttachment:file=>calls.push(['preview',file.id]),identifyAttachment:(item,file)=>calls.push(['identify',item.id,file.id]),openMacFilePicker:item=>calls.push(['add',item.id]),saveLibraryDraft:async()=>true,uploadAttachment:async(id,file)=>{calls.push(['upload',id,file]);return true},renderLibraryResults:()=>calls.push(['render']),notify:message=>calls.push(['error',message])};
 return {host,draft,item,calls,container,list:createAttachmentList(host,draft,container)};
}
try {
await test('attachments retain download, preview, identification and browser routing',async()=>{
 const f=fixture();await tick();const rows=f.container.querySelectorAll('.attachment'),anchor=rows[0].querySelector('a');assert.equal(anchor.getAttribute('href'),'/api/attachments/pdf%2Fid');assert.equal(anchor.getAttribute('download'),'Paper.pdf');
 rows[0].querySelectorAll('button')[0].click();rows[0].querySelectorAll('button')[1].click();rows[1].querySelector('a').click();f.container.querySelector('.outline').click();assert.deepEqual(f.calls,[['preview','pdf/id'],['identify','a','pdf/id'],['navigate','https://example.org/paper'],['add','a']]);assert.equal(rows[2].querySelector('a'),null);assert.equal(rows[2].querySelector('img'),null);f.list.dispose();
});
await test('removed files and replaced sessions cannot activate stale attachment controls',async()=>{
 for(const changed of ['file','session','item']) {
  const f=fixture();await tick();const row=f.container.querySelector('.attachment'),link=f.container.querySelectorAll('a')[1];if(changed==='file')f.item.attachments=[];if(changed==='session')f.host.session.epoch++;if(changed==='item')f.host.workspace.data.items=[];
  row.querySelector('button').click();const event=new window.MouseEvent('click',{bubbles:true,cancelable:true});link.dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.deepEqual(f.calls,[]);f.list.dispose();
 }
});
await test('upload captures its file, saves dirty metadata first and rejects duplicates',async()=>{
 const f=fixture(),save=deferred(),file={name:'Chosen.pdf'};f.draft.dirty=true;f.host.saveLibraryDraft=()=>save.promise;const request=f.list.upload(file);assert.equal(await f.list.upload({name:'Other.pdf'}),false);assert.deepEqual(f.calls,[]);save.resolve(true);assert.equal(await request,true);assert.deepEqual(f.calls,[['upload','a',file],['render']]);f.list.dispose();
});
await test('navigation or session change while saving cancels the deferred upload',async()=>{
 for(const changed of ['session','item','dispose']) {
  const f=fixture(),save=deferred();f.draft.dirty=true;f.host.saveLibraryDraft=()=>save.promise;const request=f.list.upload({name:'file.txt'});if(changed==='session')f.host.session.epoch++;if(changed==='item')f.host.route.selected='b';if(changed==='dispose')f.list.dispose();save.resolve(true);assert.equal(await request,false);assert.deepEqual(f.calls,[]);f.list.dispose();
 }
});
await test('failed upload can retry and a late completion does not rerender another item',async()=>{
 const f=fixture();f.host.uploadAttachment=async()=>{throw Error('offline')};assert.equal(await f.list.upload({name:'file.txt'}),false);assert.deepEqual(f.calls,[['error','offline']]);const task=deferred();f.host.uploadAttachment=()=>task.promise;const request=f.list.upload({name:'file.txt'});f.host.route.selected='b';task.resolve(true);assert.equal(await request,true);assert.equal(f.calls.length,1);f.list.dispose();
});
await test('unsaved drafts retain disabled native upload until persistence succeeds',async()=>{
 const f=fixture(false);await tick();const input=f.container.querySelector('#libraryDraftUpload');assert.equal(input.disabled,true);assert.equal(input.dataset.uiDisabled,'true');assert.equal(await f.list.upload({name:'file.txt'}),false);assert.deepEqual(f.calls,[]);f.list.dispose();assert.equal(f.container.childNodes.length,0);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
