import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-attachment-inspector-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/AttachmentInspector.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createAttachmentInspectorController}=await import(pathToFileURL(temp+'/AttachmentInspector.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
async function waitFor(predicate){for(let i=0;i<100;i++){if(predicate())return;await tick()}assert.ok(predicate(),'Attachment view did not settle')}
function fixture(){
 document.body.innerHTML='<section id="detail"></section>';
 const file={id:'file/a',name:'Paper.pdf',size:0,mime:'application/pdf'},item={id:'paper',title:'Paper',attachments:[file],tags:['Tag'],collectionIds:['folder'],links:[{topic:'project'}]},calls=[];
 let thumbnail;
 const runtime={session:{user:{id:'u'},epoch:1},workspace:{data:{items:[item,{id:'other'}],collections:[{id:'folder',name:'Folder'}],topics:[{id:'project',title:'Project'}]}},route:{view:'library',selected:'paper'},selectedAttachment:'file/a',
  el:(tag,cls='',text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node},safeURL:value=>/^https?:\/\//.test(value||'')?value:null,routeToBrowser:()=>{},referencesSection:()=>document.createElement('details'),
  mountLibraryAttachment:(host,file,pages,current)=>{thumbnail={host,file,pages,current}},previewAttachment:file=>calls.push(['preview',file]),identifyAttachment:(item,file)=>calls.push(['identify',item,file]),chooseAttachmentParent:(item,file)=>calls.push(['move',item,file]),deleteLibraryAttachment:(item,file)=>calls.push(['delete',item,file]),openAttachmentParentSection:(...args)=>calls.push(['parent',...args]),renderLibraryResults:()=>calls.push(['render'])};
 const controller=createAttachmentInspectorController(runtime),parent=document.querySelector('#detail');
 return {runtime,item,file,calls,controller,parent,thumbnail:()=>thumbnail,mount:()=>controller.libraryAttachmentInspector(parent,item,file)};
}
try{
await test('attachment inspector exposes metadata, zero-byte size and thumbnail page target',async()=>{
 const f=fixture();f.mount();await waitFor(()=>f.parent.textContent.includes('Project'));assert.equal(f.parent.querySelector('h2').textContent,'Paper');assert.equal(f.parent.querySelector('a[download]').getAttribute('href'),'/api/attachments/file%2Fa');assert.match(f.parent.textContent,/0 KB/);assert.match(f.parent.textContent,/Folder/);assert.match(f.parent.textContent,/Project/);assert.equal(f.parent.querySelectorAll(':scope > details').length,5);const thumbnail=f.thumbnail();assert.equal(thumbnail.current(),true);thumbnail.pages.textContent='12';assert.match(f.parent.querySelector('.library-attachment-metadata').textContent,/12/);f.controller.dispose();assert.equal(thumbnail.current(),false);
});
await test('file operations use current records and ignore removed or changed selection',async()=>{
 const f=fixture();f.mount();await waitFor(()=>f.parent.textContent.includes('Project'));const buttons=[...f.parent.querySelectorAll('.library-attachment-actions button')];const updated={...f.file,name:'Updated.pdf'};f.runtime.workspace.data.items[0]={...f.item,attachments:[updated]};buttons[0].click();buttons[1].click();buttons[2].click();buttons[3].click();assert.deepEqual(f.calls.map(call=>call[0]),['preview','identify','move','delete']);assert.equal(f.calls[0][1],updated);f.runtime.selectedAttachment='elsewhere';buttons[0].click();assert.equal(f.calls.length,4);f.runtime.selectedAttachment=f.file.id;f.runtime.workspace.data.items[0].attachments=[];buttons[3].click();assert.equal(f.calls.length,4);f.controller.dispose();
});
await test('group edits do not toggle the section and return clears attachment selection',async()=>{
 const f=fixture();f.mount();await waitFor(()=>f.parent.textContent.includes('Project'));const edit=f.parent.querySelector('[aria-label="编辑所属条目的标签"]'),details=edit.closest('details');edit.click();assert.equal(details.open,false);assert.deepEqual(f.calls[0],['parent',f.item,'标签','tags']);f.parent.querySelector('.library-parent-return').click();assert.equal(f.runtime.selectedAttachment,null);assert.deepEqual(f.calls.at(-1),['render']);f.controller.dispose();
});
await test('expired sessions disable old actions and native download navigation',async()=>{
 const f=fixture();f.mount();await waitFor(()=>f.parent.textContent.includes('Project'));f.runtime.session.epoch++;f.parent.querySelector('.library-attachment-actions button').click();assert.equal(f.calls.length,0);const event=new window.MouseEvent('click',{bubbles:true,cancelable:true});f.parent.querySelector('a[download]').dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.equal(f.thumbnail().current(),false);f.controller.dispose();
});
await test('link attachments render escaped text and omit unsafe links and file controls',async()=>{
 const f=fixture();Object.assign(f.file,{kind:'link',name:'<img src=x>',url:'javascript:alert(1)'});f.mount();await waitFor(()=>f.parent.textContent.includes('Project'));assert.equal(f.parent.querySelector('h2').textContent,'<img src=x>');assert.equal(f.parent.querySelector('img'),null);assert.equal(f.parent.querySelector('a'),null);assert.equal(f.parent.querySelector('.library-attachment-actions'),null);assert.equal(f.thumbnail(),undefined);f.controller.dispose();
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
