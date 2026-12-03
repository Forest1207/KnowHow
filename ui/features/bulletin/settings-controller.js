// Explicit runtime ports keep this component independently testable.
export function createBulletinSettingsController(runtime){
function autoBulletinKey(){return 'zhiyu-bulletin-auto-v1:'+(runtime.session.user?.id||'anonymous')}
function normalizeAutoBulletin(value){const saved=value&&typeof value==='object'?value:{};return {enabled:saved.enabled!==false,field:runtime.topJournalFields?.[saved.field]?saved.field:'bioinformatics',days:[7,30,90].includes(Number(saved.days))?Number(saved.days):30,feeds:Array.isArray(saved.feeds)?saved.feeds.map(feed=>({url:typeof feed?.url==='string'?feed.url:'',name:typeof feed?.name==='string'?feed.name:''})).filter(feed=>feed.url).slice(0,10):[],lastRun:typeof saved.lastRun==='string'?saved.lastRun:''}}
function loadAutoBulletin(){if(runtime.workspace.data?.autoBulletin)return normalizeAutoBulletin(runtime.workspace.data.autoBulletin);try{const saved=JSON.parse(globalThis.localStorage?.getItem(autoBulletinKey())||'null');if(saved&&typeof saved==='object')return normalizeAutoBulletin(saved)}catch{}return {enabled:true,field:'bioinformatics',days:30,feeds:[],lastRun:''}}
function saveAutoBulletin(){
 if(!runtime.workspace.data||runtime.session.expired||!runtime.session.user)return;
 const body=JSON.stringify(runtime.autoBulletin);
 try{globalThis.localStorage?.setItem(autoBulletinKey(),body)}catch{}
 runtime.bulletinDirty=true;
 runtime.pendingBulletinSave={body,owner:runtime.session.user.id,epoch:runtime.session.epoch};
 clearTimeout(runtime.autoBulletinSaveTimer);
 runtime.autoBulletinSaveTimer=setTimeout(flushBulletinSave,600);
}
async function flushBulletinSave(){
 if(runtime.bulletinSaving)return;
 runtime.bulletinSaving=true;
 try{
  while(runtime.pendingBulletinSave){
   const job=runtime.pendingBulletinSave;
   runtime.pendingBulletinSave=null;
   if(runtime.session.expired||!runtime.sessionRequestCurrent(job.epoch,job.owner))continue;
   try{
    const result=await runtime.api('/api/bulletin/config',{method:'POST',body:job.body});
    if(runtime.session.expired||!runtime.sessionRequestCurrent(job.epoch,job.owner))continue;
    if(!Number.isSafeInteger(result.revision)||!result.state)throw Error('云端保存响应不完整');
    if(runtime.workspaceResponseCanAdvance(result)){runtime.workspace.data=result.state;runtime.workspace.revision=result.revision}
    if(!runtime.pendingBulletinSave)runtime.bulletinDirty=false;
   }catch(error){
    if(!runtime.session.expired&&runtime.sessionRequestCurrent(job.epoch,job.owner)&&!runtime.pendingBulletinSave)runtime.notify('简报设置未同步：'+error.message,true);
   }
  }
 }finally{runtime.bulletinSaving=false}
}
function autoBulletinConfig(){if(!runtime.bulletinDirty&&runtime.workspace.data?.autoBulletin)runtime.autoBulletin=Object.assign(runtime.autoBulletin||{},normalizeAutoBulletin(runtime.workspace.data.autoBulletin));if(!runtime.autoBulletin)runtime.autoBulletin=loadAutoBulletin();return runtime.autoBulletin}
return {autoBulletinKey,normalizeAutoBulletin,loadAutoBulletin,saveAutoBulletin,flushBulletinSave,autoBulletinConfig};
}
