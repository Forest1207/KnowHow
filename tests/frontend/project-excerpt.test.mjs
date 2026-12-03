import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createProjectExcerptEditor} from '../../ui/features/projects/excerpt-editor.js';
function fixture(){
 const item={id:'paper',title:'Paper',attachments:[{id:'pdf'}]},project={id:'project',title:'Project',project:{questions:[{id:'q',kind:'question',text:'Why?'},{id:'gap',kind:'gap',text:'Gap'}]}};
 const calls={notices:[],form:null,operation:null,quote:null,options:null};let active=true;
 const host={workspace:{busy:false},session:{user:{id:'u'},epoch:1,expired:false},liveItems:()=>[item],projectTopics:()=>[project],projectData:p=>p.project,
  notify:message=>calls.notices.push(message),openEditor:(title,submit)=>{calls.form=submit},editorGuard:()=>()=>active,
  projectSelectField:(name,label,options)=>{calls.options=options},projectEditor:(title,id,key,make,fill)=>{calls.operation=make;calls.projectId=id;calls.key=key;fill()},
  field:()=>({}),quoteField:(label,text)=>{calls.quote={label,text}},uid:()=> 'evidence'};
 return {host,calls,item,project,open:createProjectExcerptEditor(host),replace:()=>{active=false}};
}
const form=values=>({get:key=>values[key]??null});
test('excerpt evidence preserves immutable source, page and selected question',()=>{
 const f=fixture(),attachment={id:'pdf'},excerpt={text:'<img src=x> exact quote',page:4};f.open(attachment,excerpt);assert.equal(f.calls.options.length,1);
 attachment.id='changed';excerpt.page=8;excerpt.text='changed';f.calls.form(form({target:'0'}));assert.equal(f.calls.projectId,'project');assert.equal(f.calls.key,'project:excerpt:evidence');
 const operation=f.calls.operation(form({text:'  Supports a claim  '}));assert.deepEqual(operation.source,{kind:'attachment',sourceId:'paper',attachmentId:'pdf',page:4,quote:'<img src=x> exact quote'});assert.equal(operation.record.questionId,'q');assert.equal(operation.record.text,'Supports a claim');assert.equal(f.calls.quote.text,operation.source.quote);assert.match(f.calls.quote.label,/第 4 页/);
});
test('invalid excerpts and missing source stop before opening a form',()=>{
 for(const excerpt of [{text:'',page:1},{text:'x'.repeat(2001),page:1},{text:'quote',page:0},{text:'quote',page:1.5}]){const f=fixture();f.open({id:'pdf'},excerpt);assert.equal(f.calls.form,null);assert.equal(f.calls.notices.length,1)}
 const f=fixture();f.open({id:'missing'},{text:'quote',page:1});assert.equal(f.calls.form,null);
});
test('removed attachments or questions are rejected at selection and operation creation',()=>{
 for(const phase of ['selection','save'])for(const removed of ['attachment','question']){
  const f=fixture();f.open({id:'pdf'},{text:'quote',page:1});if(phase==='save')f.calls.form(form({target:'0'}));
  if(removed==='attachment')f.item.attachments=[];else f.project.project.questions=[];
  assert.throws(()=>phase==='save'?f.calls.operation(form({text:'claim'})):f.calls.form(form({target:'0'})),/已移除/);
 }
});
test('old selection windows and changed accounts cannot advance the excerpt workflow',()=>{
 const f=fixture();f.open({id:'pdf'},{text:'quote',page:1});f.replace();f.calls.form(form({target:'0'}));assert.equal(f.calls.operation,null);
 const next=fixture();next.open({id:'pdf'},{text:'quote',page:1});next.calls.form(form({target:'0'}));next.host.session.epoch++;assert.throws(()=>next.calls.operation(form({text:'claim'})),/账号已变化/);
});
test('missing selections and blank claims cannot become evidence',()=>{
 const f=fixture();f.open({id:'pdf'},{text:'quote',page:1});for(const target of ['',null,'-1','NaN','1'])assert.throws(()=>f.calls.form(form({target})),/请选择研究问题/);
 f.calls.form(form({target:'0'}));assert.throws(()=>f.calls.operation(form({text:' '})),/具体论述/);
});
