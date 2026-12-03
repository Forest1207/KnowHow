// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
function bindLibraryMenus(bar){
 const menus=[...bar.querySelectorAll('details')],viewport=window.visualViewport;
 let active=null;
 function position(){
  if(!active?.open||!bar.isConnected)return;
  const anchor=active.querySelector('summary').getBoundingClientRect();
  const panel=active.lastElementChild;
  const margin=8,gap=6,isFilter=active.classList.contains('library-filter-menu');
  const left=isFilter?(viewport?.offsetLeft||0):0,top=isFilter?(viewport?.offsetTop||0):0;
  const width=(isFilter&&viewport?.width)||document.documentElement.clientWidth;
  const height=(isFilter&&viewport?.height)||window.innerHeight;
  const right=left+width,bottom=top+height;
  if(isFilter){
   if(anchor.right<=left||anchor.left>=right||anchor.bottom<=top||anchor.top>=bottom){active.open=false;return}
   panel.style.setProperty('--filter-available-width',Math.max(0,width-margin*2)+'px');
  }
  const below=bottom-anchor.bottom-gap-margin,above=anchor.top-top-gap-margin;
  const upwards=below<Math.min(panel.scrollHeight,240)&&above>below;
  panel.style.maxHeight=Math.max(0,upwards?above:below)+'px';
  const desiredLeft=isFilter?anchor.right-panel.offsetWidth:anchor.left;
  panel.style.left=Math.max(left+margin,Math.min(desiredLeft,right-panel.offsetWidth-margin))+'px';
  panel.style.top=(upwards?Math.max(top+margin,anchor.top-gap-panel.offsetHeight):Math.max(top+margin,anchor.bottom+gap))+'px';
 }
 function outside(e){if(active&&!active.contains(e.target))active.open=false}
 function escape(e){
  if(e.key==='Escape'&&active?.open){
   e.preventDefault();e.stopPropagation();active.open=false;active.querySelector('summary').focus();
  }
 }
 function release(){
  active=null;
  document.removeEventListener('pointerdown',outside,true);
  document.removeEventListener('keydown',escape,true);
  window.removeEventListener('resize',position);
  viewport?.removeEventListener('resize',position);viewport?.removeEventListener('scroll',position);
  document.removeEventListener('scroll',position,true);
  observer.disconnect();panelSize.disconnect();
 }
 const panelSize=new ResizeObserver(position);
 const observer=new MutationObserver(()=>{if(!bar.isConnected)release()});
 for(const menu of menus){
  menu.setAttribute('name','knowhow-library-options');
  menu.addEventListener('toggle',()=>{
   if(!menu.open||!bar.isConnected){if(active===menu)release();return}
   release();active=menu;position();if(menu.classList.contains('library-filter-menu'))panelSize.observe(menu.lastElementChild);
   document.addEventListener('pointerdown',outside,true);
   document.addEventListener('keydown',escape,true);
   window.addEventListener('resize',position);
   viewport?.addEventListener('resize',position);viewport?.addEventListener('scroll',position);
   document.addEventListener('scroll',position,true);
   observer.observe(document.getElementById('content'),{childList:true});
  });
 }
}
function libraryPopup(label,glyph){const menu=host.el('details','library-new-menu library-operation-menu'),summary=host.el('summary');summary.setAttribute('aria-label',label);summary.title=label;summary.append(host.libraryGlyph(glyph));menu.append(summary);const panel=host.el('div','library-operation-options');menu.append(panel);return {menu,panel}}
function libraryIdentifierMenu(){
 const {menu,panel}=libraryPopup('通过标识符添加','search'),form=host.el('form','identifier-form'),input=host.el('input');
 input.placeholder='ISBN、DOI、PMID、arXiv ID 或 ADS Bibcode';input.setAttribute('aria-label','文献标识符');input.autocomplete='off';input.spellcheck=false;
 const submit=host.el('button','outline','检索');submit.type='submit';
 const status=host.el('p','hint identifier-status');status.hidden=true;status.setAttribute('aria-live','polite');
 const results=host.el('div','identifier-results');results.setAttribute('aria-live','polite');let generation=0;
 const lookup=async()=>{
  if(host.workspace.busy||!input.value.trim())return;const request=++generation,owner=host.session.user?.id;
  status.hidden=false;status.textContent='正在检索…';results.replaceChildren();host.lock(true);
  try{
   const identifier=input.value.trim(),terms=[...host.oneSearchPhrase(identifier),...host.oneSearchPhrase(identifier.replace(/^(?:https?:\/\/(?:doi\.org\/|arxiv\.org\/(?:abs|pdf)\/)|(?:doi|isbn|pmid|pmc|arxiv)\s*:\s*)/i,''))];const found=await host.api('/api/identifiers/lookup',{method:'POST',body:JSON.stringify({identifier})});
   if(host.session.expired||host.session.user?.id!==owner||request!==generation)return;
   status.textContent=found.candidates.length?found.source+' · '+found.candidates.length+' 条结果':'没有找到匹配文献';
   for(const candidate of found.candidates){const card=host.el('div','identifier-result');card.append(host.hitEl('strong','',candidate.title,terms),host.hitEl('p','hint',[candidate.authors,candidate.date].filter(Boolean).join(' · '),terms));const hit=host.searchHitSnippet(terms,candidate.doi,candidate.pmid,candidate.pmcid,candidate.isbn,candidate.arxiv,candidate.url);if(hit)card.append(host.hitEl('p','identifier-abstract search-hit-context',hit,terms));if(candidate.abstract)card.append(host.hitEl('p','identifier-abstract',host.searchHitSnippet(terms,candidate.abstract)||candidate.abstract.slice(0,240)+(candidate.abstract.length>240?'…':''),terms));if(candidate.oa||candidate.pdfUrl)card.append(host.el('span','identifier-oa','开放获取'));const actions=host.el('div','identifier-actions'),original=candidate.url||(candidate.doi?'https://doi.org/'+candidate.doi:'');actions.append(host.btn(candidate.oa||candidate.pdfUrl?'添加并下载全文':'添加到文库',async()=>{if(await addIdentifierCandidate(candidate,owner)){menu.open=false;generation++}},'outline'));actions.append(host.oaControl(candidate));if(original)actions.append(host.link('打开原文',original));if(candidate.pdfUrl&&candidate.pdfUrl!==original)actions.append(host.link('打开 PDF',candidate.pdfUrl));card.append(actions);results.append(card)}
  }catch(e){if(request===generation)status.textContent=e.message}finally{host.lock(false)}
 };
 form.onsubmit=event=>{event.preventDefault();lookup()};
 input.oninput=()=>{if(!input.value.trim()){status.hidden=true;status.textContent='';results.replaceChildren()}};
 menu.ontoggle=()=>{if(menu.open)input.focus()};
 form.append(input,submit);panel.append(form,status,results);return menu;
}
async function addIdentifierCandidate(candidate,expectedOwner=host.session.user?.id){if(host.workspace.busy||host.session.expired||!host.workspace.data||host.session.user?.id!==expectedOwner)return false;const duplicate=host.workspace.data.items.find(i=>candidate.doi&&i.doi?.toLowerCase()===candidate.doi.toLowerCase()||candidate.pmid&&i.pmid===candidate.pmid||candidate.isbn&&i.isbn===candidate.isbn||candidate.arxiv&&i.arxiv===candidate.arxiv);if(duplicate){if(!duplicate.deletedAt)host.attachIdentifierPdf(candidate,duplicate.id,expectedOwner);host.route.view='library';host.route.collection=duplicate.deletedAt?host.TRASH:'all';host.route.query='';host.route.tag='';host.route.selected=duplicate.id;host.render();return true}host.newLibraryItem(candidate.type||'document');const id=host.route.selected;for(const key of ['title','authors','date','type','doi','url','abstract','journal','pmid','pmcid','isbn','arxiv','pdfUrl'])if(typeof candidate[key]==='string'&&candidate[key])host.updateLibraryDraft(id,key,candidate[key]);const saved=await host.saveLibraryDraft(id);if(saved){host.render();void host.attachIdentifierPdf(candidate,id,expectedOwner)}return saved}
function libraryFileMenu(){const {menu,panel}=libraryPopup('文件操作','attachment');const pick=standalone=>{menu.open=false;const itemId=host.route.selected,owner=host.session.user?.id,targetCollection=host.route.collection===host.TRASH?'all':host.route.collection;if(!standalone&&(!itemId||!host.workspace.data.items.some(i=>i.id===itemId)))return;const item=standalone?{title:'新文件',attachments:[]}:host.workspace.data.items.find(i=>i.id===itemId);host.openMacFilePicker(item,{onSubmit:async(file,active)=>{if(!active()||host.session.expired||host.session.user?.id!==owner)return false;if(standalone)return uploadStandaloneFile(file,targetCollection,owner);if(!host.workspace.data.items.some(i=>i.id===itemId))return false;if(host.libraryDrafts.get(itemId)?.dirty&&!await host.saveLibraryDraft(itemId))return false;if(!active()||host.session.expired||host.session.user?.id!==owner)return false;return host.uploadAttachment(itemId,file)}})};panel.append(host.btn('添加文件…',()=>pick(true),'text-btn'),host.btn('添加网页链接…',()=>{menu.open=false;libraryLinkEditor(false)},'text-btn'));const attach=host.btn('附加文件…',()=>pick(false),'text-btn');attach.id='libraryAttachButton';attach.disabled=!host.workspace.data.items.some(i=>i.id===host.route.selected);panel.append(attach);const url=host.btn('附加网页链接…',()=>{menu.open=false;libraryLinkEditor(true)},'text-btn');url.id='libraryAttachLinkButton';url.disabled=attach.disabled;panel.append(url);return menu}
async function uploadStandaloneFile(file,targetCollection=host.route.collection,expectedOwner=host.session.user?.id){if(!file||host.workspace.busy||host.session.expired||host.session.user?.id!==expectedOwner)return false;const owner=host.session.user?.id,epoch=host.session.epoch,navigation=host.libraryNavigationKey();host.lock(true);try{const result=await host.api('/api/files'+(targetCollection!=='all'?'?collectionId='+encodeURIComponent(targetCollection):''),{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}});if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch)return false;if(!result.state||result.revision===undefined||!result.itemId)throw Error('文件保存响应不完整，请刷新核实');const verified=await host.verifyLibraryMutation(result,owner);if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch||verified.revision<host.workspace.revision)return false;host.workspace.data=verified.state;host.workspace.revision=verified.revision;const stillHere=navigation===host.libraryNavigationKey();if(stillHere){host.route.selected=result.itemId;host.selectedAttachment=result.attachment?.id||null;host.route.view='library';host.render()}host.notify('文件已添加');if(stillHere&&result.attachment&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(file.name))void host.previewAttachment(result.attachment);return true}catch(error){if(host.session.user?.id===owner&&host.session.epoch===epoch)host.notify(error.message,true);return false}finally{if(host.session.user?.id===owner&&host.session.epoch===epoch)host.lock(false)}}
function libraryLinkEditor(attach){const target=attach?host.route.selected:null;if(attach&&!host.workspace.data.items.some(i=>i.id===target))return;host.openLibraryEditor(attach?'附加网页链接':'添加网页链接',async form=>{const url=form.get('url').trim(),title=form.get('title').trim()||url;let parsed;try{parsed=new URL(url)}catch{throw Error('请输入完整 HTTP 或 HTTPS 地址')}if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('链接只支持无登录凭证的 HTTP 或 HTTPS 地址');if(attach){const owner=host.session.user?.id;host.lock(true);try{const result=await host.api('/api/attachment-links',{method:'POST',body:JSON.stringify({itemId:target,name:title,url:parsed.href,revision:host.workspace.revision})});if(host.session.expired||host.session.user?.id!==owner)return;const verified=await host.verifyLibraryMutation(result,owner);host.workspace.data=verified.state;host.workspace.revision=verified.revision;host.route.selected=target;host.render();host.$('#editor').close()}finally{host.lock(false)}}else{const n=host.clone(host.workspace.data);n.items.unshift({id:host.uid(),title,type:'webpage',url:parsed.href,authors:'',date:'',doi:'',abstract:'',note:'',tags:[],collectionIds:host.filedIn(),links:[],attachments:[],versions:[]});if(await host.mutate(n)){host.route.selected=n.items[0].id;host.render();host.$('#editor').close()}}});host.field('url','网址','','url',true).required=true;host.field('title','标题（可选）','','text',true)}
function libraryNewMenu(){const menu=host.el('details','library-new-menu'),summary=host.el('summary');summary.title='新建条目';summary.setAttribute('aria-label','新建条目');host.append(summary,host.libraryGlyph('new'),host.el('span','sr-only','＋ 新建条目'));menu.append(summary);const choices=host.el('div','library-type-menu');for(const[type,label]of host.libraryItemTypes)choices.append(host.btn(label,()=>{menu.open=false;host.newLibraryItem(type)},'text-btn'));menu.append(choices);return menu}
function library(p){const bar=host.el('div','toolbar library-toolbar');bar.setAttribute('aria-label','资料库工具栏');bar.append(libraryNewMenu(),libraryIdentifierMenu(),libraryFileMenu());const search=host.el('input');search.type='search';search.placeholder='所有字段和标签';search.setAttribute('aria-label','搜索资料库');search.value=host.route.query;let searchTimer;const scheduleSearch=()=>{host.route.query=search.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(host.route.view==='library'&&search.isConnected)host.renderLibraryResults()},150)};search.oninput=event=>{if(!event.isComposing)scheduleSearch()};search.oncompositionend=scheduleSearch;const filters=host.el('details','library-filter-menu'),summary=host.el('summary');summary.setAttribute('aria-label','筛选与排序');summary.append(host.libraryGlyph('filter'));filters.append(summary);const options=host.el('div','library-filter-options');const tagChoices=[['','所有标签'],...[...new Set(host.liveItems().flatMap(x=>x.tags||[]))].sort().map(v=>[v,v])];
 const sortChoices=[['recent','默认顺序'],['date','日期 ↓'],['title','标题 ↑'],['author','作者 ↑']];
 const refreshFilters=[];
 function filterGroup(label,choices,current,change){
  const group=host.el('div','library-filter-group'),trigger=host.el('button','library-filter-trigger');
  trigger.type='button';const value=host.el('span','library-filter-value');
  trigger.append(host.el('span','',label),value);
  const list=host.el('div','library-filter-choices');list.hidden=true;list.id='filter-'+host.uid();
  list.setAttribute('role','group');list.setAttribute('aria-label',label);trigger.setAttribute('aria-controls',list.id);
  function expand(open){list.hidden=!open;trigger.setAttribute('aria-expanded',String(open))}
  function refresh(){
   const selected=current();value.textContent=choices.find(([v])=>v===selected)?.[1]||choices[0][1];
   for(const input of list.querySelectorAll('input'))input.checked=input.value===selected;
   expand(false);
  }
  for(const [v,text] of choices){
   const row=host.el('label','library-filter-choice'),radio=host.el('input');radio.type='radio';radio.name=list.id;radio.value=v;
   radio.onchange=()=>{if(radio.checked){change(v);value.textContent=text}};
   row.append(radio,host.el('span','',text));list.append(row);
  }
  trigger.onclick=()=>{const open=list.hidden;refreshFilters.forEach(fn=>fn());expand(open);if(open)list.querySelector('input:checked')?.focus({preventScroll:true})};
  group.append(trigger,list);options.append(group);refreshFilters.push(refresh);refresh();
 }
 filterGroup('标签',tagChoices,()=>host.route.tag,v=>{host.route.tag=v;host.renderLibraryResults();host.renderLibraryTags()});
 filterGroup('排序',sortChoices,()=>host.sort,v=>{host.sort=v;host.renderLibraryResults()});
 filters.addEventListener('toggle',()=>{if(filters.open)refreshFilters.forEach(fn=>fn())});
 filters.append(options);host.append(bar,search,filters);bindLibraryMenus(bar);p.append(bar);const workspace=host.el('div','workspace library-workspace');workspace.id='workspace';p.append(workspace);host.renderLibraryResults()}
