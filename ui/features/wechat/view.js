// Explicit runtime ports keep this component independently testable.
export function createWechatView(runtime){
function wechatDomains(parent,current=[]){
 const group=runtime.el('fieldset','wide');group.append(runtime.el('legend','','关联研究项目'));
 const boxes=[];
 for(const t of runtime.projectTopics()){const label=runtime.el('label'),input=runtime.el('input');input.type='checkbox';input.value=t.id;input.checked=current.includes(t.id);label.append(input,document.createTextNode(t.title));group.append(label);boxes.push(input)}
 if(boxes.length)parent.append(group);
 return ()=>boxes.filter(x=>x.checked).map(x=>x.value);
}
function editWechatSource(source){
 let domains;
 const submit=async f=>{
  if(await runtime.wechatAction('source',{id:source?.id,url:f.get('url'),interest:f.get('interest'),domains:domains()})&&runtime.editing===submit)runtime.$('#editor').close();
 };runtime.openEditor(source?'编辑内容源':'添加 RSS / Atom 内容源',submit);
 const url=runtime.field('url','Feed 地址',source?.url,'url',true);url.required=true;url.readOnly=Boolean(source);
 runtime.field('interest','关注词（用逗号分隔）',source?.interest,'text',true);
 domains=wechatDomains(runtime.$('#fields'),source?.domains);
}
function renderWechat(p){
 const box=runtime.workspace.data.wechatTracking||{sources:runtime.autoBulletinConfig().feeds,entries:[]};
 const actions=runtime.el('div','panel-actions');actions.append(runtime.btn('添加内容源',()=>editWechatSource(null),'primary'),runtime.btn('导入文章链接',()=>{
  const submit=async f=>{if(await runtime.wechatAction('article',{url:f.get('url')})&&runtime.editing===submit)runtime.$('#editor').close()};runtime.openEditor('将文章放入收件箱',submit);
  runtime.field('url','公众号原文链接','','url',true).required=true;
 },'outline'));p.append(runtime.title('内容源追踪','',actions));
 const sources=runtime.block(p,'内容源');
 for(const source of box.sources){
  const card=runtime.el('article','panel');card.append(runtime.el('h3','',source.name||source.url),runtime.el('p','',source.status||'等待首次检测'));
  const info=[source.format,source.lastSuccess?'上次成功 '+new Date(source.lastSuccess).toLocaleString():null,source.lastAdded!=null?'本次新增 '+source.lastAdded+' 篇':null,source.failures?'连续失败 '+source.failures+' 次':null];
  card.append(runtime.el('p','hint',info.filter(Boolean).join(' · ')));
  const refresh=runtime.btn('检查更新',async()=>{refresh.disabled=true;try{await runtime.wechatAction('sync',{url:source.url})}finally{refresh.disabled=false}},'text-btn');
  card.append(refresh,runtime.btn('编辑',()=>editWechatSource(source),'text-btn'),runtime.btn('移除来源',()=>runtime.wechatAction('remove-source',{id:source.id,url:source.url}),'text-btn'));sources.append(card);
 }
 const inbox=runtime.block(p,'公众号收件箱'),filter=runtime.el('select');filter.setAttribute('aria-label','收件箱状态');
 for(const status of ['待处理','重要更新','可能相关','待读','已保存','已忽略','疑似转载','全部'])filter.add(new Option(status,status));
 const list=runtime.el('div','wechat-feed-list');inbox.append(filter,list);
 function draw(){list.replaceChildren();
  for(const e of box.entries.filter(e=>filter.value==='全部'||(filter.value==='待处理'?!['已保存','已忽略','疑似转载'].includes(e.status):e.status===filter.value))){
   const row=runtime.el('article','panel');row.append(runtime.el('h3','',e.title),runtime.el('p','hint',[e.account,e.date,e.kind,e.status].filter(Boolean).join(' · ')));
   if(e.summary)row.append(runtime.el('p','',e.summary));row.append(runtime.el('p','',e.reason));
   const projects=runtime.workspace.data.topics.filter(t=>e.domains.includes(t.id));if(projects.length)row.append(runtime.el('p','hint',projects.map(t=>t.title).join(' · ')));
   if(e.refs.length){const refs=runtime.block(row,'原始来源线索');for(const r of e.refs)if(runtime.safeURL(r.url))refs.append(runtime.link(r.label,r.url))}
   if(runtime.safeURL(e.url))row.append(runtime.link('查看原文',e.url));
   if(e.status!=='已保存')row.append(runtime.btn('确认入库',()=>{
    let domains;const submit=async()=>{if(await runtime.wechatAction('review',{id:e.id,decision:'save',domains:domains()})&&runtime.editing===submit)runtime.$('#editor').close()};runtime.openEditor('保存文章线索',submit);
    runtime.$('#fields').append(runtime.el('p','wide',e.title));domains=wechatDomains(runtime.$('#fields'),e.domains);
   },'outline'));
   if(!['已保存','已忽略'].includes(e.status))row.append(runtime.btn('忽略',()=>runtime.wechatAction('review',{id:e.id,decision:'ignore'}),'text-btn'));
   list.append(row);
  }
  if(!list.childNodes.length)list.append(runtime.el('p','hint','暂无此状态的文章'));
 }
 filter.onchange=draw;draw();
}
return {wechatDomains,editWechatSource,renderWechat};
}
