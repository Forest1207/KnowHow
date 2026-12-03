import {createWechatComponents,mountWechatDomains} from './Wechat.jsx';
export function createWechatView(runtime){
 const pending=new Map();let components;
 const data=()=>runtime.workspace.data.wechatTracking||{sources:runtime.autoBulletinConfig().feeds,entries:[]};
 const key=(action,input)=>JSON.stringify([runtime.session?.user?.id,runtime.session?.epoch,action,input]);
 const source=id=>data().sources.find(s=>(s.id||s.url)===id),entry=id=>data().entries.find(e=>e.id===id);
 function formScope(submit){const owner=runtime.session?.user?.id,epoch=runtime.session?.epoch,view=runtime.route?.view,dialog=runtime.$('#editor');return ()=>!runtime.session?.expired&&runtime.session?.user?.id===owner&&runtime.session?.epoch===epoch&&runtime.route?.view===view&&runtime.editing===submit&&dialog?.isConnected&&dialog.open}
 function wechatDomains(parent,selected=[],current=()=>true,title=''){return mountWechatDomains(runtime,parent,selected,current,title)}
 function editWechatSource(value){
  let domains,current;
  const submit=async form=>{if(!current())return false;if(value&&!source(value.id||value.url))throw Error('内容源已移除，请关闭后重新选择');const saved=await runtime.wechatAction('source',{id:value?.id,url:form.get('url'),interest:form.get('interest'),domains:domains()});if(saved&&current())runtime.$('#editor').close();return saved};
  runtime.openEditor(value?'编辑内容源':'添加 RSS / Atom 内容源',submit);current=formScope(submit);
  const url=runtime.field('url','Feed 地址',value?.url,'url',true);url.required=true;url.readOnly=Boolean(value);runtime.field('interest','关注词（用逗号分隔）',value?.interest,'text',true);domains=wechatDomains(runtime.$('#fields'),value?.domains,current);
 }
 function addArticle(){let current;const submit=async form=>{if(!current())return false;const saved=await runtime.wechatAction('article',{url:form.get('url')});if(saved&&current())runtime.$('#editor').close();return saved};runtime.openEditor('将文章放入收件箱',submit);current=formScope(submit);runtime.field('url','公众号原文链接','','url',true).required=true}
 function saveEntry(id){const record=entry(id);if(!record||record.status==='已保存')return;let current,domains;const submit=async()=>{if(!current())return false;const latest=entry(id);if(!latest||latest.status==='已保存')throw Error('文章状态已变化，请关闭后重新核对');const saved=await runtime.wechatAction('review',{id,decision:'save',domains:domains()});if(saved&&current())runtime.$('#editor').close();return saved};runtime.openEditor('保存文章线索',submit);current=formScope(submit);domains=wechatDomains(runtime.$('#fields'),record.domains,current,record.title)}
 function run(action,input){const id=key(action,input);if(pending.has(id)||runtime.session.expired)return;const owner=runtime.session.user?.id,epoch=runtime.session.epoch,view=runtime.route.view;const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;pending.set(id,true);components.paint();void Promise.resolve().then(()=>{if(current()&&runtime.route.view===view)return runtime.wechatAction(action,input)}).catch(error=>{if(current())runtime.notify(error.message,true)}).finally(()=>{pending.delete(id);if(current())components.paint()})}
 const actions={data,busy:(action,input)=>pending.has(key(action,input)),addSource:()=>editWechatSource(null),addArticle,saveEntry,
  editSource:id=>{const record=source(id);if(record)editWechatSource(record)},
  sync:id=>{const record=source(id);if(record)run('sync',{url:record.url})},
  removeSource:id=>{const record=source(id);if(record)run('remove-source',{id:record.id,url:record.url})},
  ignoreEntry:id=>{const record=entry(id);if(record&&!['已保存','已忽略'].includes(record.status))run('review',{id,decision:'ignore'})}
 };
 components=createWechatComponents(runtime,actions);
 return {wechatDomains,editWechatSource,renderWechat:components.renderWechat,dispose:components.dispose};
}