function details(d,x){const h=host.el('div','detailhead');host.append(h,host.el('span','pill',host.itemDisplayType(x)),host.btn('编辑条目',()=>host.itemEditor(x),'text-btn'));host.append(d,h,host.el('h2','',x.title),host.el('p','meta',[host.bulletinJournalOf(x),x.date,x.authors].filter(Boolean).join(' · ')));const original=x.doi?'https://doi.org/'+x.doi:x.url;if(host.safeURL(original))d.append(host.link('原文 ↗',original));const tabs=host.el('div','detail-tabs');tabs.setAttribute('role','tablist');[['reading','阅读与笔记'],['metadata','属性'],['connections','附件与关联']].forEach(([id,name])=>{const b=host.btn(name,()=>{host.route.detailTab=id;host.renderLibraryResults()},host.route.detailTab===id?'active':'');b.setAttribute('role','tab');b.setAttribute('aria-selected',String(host.route.detailTab===id));tabs.append(b)});d.append(tabs);const meta=host.el('dl','metadata');[['作者',x.authors],['期刊',host.bulletinJournalOf(x)],['日期',x.date],['DOI',x.doi],['版本',x.version]].forEach(([k,v])=>{host.append(meta,host.el('dt','',k),host.el('dd','',v||'—'))});host.append(meta,host.el('dt','','原文链接'),host.append(host.el('dd'),host.webLink(x.url||'—',x.url)));meta.hidden=host.route.detailTab!=='metadata';d.append(meta);const ct=(x.collectionIds||[]).map(id=>host.workspace.data.collections.find(c=>c.id===id)?.name).filter(Boolean);if(ct.length)d.append(host.el('p','hint','收藏集：'+ct.join(' / ')));const tags=host.el('div','tags');(x.tags||[]).forEach(t=>tags.append(host.el('span','pill',t)));d.append(tags);const reading=host.el('div');reading.hidden=host.route.detailTab!=='reading';d.append(reading);host.renderReadingContent(reading,x);host.renderItemAI(reading,x);const connections=host.el('div');connections.hidden=host.route.detailTab!=='connections';d.append(connections);const at=host.block(connections,'附件');(x.attachments||[]).forEach(a=>{const row=host.el('div','attachment');const l=host.el('a','',a.name||a.filename||'附件');l.href=a.kind==='link'?a.url:'/api/attachments/'+encodeURIComponent(a.id);if(a.kind==='link'){l.target='_blank';l.rel='noopener noreferrer';host.routeToBrowser(l,a.url)}else l.download=a.name||a.filename||'';const actions=host.el('div','attachment-actions');if(a.kind!=='link'&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(a.name||a.filename||''))actions.append(host.btn('预览',()=>host.previewAttachment(a),'text-btn'));host.append(actions,host.el('span','hint',a.size?Math.ceil(a.size/1024)+' KB':''));host.append(row,l,actions);at.append(row)});const upload=host.el('input');upload.type='file';upload.setAttribute('aria-label','上传附件');upload.onchange=()=>host.uploadAttachment(x.id,upload.files[0]);at.append(upload);const related=host.block(connections,'知识域关联');related.append(host.btn('编辑关联',()=>host.itemEditor(x),'text-btn'));(x.links||[]).forEach(l=>{const row=host.el('div','detailblock');row.append(host.btn(`${host.workspace.data.topics.find(t=>t.id===l.topic)?.title||'已移除的知识域'} · ${l.relation}`,()=>{const topic=host.workspace.data.topics.find(t=>t.id===l.topic);if(topic)host.topicReader(topic)},'text-btn'));if(l.note)row.append(host.el('p','',l.note));related.append(row)});if(x.versions?.length){const vs=host.block(d,'历史版本');vs.hidden=host.route.detailTab!=='metadata';x.versions.forEach(v=>vs.append(host.el('p','hint',typeof v==='string'?v:JSON.stringify(v))))}}
return {library};
}
