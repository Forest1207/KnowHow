// Keep the editing engine out of the initial workbench while retaining draft recovery.
export function createNoteEditorLoader(runtime,importEditor=()=>import('./runtime.js')){
 let controller=null,pending=null,action=0;
 function load(){
  if(controller)return Promise.resolve(controller);
  if(!pending)pending=Promise.resolve().then(importEditor).then(module=>{controller=module.createEditorController(runtime);return controller}).finally(()=>{pending=null});
  return pending;
 }
 function scope(){const owner=runtime.session.user?.id,epoch=runtime.session.epoch,view=runtime.route.view;return ()=>!runtime.session.expired&&owner===runtime.session.user?.id&&epoch===runtime.session.epoch&&view===runtime.route.view}
 async function run(method,...args){
  const current=scope(),token=++action;
  if(!runtime.session.user||runtime.session.expired)return false;
  try{const editor=await load();if(!current()||token!==action)return false;return await editor[method](...args)}
  catch(error){if(current()&&token===action)runtime.notify(error.message||'笔记暂时无法加载，请重试',true);return false}
 }
 async function restore(){
  if(runtime.noteDraft||!runtime.session.user?.id||runtime.session.expired)return;
  let record;try{record=JSON.parse(sessionStorage.getItem('knowhow-note-draft:'+runtime.session.user.id)||'null')}catch{return}
  if(!record?.base?.id||typeof record.body!=='string')return;
  const current=scope();
  try{const editor=await load();if(current())editor.restoreNoteDraft()}
  catch(error){if(current())runtime.notify('本地笔记草稿尚未恢复，请重试：'+error.message,true)}
 }
 return {load,run,restore,peek:()=>controller,flush:()=>controller?controller.flushNote():Promise.resolve(true)};
}
