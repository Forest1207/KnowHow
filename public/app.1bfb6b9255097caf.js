'use strict';
// One shared native-shape model is loaded before the classic application starts.
let canvasShapeModel=null,canvasShapeCapability=null,canvasTextCapability=null,canvasGeometryModel=null,canvasGeometryCapability=null;
function canvasTextSupported(){return Boolean(canvasTextCapability?.supported&&!sessionExpired&&canvasTextCapability.owner===sessionUser?.id&&canvasTextCapability.epoch===sessionEpoch)}
function canvasRememberTextCapability(result,epoch,owner,fromRead){if(!sessionRequestCurrent(epoch,owner)||owner!==sessionUser?.id)return;if(fromRead||Object.hasOwn(result?.capabilities||{},'canvasText'))canvasTextCapability={owner,epoch,supported:result?.capabilities?.canvasText==='canvas-text-v1'}}
function canvasShapesSupported(){return Boolean(canvasShapeModel&&canvasShapeCapability?.supported&&!sessionExpired&&canvasShapeCapability.owner===sessionUser?.id&&canvasShapeCapability.epoch===sessionEpoch)}
function canvasShapeRememberCapabilities(result,epoch,owner,fromRead=false){if(!sessionRequestCurrent(epoch,owner)||owner!==sessionUser?.id)return;if(fromRead||Object.hasOwn(result?.capabilities||{},'canvasShapes'))canvasShapeCapability={owner,epoch,supported:Boolean(canvasShapeModel&&result?.capabilities?.canvasShapes===canvasShapeModel.CANVAS_SHAPES_CAPABILITY)}}
function canvasRequireShapes(){if(canvasShapesSupported())return true;notify('当前服务尚未启用图形操作，请刷新后重试',true);return false}
const isCanvasShape=topic=>Boolean(canvasShapeModel?.isCanvasShape(topic));
const isCanvasShapeSet=group=>Boolean(canvasShapeModel?.isCanvasShapeSet(group));
const $=s=>document.querySelector(s),uid=()=>crypto.randomUUID(),clone=o=>JSON.parse(JSON.stringify(o));
let state=null,revision=null,busy=false,view='library',collection='all',selected=null,query='',tag='',editing=null,sort='recent',detailTab='reading';
const TRASH=':trash';
function liveItems(){return (state?.items||[]).filter(x=>!x.deletedAt)}
function inCollection(x){return collection===TRASH?Boolean(x.deletedAt):!x.deletedAt&&(collection==='all'||(x.collectionIds||[]).includes(collection))}
function knownCollection(id){return id==='all'||id===TRASH||Boolean(state?.collections.some(c=>c.id===id))}
function filedIn(){return collection==='all'||collection===TRASH?[]:[collection]}
function searchTerms(value){return String(value||'').normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean)}
function matchesSearchTerms(terms,...fields){if(!terms.length)return true;const text=fields.flat().filter(value=>typeof value==='string').join(' ').normalize('NFKC').toLowerCase();return terms.every(term=>text.includes(term))}
function librarySearchFields(item){return [item.journal,item.date,item.type,item.doi,item.url,item.version,item.abstract,item.note,item.pmid,item.pmcid,item.isbn,item.arxiv,item.issns||[],item.tags||[]].flat()}
function libraryItemMatches(item,terms){return matchesSearchTerms(terms,item.title,item.authors,librarySearchFields(item))}
const foldSearch=value=>String(value??'').normalize('NFKC').toLowerCase();
function searchHitRanges(value,terms){
 const original=String(value??'');if(!original||!terms?.length)return [];
 const keys=[...new Set(terms.map(foldSearch).filter(Boolean))].slice(0,32),folded=foldSearch(original);
 const hits=[];
 for(const term of keys){let i=0,count=0;while(count<40&&(i=folded.indexOf(term,i))>=0){hits.push([i,i+term.length]);i+=term.length;count++}}
 if(!hits.length)return [];
 let offsets=null;
 if(folded.length!==original.length){
  offsets=[];let start=0;
  const pieces=typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(original),x=>x.segment):original.match(/\P{M}\p{M}*|\p{M}+/gu)||[];
  for(const part of pieces){const end=start+part.length;for(let n=foldSearch(part).length;n>0;n--)offsets.push([start,end]);start=end}
  if(offsets.length!==folded.length)return [];
 }
 const out=[];
 for(let [start,end] of hits.sort((a,b)=>a[0]-b[0]||b[1]-a[1])){
  if(offsets){start=offsets[start][0];end=offsets[end-1][1]}
  const last=out.at(-1);if(last&&start<last[1])last[1]=Math.max(last[1],end);else if(out.length<48)out.push([start,end]);
 }
 return out;
}
function highlightSearch(node,value,terms){
 const text=String(value??''),ranges=searchHitRanges(text,terms);if(!ranges.length){node.textContent=text;return node}
 let cursor=0;node.textContent='';
 for(const [start,end] of ranges){if(start>cursor)node.append(document.createTextNode(text.slice(cursor,start)));node.append(el('mark','search-hit',text.slice(start,end)));cursor=end}
 if(cursor<text.length)node.append(document.createTextNode(text.slice(cursor)));return node;
}
function hitEl(tag,cls,value,terms){return highlightSearch(el(tag,cls),value,terms)}
function oneSearchPhrase(value){const term=foldSearch(value).trim();return term?[term]:[]}
function searchHitSnippet(terms,...fields){
 if(!terms?.length)return '';
 for(const field of fields.flat()){if(typeof field!=='string'||!field)continue;
  const text=field.replace(/\s+/g,' ').trim(),range=searchHitRanges(text,terms)[0];if(!range)continue;
  const start=Math.max(0,range[0]-12),end=Math.min(text.length,Math.max(range[1]+24,start+78));
  return (start?'…':'')+text.slice(start,end)+(end<text.length?'…':'');
 }
 return '';
}
function hiddenSearchTerms(terms,...visible){return terms.filter(term=>!visible.some(value=>foldSearch(value).slice(0,36).includes(term)))}
function evidenceSearchTerms(question,matched=[],keywords=[]){
 const common=/^(?:a|an|the|of|in|on|to|for|and|or|is|it|are|was|were|do|does|did|how|what|which|can|paper|papers|study|studies|find|search|research|请|帮我|论文|文献|搜索|查找)$/i;
 const words=foldSearch(question).replace(/[，。；、！？“”‘’、]/g,' ').match(/[\p{L}\p{N}][\p{L}\p{N}.+_\/-]*/gu)||[];
 const terms=typeof Intl.Segmenter==='function'&&/[\p{Script=Han}]/u.test(String(question??''))?Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(String(question??''))).filter(t=>t.isWordLike).map(t=>t.segment):[];
 return [...new Set([...matched,...keywords,...words,...terms].filter(v=>typeof v==='string'&&v.length>=2&&!common.test(v)))].slice(0,32);
}
function revealLibraryItem(id){
 const item=state?.items.find(entry=>entry.id===id);if(!item)return false;
 if(item.deletedAt)collection=TRASH;else if(!inCollection(item))collection='all';
 if(tag&&!(item.tags||[]).includes(tag))tag='';if(!libraryItemMatches(item,searchTerms(query)))query='';
 view='library';selected=item.id;selectedAttachment=null;render();return true
}
function libraryReadingContext(){return JSON.stringify([view,collection,selected,selectedAttachment,query,tag,sort,detailTab,previewGeneration])}
const labels={library:'资料库',topics:'知识域',map:'思维图',subscriptions:'文献检索',bulletin:'前沿简报',journals:'期刊追踪',wechat:'内容源追踪',notes:'笔记',web:'页面浏览'};
const modes={organize:{label:'资料库',views:['library']},topics:{label:'知识域',views:['topics']},map:{label:'思维图',views:['map']},discover:{label:'检索',views:['subscriptions']},read:{label:'阅读',views:['bulletin','journals','wechat']},notes:{label:'笔记',views:['notes']},web:{label:'浏览器',views:['web']}};
const modeOf=v=>Object.keys(modes).find(m=>modes[m].views.includes(v))||'organize',modeViews={};
function setMode(m){if(!modes[m]||busy||((m==='web'||m==='notes')&&(sessionExpired||!state)))return;if(modeOf(view)===m&&modes[m].views.includes(view))return;view=modeViews[m]||modes[m].views[0];selected=null;render(true)}
const svg=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const icons={add:svg('<path d="M12 5v14M5 12h14"/>'),code:svg('<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>'),notes:svg('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h4"/>'),back:svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),forward:svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),reload:svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),popout:svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),more:svg('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),web:svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>'),organize:svg('<path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h4l2 2h7A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/>'),discover:svg('<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>'),read:svg('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>'),library:svg('<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 9h8M8 13h8M8 17h5"/>'),topics:svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'),map:svg('<circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="12" cy="18" r="2.2"/><path d="M8 8l3 8M16.5 7.8 13 16M8.2 7h7.6"/>'),subscriptions:svg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),bulletin:svg('<path d="M5 4h11l3 3v13H5z"/><path d="M9 10h6M9 14h6"/>'),journals:svg('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13z"/>'),wechat:svg('<path d="M10 4.5c-3.9 0-7 2.6-7 5.8 0 1.8 1 3.4 2.6 4.5L5 17.5l2.9-1.5c.7.2 1.4.3 2.1.3"/><path d="M14.5 9.5c3.6 0 6.5 2.3 6.5 5.1 0 1.5-.8 2.9-2.2 3.8l.5 2.1-2.4-1.3c-.8.3-1.6.4-2.4.4-3.6 0-6.5-2.3-6.5-5S10.9 9.5 14.5 9.5z"/>')};
function iconRow(icon,label,fn,cls){const b=btn('',fn,cls);const i=el('span','row-icon');i.innerHTML=icon;append(b,i,el('span','row-label',label));return b}
function modeSwitch(){const box=$('#modeSwitch');if(!box)return;box.replaceChildren();const current=modeOf(view);Object.entries(modes).forEach(([id,m],i)=>{const b=btn('',()=>setMode(id),'rail-button'+(current===id?' active':''));const icon=el('span','row-icon');icon.innerHTML=icons[id];append(b,icon,el('span','sr-only',m.label));b.dataset.label=m.label+'  Alt+'+(i+1);b.setAttribute('role','tab');b.setAttribute('aria-keyshortcuts','Alt+'+(i+1));b.setAttribute('aria-selected',String(current===id));box.append(b)})}
function viewFromHash(hash){const name=String(hash||'').slice(1);return name.startsWith('map/')?'map':Object.hasOwn(labels,name)?name:null}
function canvasFromHash(hash){const path=String(hash||'');if(!path.startsWith('#map/'))return '';try{return decodeURIComponent(path.slice(5))}catch{return ''}}
function rememberView(){try{const hash=globalThis.location?.hash||'';if((!hash||viewFromHash(hash))&&globalThis.history?.replaceState)globalThis.history.replaceState(null,'','#'+(view==='map'&&canvasParent?'map/'+encodeURIComponent(canvasParent):view))}catch{}}
view=viewFromHash(globalThis.location?.hash)||view;
window.addEventListener?.('hashchange',()=>{const hash=globalThis.location?.hash,next=viewFromHash(hash);if(!next)return;if(next==='map'&&state){view='map';selected=null;canvasOpen(canvasKnownFileScope(canvasFromHash(hash)));return}if(next!==view){view=next;selected=null;if(state)render(true)}});
function canvasKnownFileScope(id){return id&&state?.topics.some(t=>t.id===id)?id:''}
function rememberReading(){try{if(!sessionUser?.id||!state)return;globalThis.sessionStorage?.setItem('zhiyu-reading-v1:'+sessionUser.id,JSON.stringify({view,collection,selected,detailTab}))}catch{}}
function restoreReading(){try{if(!sessionUser?.id||!state)return;const saved=JSON.parse(globalThis.sessionStorage?.getItem('zhiyu-reading-v1:'+sessionUser.id)||'null');if(!saved||typeof saved!=='object')return;view=viewFromHash(globalThis.location?.hash)||(Object.hasOwn(labels,saved.view)?saved.view:'library');collection=knownCollection(saved.collection)?saved.collection:'all';selected=state.items.some(x=>x.id===saved.selected)?saved.selected:null;detailTab=['reading','metadata','connections'].includes(saved.detailTab)?saved.detailTab:'reading'}catch{}}
function el(t,c,txt){const e=document.createElement(t);if(c)e.className=c;if(txt!==undefined)e.textContent=String(txt??'');return e}
function btn(txt,fn,c='outline'){const b=el('button',c,txt);b.type='button';b.onclick=fn;return b}
function append(p,...a){a.forEach(x=>x&&p.append(x));return p}
function safeURL(s){try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}}
function link(txt,url){const u=safeURL(url);if(!u)return el('span','',txt||'—');const a=el('a','',txt||url);a.href=u;a.target='_blank';a.rel='noopener noreferrer';return a}
let feedbackTimer=null,feedbackSequence=0;
function clearMessages(){feedbackSequence++;globalThis.clearTimeout?.(feedbackTimer);feedbackTimer=null;for(const id of ['#error','#notice']){const node=$(id);if(node){try{node.hidePopover?.()}catch{}node.hidden=true}}document.querySelectorAll('.dialog-error').forEach(x=>x.remove())}
function notify(t,error=false){clearMessages();if(!t)return;const sequence=feedbackSequence,e=$(error?'#error':'#notice');e.textContent=t;e.className='feedback-toast';e.setAttribute('popover','manual');e.setAttribute('aria-live',error?'assertive':'polite');const close=btn('',clearMessages,'feedback-close');close.setAttribute('aria-label','关闭提示');e.append(close);const host=document.querySelector('dialog[open]')||document.body;host.append(e);e.hidden=false;try{e.showPopover?.()}catch{}feedbackTimer=setTimeout(()=>{if(sequence===feedbackSequence)clearMessages()},error?6000:3000);feedbackTimer?.unref?.()}

function lock(v){busy=v;document.querySelectorAll('button,input[type=file],#providerForm input,#providerForm select').forEach(b=>b.disabled=b.className==='feedback-close'?false:v||b.dataset.uiDisabled==='true');$('#connection').textContent=v?'正在与云端同步…':state?'已连接':'云端未连接';canvasRuntime?.refreshEdgeEditor?.()}
let sessionUser=null,sessionExpired=false,sessionEpoch=0;
function expireSession(){oaJobs.clear();canvasShapeCapability=null;canvasDispose?.();canvasCloseNoteDialog();sessionEpoch++;clearTimeout(autoBulletinSaveTimer);pendingBulletinSave=null;bulletinDirty=false;autoBulletin=null;clearWebReader();globalThis.clearTimeout?.(noteTimer);closeAttachmentPreview();closeCollectionMenu();closeMacFilePicker();resetResearch();sessionExpired=true;canvasImportSyncMemory();const banner=$('#sessionNotice');if(banner)banner.hidden=false;const label=$('#accountLabel');if(label)label.textContent='登录已失效';}
async function checkSession(){const d=await api('/api/session',{},true);if(!d.user?.id)throw Error('无法确认登录状态');if(sessionUser&&sessionUser.id!==d.user.id){expireSession();throw Error('登录账号已变化，请重新打开页面后继续')}sessionUser=d.user;sessionExpired=false;const banner=$('#sessionNotice');if(banner)banner.hidden=true;for(const [id,value] of [['accountName',d.user.displayName],['accountLabel',d.user.displayName],['accountEmail',d.user.email],['settingsAccountName',d.user.displayName],['settingsAccountEmail',d.user.email],['accountMethod',d.user.method==='password'?'邮箱和密码':'ChatGPT'],['accountRole',d.user.role==='owner'?'所有者':'成员']]){const node=$('#'+id);if(node)node.textContent=value||'—'}for(const id of ['openInvitations','ownerInvitationRow']){const node=$('#'+id);if(node)node.hidden=d.user.role!=='owner'}clearPendingInvite();return d.user}
function sessionRequestCurrent(epoch,owner){return epoch===sessionEpoch&&(!owner||owner===sessionUser?.id)}
async function api(path,options={},sessionCheck=false){if(sessionExpired&&!sessionCheck)throw Error('登录已失效。请先复制未保存的内容，再重新登录。');const epoch=sessionEpoch,owner=sessionUser?.id;let r;try{r=await fetch(path,{...options,credentials:'same-origin',redirect:'manual',headers:{...(options.body instanceof File?{}:{'Content-Type':'application/json'}),...options.headers,...(path==='/api/state'&&String(options.method).toUpperCase()==='PUT'?{'X-PKM-Canvas-Membership':'canvas-membership-v1','X-PKM-Canvas-Source':'json-canvas-source-v3',...(canvasTextSupported()?{'X-PKM-Canvas-Text':'canvas-text-v1'}:{}),...(canvasShapesSupported()?{[canvasShapeModel.CANVAS_SHAPES_HEADER]:canvasShapeModel.CANVAS_SHAPES_CAPABILITY}:{})}:{}),...(sessionUser?{'X-PKM-User':sessionUser.id}:{})}})}catch{if(path==='/api/reader/assist'){if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');throw Error('模型请求未收到回应，先查看服务用量再重试。')}throw Object.assign(Error(path==='/api/research/chat'?'本轮请求结果尚未确认，可能已产生费用。请先恢复对话，不要重复发送。':path.startsWith('/api/projects/')?'项目保存结果尚未确认，请重试原操作或载入最新项目。':'无法连接云端。请检查网络后重试；当前操作没有保存。'),{uncertain:path==='/api/research/chat',networkFailure:true})}if(!sessionRequestCurrent(epoch,owner))throw Error('登录已失效。请先复制未保存的内容，再重新登录。');if(r.status===401||r.type==='opaqueredirect'||(r.status>=300&&r.status<400)){expireSession();throw Error('登录已失效。请先复制未保存的内容，再重新登录。')}let d;try{d=await r.json()}catch{throw Error('云端返回了无法识别的响应；请刷新核实后重试。')}if(!sessionRequestCurrent(epoch,owner))throw Error('登录已失效。请先复制未保存的内容，再重新登录。');if(r.status===403&&d.code==='invitation_required'){expireSession();throw Error('此账户的访问权限已失效。请先复制未保存的内容，再重新登录。')}if(d.code==='account_changed'){expireSession();throw Error('登录账号已变化，请先复制未保存的内容，再重新打开页面。')}if(!r.ok&&/^\/api\/account\/link-(password|chatgpt)$/.test(path))throw Error(d.error||d.message||'关联未完成，请刷新登录方式后重试');if(r.status===409&&path==='/api/state')throw Object.assign(Error(d.code==='project_client_required'?(d.error||'研究项目已升级，请刷新后通过项目入口保存。'):d.code==='canvas_shapes_client_required'?'此页面不支持图形操作，请刷新后重试；本次改动未保存。':d.code==='canvas_source_client_required'?'此页面不支持导入画布内容，请刷新后重试；本次改动未保存。':d.code==='canvas_membership_client_required'?'此页面不支持画布成员操作，请刷新后重试；本次改动未保存。':'云端数据已被其他页面更新。请刷新后重试；本次改动未保存。'),{status:409,code:d.code});if(!r.ok&&(path.startsWith('/api/research/')||path.startsWith('/api/projects/')||path.startsWith('/api/canvases')||path==='/api/reader/assist'||path==='/api/notes'||path==='/api/canvas/geometry'))throw Object.assign(Error(d.error||d.message||`请求失败（${r.status}）`),{status:r.status,code:d.code});if(!r.ok)throw Error(r.status===403?'当前账号无权访问，或请求被安全校验拒绝。':r.status===409?((path==='/api/search'||path==='/api/ai'||path==='/api/ai/template')?(d.error||d.message||'数据已更新，请刷新核实'):'云端数据已被其他页面更新。请刷新后重试；本次改动未保存。'):d.error||d.message||`请求失败（${r.status}）`);if(path==='/api/state'&&r.ok){canvasImportRememberCapabilities(d,epoch,owner);canvasRememberTextCapability(d,epoch,owner,String(options.method||'GET').toUpperCase()==='GET');canvasShapeRememberCapabilities(d,epoch,owner,String(options.method||'GET').toUpperCase()==='GET');if(String(options.method||'GET').toUpperCase()==='GET')canvasGeometryCapability={owner,epoch,supported:d.capabilities?.canvasGeometry===true}}return d}
let libraryUndoStack=[],libraryRedoStack=[],libraryUndoBusy=false,libraryClipboard=null;
let autoBulletin=null,autoBulletinBusy=false,autoBulletinSaveTimer=null;
let pendingBulletinSave=null,bulletinSaving=false,bulletinDirty=false;
function autoBulletinKey(){return 'zhiyu-bulletin-auto-v1:'+(sessionUser?.id||'anonymous')}
function normalizeAutoBulletin(value){const saved=value&&typeof value==='object'?value:{};return {enabled:saved.enabled!==false,field:topJournalFields?.[saved.field]?saved.field:'bioinformatics',days:[7,30,90].includes(Number(saved.days))?Number(saved.days):30,feeds:Array.isArray(saved.feeds)?saved.feeds.map(feed=>({url:typeof feed?.url==='string'?feed.url:'',name:typeof feed?.name==='string'?feed.name:''})).filter(feed=>feed.url).slice(0,10):[],lastRun:typeof saved.lastRun==='string'?saved.lastRun:''}}
function loadAutoBulletin(){if(state?.autoBulletin)return normalizeAutoBulletin(state.autoBulletin);try{const saved=JSON.parse(globalThis.localStorage?.getItem(autoBulletinKey())||'null');if(saved&&typeof saved==='object')return normalizeAutoBulletin(saved)}catch{}return {enabled:true,field:'bioinformatics',days:30,feeds:[],lastRun:''}}
function saveAutoBulletin(){
 if(!state||sessionExpired||!sessionUser)return;
 const body=JSON.stringify(autoBulletin);
 try{globalThis.localStorage?.setItem(autoBulletinKey(),body)}catch{}
 bulletinDirty=true;
 pendingBulletinSave={body,owner:sessionUser.id,epoch:sessionEpoch};
 clearTimeout(autoBulletinSaveTimer);
 autoBulletinSaveTimer=setTimeout(flushBulletinSave,600);
}
async function flushBulletinSave(){
 if(bulletinSaving)return;
 bulletinSaving=true;
 try{
  while(pendingBulletinSave){
   const job=pendingBulletinSave;
   pendingBulletinSave=null;
   if(sessionExpired||!sessionRequestCurrent(job.epoch,job.owner))continue;
   try{
    const result=await api('/api/bulletin/config',{method:'POST',body:job.body});
    if(sessionExpired||!sessionRequestCurrent(job.epoch,job.owner))continue;
    if(!Number.isSafeInteger(result.revision)||!result.state)throw Error('云端保存响应不完整');
    if(workspaceResponseCanAdvance(result)){state=result.state;revision=result.revision}
    if(!pendingBulletinSave)bulletinDirty=false;
   }catch(error){
    if(!sessionExpired&&sessionRequestCurrent(job.epoch,job.owner)&&!pendingBulletinSave)notify('简报设置未同步：'+error.message,true);
   }
  }
 }finally{bulletinSaving=false}
}
function autoBulletinConfig(){if(!bulletinDirty&&state?.autoBulletin)autoBulletin=Object.assign(autoBulletin||{},normalizeAutoBulletin(state.autoBulletin));if(!autoBulletin)autoBulletin=loadAutoBulletin();return autoBulletin}
async function mutate(next,message='已保存到云端',{restoreCanvasGroupIndexes=[],renderResult=true}={}){
 if(busy||sessionExpired||!state)return false;
 // Ordinary topic changes clean membership in the same save. History snapshots
 // already contain their exact inverse and must never be silently normalized.
 if(!libraryUndoBusy)next=canvasCleanupTopicChanges(state,next);
 if(canvasShapeModel&&!canvasShapesSupported()){try{canvasShapeModel.assertCanvasShapesWrite(state,next)}catch{notify('当前服务尚未启用图形操作，请刷新后重试；本次改动未保存。',true);return false}}
 const owner=sessionUser?.id;
 const beforeWait=state,revisionBeforeWait=revision;
 if(canvasGeometryFlight){
  lock(true);
  try{await canvasGeometryFlight;if(sessionExpired||owner!==sessionUser?.id)return false;
   if(revision!==revisionBeforeWait){
    const changes=canvasGeometryModel.geometryDiff(beforeWait,state);
    if(!changes.length||!canvasImportSame(canvasGeometryModel.applyGeometry(beforeWait,changes).state,state)){notify('云端资料已变化，请重新确认本次操作。',true);return false;}
    // Preserve committed geometry on records this foreground edit still contains.
    const permitted=changes.filter(e=>(next[e.table]||[]).some(r=>r.id===e.id&&(r.parentId||'')===e.parentId));
    if(permitted.length){const applicable=permitted.map(e=>{const target=next[e.table].find(r=>r.id===e.id),before={},after={};for(const [key,value] of Object.entries(e.after))if((target[key]??null)===e.before[key]){before[key]=e.before[key];after[key]=value;}return {...e,before,after};}).filter(e=>Object.keys(e.after).length);if(applicable.length)next=canvasGeometryModel.applyGeometry(next,applicable).state;}
   }
  }catch{notify('画布位置尚未同步，请确认后再保存。',true);return false;}finally{lock(false);}
 }
 if(canvasGeometryCurrent()&&canvasGeometryError){notify('请先处理画布位置保存问题，再保存其他修改。',true);return false;}
 const expectedRevision=revision;
 const previous=libraryUndoStack.at(-1);
 if(!libraryUndoBusy&&previous&&(previous.afterRevision!==revision||previous.owner!==owner))libraryUndoStack=[];
 const snapshot=libraryUndoBusy?null:{state:clone(state),revision,owner};
 lock(true);
 try{
  const d=await api('/api/state',{method:'PUT',body:JSON.stringify({state:next,revision:expectedRevision,...(restoreCanvasGroupIndexes.length?{restoreCanvasGroupIndexes}:{})})});
  const verified=await verifyLibraryMutation(d,owner);
  state=verified.state;revision=verified.revision;
  if(snapshot){snapshot.afterRevision=revision;libraryUndoStack.push(snapshot);if(libraryUndoStack.length>30)libraryUndoStack.shift();libraryRedoStack=[]}
  if(renderResult)render();notify(message);return true;
 }catch(e){libraryUndoStack=[];notify(e.status===409?e.message:'保存结果尚未核实，请刷新资料库后查看。',true);return false}finally{lock(false);canvasRuntime?.refreshHistory?.()}
}
async function init(){clearMessages();lock(true);try{await checkSession();const d=await api('/api/state');if(!d.state||d.revision===undefined)throw Error('无法读取有效云端资料库');state=d.state;revision=d.revision;pendingAttachmentCleanup=Number.isInteger(d.cleanupPending)&&d.cleanupPending>=0?d.cleanupPending:d.cleanupPending===null?-1:0;$('#cloudBadge').textContent='已连接';restoreReading();restoreNoteDraft();render();restoreReaderDocument()}catch(e){$('#cloudBadge').textContent='未连接';notify(e.message,true);const p=el('div','panel');append(p,el('h2','','暂时无法打开云端资料库'),btn('重新连接',init));$('#content').replaceChildren(p)}finally{lock(false)}if(state&&!sessionExpired){await handleAccountLinkReturn();if(globalThis.localStorage)setTimeout(()=>void syncAutoBulletin(),800)}}
let collectionMenu=null,collectionMenuReturn=null,libraryCollectionsFolded=false;const foldedCollections=new Set();
function collectionTreeRows(includeFolded=false){const rows=[],children=new Map();for(const c of state.collections){const key=c.parentId||null;if(!children.has(key))children.set(key,[]);children.get(key).push(c)}const visit=(parentId,depth)=>{for(const c of children.get(parentId)||[]){rows.push({...c,depth});if(includeFolded||!foldedCollections.has(c.id))visit(c.id,depth+1)}};visit(null,0);return rows}
function collectionSubtreeIds(id){const ids=new Set([id]);for(let n=0;n<state.collections.length;n++)for(const c of state.collections)if(ids.has(c.parentId))ids.add(c.id);return ids}
function closeCollectionMenu(restoreFocus=false){const origin=collectionMenuReturn;collectionMenu?.remove?.();collectionMenu=null;collectionMenuReturn=null;if(restoreFocus)origin?.focus?.()}
async function verifyLibraryMutation(result,owner){if(sessionExpired||sessionUser?.id!==owner)throw Error('登录状态已变化，请重新打开资料库核实');if(!result?.state||!['items','topics','edges','collections','subscriptions','runs'].every(key=>Array.isArray(result.state[key]))||!Number.isInteger(result.revision)||result.revision<0)throw Error('保存响应不完整，请刷新');const verified=await api('/api/state');if(sessionExpired||sessionUser?.id!==owner)throw Error('登录状态已变化，请重新打开资料库核实');if(verified.revision!==result.revision||JSON.stringify(verified.state)!==JSON.stringify(result.state))throw Error('保存后读回不一致，请刷新');return verified}
async function collectionCommand(command,args,expectedRevision=revision,expectedOwner=sessionUser?.id){if(busy||sessionExpired)return false;if(revision!==expectedRevision||sessionUser?.id!==expectedOwner){notify('资料或账号已变化，请重新确认操作范围',true);return false}const owner=sessionUser?.id;lock(true);try{const result=await api('/api/collections/operate',{method:'POST',body:JSON.stringify({command,...args,revision})});if(sessionExpired||sessionUser?.id!==owner)return false;const verified=await verifyLibraryMutation(result,owner);state=verified.state;revision=verified.revision;if(!knownCollection(collection))collection='all';render();return true}catch(e){notify(e.message,true);return false}finally{lock(false)}}
function collectionEdit(command,id=null){closeCollectionMenu();const current=state.collections.find(c=>c.id===id);openLibraryEditor(command==='rename'?'重命名分类':command==='create'?'新建分类':command==='move'?'移动分类':'复制分类',async form=>{const args={id,name:form.get('name')?.trim(),parentId:form.get('parentId')||null};if(await collectionCommand(command,args))$('#editor').close()});if(command==='create'||command==='rename'||command==='copy')field('name','分类名称',command==='rename'?current?.name:command==='copy'?(current?.name||'')+' 副本':'','text',true).required=true;if(command!=='rename'){const label=el('label','wide','位置'),select=el('select');select.name='parentId';select.add(new Option('我的文库',''));const forbidden=id&&command==='move'?collectionSubtreeIds(id):new Set();for(const row of collectionTreeRows(true))if(!forbidden.has(row.id))select.add(new Option('　'.repeat(row.depth)+row.name,row.id));select.value=command==='create'?id||'':current?.parentId||'';label.append(select);$('#fields').append(label)}}
function confirmCollectionDelete(id,withItems){closeCollectionMenu();const previewRevision=revision,previewOwner=sessionUser?.id;const ids=collectionSubtreeIds(id),affected=state.items.filter(i=>i.collectionIds?.some(c=>ids.has(c))),shared=affected.filter(i=>i.collectionIds.some(c=>!ids.has(c))),exclusive=affected.length-shared.length;openEditor(withItems?'删除分类和条目':'删除分类',async()=>{if(await collectionCommand(withItems?'deleteItems':'delete',{id,confirmed:true},previewRevision,previewOwner))$('#editor').close()});$('#fields').append(el('p','wide',withItems?`将删除 ${ids.size} 个分类及仅在这些分类中的 ${exclusive} 条资料。另有 ${shared.length} 条资料也属于其他分类，将保留。`:`将删除 ${ids.size} 个分类，保留其中全部 ${affected.length} 条资料。`));$('#saveEditor').textContent='确认删除'}
function isContextKey(event){return event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'}
function showLibraryContext(event,label,entries,origin=event?.currentTarget){
 event?.preventDefault?.();event?.stopPropagation?.();closeCollectionMenu();
 const owner=sessionUser?.id,openedRevision=revision,menu=el('div','collection-context library-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label',label);menu.tabIndex=-1;collectionMenuReturn=origin?.tagName?.toLowerCase()==='div'?origin.querySelector?.('button')||origin:origin;
 function fill(panel,rows,parentButton=null){
  const buttons=[];
  for(const entry of rows){
   if(!entry){const line=el('div','library-context-separator');line.setAttribute('role','separator');panel.append(line);continue}
   const button=btn('',()=>{},'library-context-item'+(entry.danger?' library-danger':''));button.setAttribute('role','menuitem');button.tabIndex=-1;
   append(button,libraryGlyph(entry.icon||'file'),el('span','library-context-label',entry.label));
   button.onfocus=()=>{for(const sibling of panel.children)if(sibling._closeSub&&sibling.children[0]!==button)sibling._closeSub()};
   button.disabled=Boolean(entry.disabled||busy||sessionExpired);button.dataset.uiDisabled=String(button.disabled);buttons.push(button);
   if(entry.children){
    const group=el('div','library-context-group'),sub=el('div','library-context-submenu');sub.setAttribute('role','menu');sub.setAttribute('aria-label',entry.label);sub.hidden=true;button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');button.append(el('span','library-context-arrow','›'));
    const open=focus=>{if(button.disabled)return;for(const sibling of panel.children)if(sibling!==group&&sibling._closeSub)sibling._closeSub();sub.hidden=false;button.setAttribute('aria-expanded','true');const anchor=button.getBoundingClientRect?.(),box=sub.getBoundingClientRect?.();if(anchor&&box){const vw=window.innerWidth,vh=window.innerHeight,left=anchor.right+box.width<=vw-8?anchor.right-2:anchor.left-box.width+2;sub.style.left=Math.max(8,Math.min(left,vw-box.width-8))+'px';sub.style.top=Math.max(8,Math.min(anchor.top-6,vh-box.height-8))+'px'}if(focus)sub._buttons.find(b=>!b.disabled)?.focus()};
    group._closeSub=()=>{sub.hidden=true;button.setAttribute('aria-expanded','false')};button._openSub=open;button._closeSub=group._closeSub;button.onclick=()=>open(true);group.onmouseenter=()=>open(false);group.onmouseleave=group._closeSub;fill(sub,entry.children,button);append(group,button,sub);panel.append(group)
   }else{button.onclick=()=>{if(button.disabled||busy||sessionExpired||owner!==sessionUser?.id)return;if(revision!==openedRevision){closeCollectionMenu(true);notify('资料已变化，请重新打开菜单',true);return}closeCollectionMenu(true);entry.action?.()};panel.append(button)}
  }
  panel._buttons=buttons;
  panel.onkeydown=e=>{
   const enabled=buttons.filter(b=>!b.disabled),index=enabled.indexOf(e.target);
   if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation?.();const next=e.key==='Home'?0:e.key==='End'?enabled.length-1:e.key==='ArrowDown'?(index+1)%enabled.length:(index<0?enabled.length-1:(index-1+enabled.length)%enabled.length);enabled[next]?.focus()}
   else if(e.key==='ArrowRight'&&e.target?._openSub){e.preventDefault();e.stopPropagation?.();e.target._openSub(true)}
   else if(e.key==='ArrowLeft'&&parentButton){e.preventDefault();e.stopPropagation?.();parentButton._closeSub();parentButton.focus()}
   else if(e.key==='Escape'){e.preventDefault();e.stopPropagation?.();closeCollectionMenu(true)}
   else if(e.key==='Tab'){closeCollectionMenu(true)}
  };
 }
 fill(menu,entries);document.body.append(menu);collectionMenu=menu;
 const anchor=origin?.getBoundingClientRect?.(),rect=menu.getBoundingClientRect?.(),width=rect?.width||250,height=rect?.height||entries.length*34;
 const x=event?.clientX||anchor?.left||8,y=event?.clientY||anchor?.bottom||8;
 menu.setAttribute('style','left:'+Math.max(8,Math.min(x,(window.innerWidth||1000)-width-8))+'px;top:'+Math.max(8,Math.min(y,(window.innerHeight||700)-height-8))+'px');
 (menu._buttons.find(b=>!b.disabled)||menu).focus();return menu
}
function openCollectionContext(event,id){
 showLibraryContext(event,'分类操作',[
  {label:'新建子分类…',icon:'folder-add',action:()=>collectionEdit('create',id)},
  {label:'重命名…',icon:'edit',action:()=>collectionEdit('rename',id)},
  {label:'移动到…',icon:'move',action:()=>collectionEdit('move',id)},
  {label:'复制到…',icon:'copy',action:()=>collectionEdit('copy',id)},null,
  {label:'删除分类…',icon:'trash',danger:true,action:()=>confirmCollectionDelete(id,false)},
  {label:'删除分类和条目…',icon:'trash',danger:true,action:()=>confirmCollectionDelete(id,true)}
 ])
}
function openTrashContext(event){
 const ids=state.items.filter(item=>item.deletedAt).map(item=>item.id),entries=[{label:'清空回收站…',icon:'trash',danger:true,disabled:!ids.length,action:()=>purgeLibraryItems(ids)}];
 if(pendingAttachmentCleanup)entries.push(null,{label:'重试清理附件',icon:'restore',action:()=>purgeLibraryItems([])});
 return showLibraryContext(event,'回收站操作',entries)
}
function chooseAttachmentParent(item,attachment){
 const owner=sessionUser?.id,expectedRevision=revision,targets=liveItems().filter(x=>x.id!==item.id);
 if(!targets.length)return;
 openLibraryEditor('更改所属条目',async form=>{if(sessionUser?.id!==owner||revision!==expectedRevision)throw Error('资料或账号已变化，请关闭后重新选择');if(await moveLibraryAttachment(attachment.id,item.id,form.get('itemId')))$('#editor').close()});
 const label=el('label','wide','所属条目'),select=el('select');select.name='itemId';targets.forEach(x=>select.add(new Option(x.title||'未命名条目',x.id)));label.append(select);$('#fields').append(label)
}
function libraryItemCollections(item){return collectionTreeRows(true).map(c=>({label:c.name,icon:'folder',disabled:(item.collectionIds||[]).includes(c.id),action:()=>updateLibraryItem(item.id,x=>{if(!x.collectionIds.includes(c.id))x.collectionIds.push(c.id)},'已添加到“'+c.name+'”')}))}
function openLibraryItemContext(event,id,attachmentId=null){
 event?.preventDefault?.();event?.stopPropagation?.();const item=state.items.find(x=>x.id===id);if(!item)return;
 const rowId=event?.currentTarget?.id,attachment=attachmentId&&(item.attachments||[]).find(a=>a.id===attachmentId);
 selected=id;selectedAttachment=attachment?.id||null;renderLibraryResults();const origin=rowId?$('#'+rowId):event?.currentTarget,entries=[];
 const file=attachment||(item.attachments||[]).find(a=>a.kind!=='link'&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(a.name||a.filename||''));
 if(file&&file.kind!=='link'&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(file.name||file.filename||''))entries.push({label:/\.pdf$/i.test(file.name||file.filename||'')?'打开 PDF 到新标签页':'打开附件到新标签页',icon:/\.pdf$/i.test(file.name||file.filename||'')?'pdf':'file',action:()=>previewAttachment(file)});
 if(file?.kind==='link'&&safeURL(file.url))entries.push({label:'打开网页',icon:'link',action:()=>openCollectedLink(file.url)});
 if(file&&file.kind!=='link')entries.push({label:'下载附件',icon:'download',action:()=>{const a=el('a');a.href='/api/attachments/'+encodeURIComponent(file.id);a.download=file.name||file.filename||'附件';a.click()}});
 if(entries.length)entries.push(null);
 entries.push({label:'在文献库中显示',icon:'library',action:()=>{collection=item.deletedAt?TRASH:'all';query='';tag='';selected=id;selectedAttachment=null;render()}});
 if(item.deletedAt){entries.push(null,{label:attachment?'恢复所属条目':'恢复条目',icon:'restore',action:()=>restoreLibraryItem(id)},{label:attachment?'彻底删除所属条目…':'彻底删除条目…',icon:'trash',danger:true,action:()=>purgeLibraryItems([id])})}
 else{
  if(attachment)entries.push(null,{label:'更改所属条目…',icon:'move',disabled:!liveItems().some(x=>x.id!==id),action:()=>chooseAttachmentParent(item,attachment)},{label:'移到回收站…',icon:'trash',danger:true,action:()=>deleteLibraryAttachment(item,attachment)});
  entries.push(null,{label:'编辑笔记',icon:'note',action:()=>openAttachmentParentSection(item,'笔记','note')});
  const collections=libraryItemCollections(item);if(collections.length)entries.push({label:'添加到分类',icon:'folder-add',children:collections});
  const current=state.collections.find(c=>c.id===collection);if(current)entries.push({label:'从“'+current.name+'”中移除',icon:'folder-remove',action:()=>updateLibraryItem(id,x=>{x.collectionIds=x.collectionIds.filter(c=>c!==current.id)},'已移出当前分类')});
  entries.push(null,{label:attachment?'删除所属条目…':'删除条目…',icon:'trash',danger:true,action:()=>trashLibraryItem(id)})
 }
 return showLibraryContext(event,attachment?'附件操作':'条目操作',entries,origin)
}
document.addEventListener('pointerdown',event=>{if(collectionMenu&&!collectionMenu.contains(event.target))closeCollectionMenu()});
function toggleCollectionFold(id,expanded){
  const wasExpanded=id==='all'?!libraryCollectionsFolded:!foldedCollections.has(id);
  const next=expanded??!wasExpanded;
  if(id==='all')libraryCollectionsFolded=!next;
  else if(next)foldedCollections.delete(id);
  else foldedCollections.add(id);
  nav();
  const row=[...$('#collections').children].find(node=>node.dataset.collectionId===id);
  row?.children[0]?.focus();
}
function nav(){
  const history=$('#history');
  if(history){history.replaceChildren();(state?.items||[]).slice(0,30).forEach(x=>history.append(btn(x.title,()=>{collection='all';query='';tag='';selected=x.id;view='library';render()},'history-item'+(selected===x.id?' active':''))))}
  const n=$('#nav');n.replaceChildren();
  modes[modeOf(view)].views.filter(k=>k!=='web'&&k!=='notes').forEach(k=>n.append(iconRow(icons[k],labels[k],()=>{view=k;render(true)},view===k?'active':'')));
  if(view==='map'&&state){
   const files=state.topics.filter(topic=>!topic.parentId&&topic.canvasKind==='canvas'&&!topic.canvasSourceKind);
   const chain=new Set(canvasAncestors(canvasParent).map(topic=>topic.id));
   const heading=el('div','canvas-file-list-heading');heading.append(el('span','','白板与旧画布'));
   const create=btn('+',()=>{whiteboardForceHome=true;canvasOpen('')},'canvas-file-create');create.setAttribute('aria-label','打开白板列表');create.title='打开白板列表';heading.append(create);n.append(heading);
   const list=el('div','canvas-file-list');list.setAttribute('aria-label','画布文件');
   const all=iconRow(icons.map,'研究白板',()=>{whiteboardForceHome=true;canvasOpen('')},!canvasParent?'active':'');all.setAttribute('aria-current',String(!canvasParent));list.append(all);
   for(const board of files){const row=iconRow(icons.notes,board.title,()=>canvasOpen(board.id),chain.has(board.id)?'active':'');row.title=board.title;row.setAttribute('aria-current',String(chain.has(board.id)));list.append(row)}
   n.append(list);
  }
  const c=$('#collections');c.replaceChildren();
  const inLibrary=view==='library',visibleRows=state&&(!inLibrary||!libraryCollectionsFolded)?collectionTreeRows():[],parents=new Set((state?.collections||[]).map(row=>row.parentId).filter(Boolean)),counts=new Map();
  for(const item of liveItems())for(const id of new Set(item.collectionIds||[]))counts.set(id,(counts.get(id)||0)+1);
  for(const current of [{id:'all',name:inLibrary?'我的文库':'全部条目',depth:-1},...visibleRows]){
    const {id,name}=current,isRoot=id==='all',active=inLibrary&&collection===id,count=isRoot?liveItems().length:counts.get(id)||0;
    const b=btn('',()=>{collection=id;view='library';selected=null;render()},'collection'+(active?' active':''));
    b.title=name;b.setAttribute('aria-current',String(active));
    const label=el('span','collection-label');
    if(inLibrary)label.append(libraryGlyph(isRoot?'library':'folder'));
    label.append(el('span','collection-name',name));append(b,label,el('span','collection-count',count));
    const hasChildren=isRoot?Boolean(state?.collections?.length):parents.has(id),expanded=isRoot?!libraryCollectionsFolded:!foldedCollections.has(id);
    const row=inLibrary?el('div','collection-tree-row'+(active?' active':'')):b;
    row.dataset.collectionId=id;
    if(inLibrary){
      row.dataset.depth=String(current.depth+1);row.setAttribute('style','--collection-depth:'+(current.depth+1));
      if(hasChildren){
        const fold=btn('',()=>toggleCollectionFold(id),'collection-toggle');
        fold.innerHTML=svg('<path d="m9 5 7 7-7 7"/>');fold.setAttribute('aria-label',(expanded?'收起':'展开')+name);fold.setAttribute('aria-expanded',String(expanded));
        fold.onkeydown=event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();toggleCollectionFold(id,event.key==='ArrowRight')}};
        row.append(fold);
      }else{const spacer=el('span','collection-toggle-spacer');spacer.setAttribute('aria-hidden','true');row.append(spacer)}
      row.append(b);
    }else if(!isRoot){
      b.setAttribute('style','padding-left:'+(8+current.depth*14)+'px');
      if(hasChildren){const fold=el('span','collection-fold',expanded?'▾':'▸');fold.setAttribute('role','button');fold.tabIndex=0;fold.onclick=event=>{event?.stopPropagation?.();toggleCollectionFold(id)};fold.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();fold.onclick(event)}};fold.setAttribute('aria-label',(expanded?'收起':'展开')+name);fold.setAttribute('aria-expanded',String(expanded));label.prepend(fold)}
    }
    if(!isRoot)row.oncontextmenu=event=>openCollectionContext(event,id);
    if(inLibrary&&state){libraryDropTarget(row,{kind:'collection',id});if(!isRoot){row.draggable=true;row.ondragstart=event=>startLibraryDrag(event,{kind:'collection',id});row.ondragend=endLibraryDrag}}
    b.onkeydown=event=>{
      if(!isRoot&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'))openCollectionContext(event,id);
      else if(inLibrary&&hasChildren&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){event.preventDefault();toggleCollectionFold(id,event.key==='ArrowRight')}
    };
    c.append(row);
  }
  const trashBox=$('#libraryTrash');trashBox?.replaceChildren();
  if(trashBox&&inLibrary&&state){
    const active=collection===TRASH,row=el('div','collection-tree-row collection-trash-row'+(active?' active':'')),b=btn('',()=>{collection=TRASH;view='library';selected=null;render()},'collection'+(active?' active':'')),label=el('span','collection-label'),spacer=el('span','collection-toggle-spacer');
    spacer.setAttribute('aria-hidden','true');b.title='回收站';b.setAttribute('aria-current',String(active));append(label,libraryGlyph('trash'),el('span','collection-name','回收站'));append(b,label,el('span','collection-count',state.items.filter(x=>x.deletedAt).length));
    row.oncontextmenu=openTrashContext;b.onkeydown=event=>{if(isContextKey(event))openTrashContext(event)};b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-keyshortcuts','Shift+F10');row.dataset.collectionId=TRASH;row.dataset.depth='1';row.setAttribute('style','--collection-depth:1');append(row,spacer,b);libraryDropTarget(row,{kind:'trash'});trashBox.append(row);
  }
}
let libraryDrag=null;
let pendingAttachmentCleanup=0;
function startLibraryDrag(event,drag){if(busy||sessionExpired||!state){event.preventDefault?.();return}event.stopPropagation?.();libraryDrag=drag;try{event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('text/plain',drag.label||'')}catch{}document.body.classList?.add?.('library-dragging')}
function endLibraryDrag(){libraryDrag=null;document.body.classList?.remove?.('library-dragging');document.querySelectorAll('.drop-target').forEach(node=>node.classList.remove('drop-target'))}
function libraryDropAction(target,shift){
  const d=libraryDrag;if(!d||busy||sessionExpired||!state)return null;
  if(d.kind==='item'){
    const item=state.items.find(x=>x.id===d.id);if(!item)return null;const from=state.collections.some(c=>c.id===d.from)?d.from:null,title='“'+(item.title||'未命名条目')+'”';
    if(target.kind==='trash')return item.deletedAt?null:{effect:'move',run:()=>trashLibraryItem(item.id)};
    if(target.kind!=='collection')return null;
    if(target.id==='all'){if(item.deletedAt)return {effect:'move',run:()=>updateLibraryItem(item.id,x=>{delete x.deletedAt},'已恢复'+title)};return from&&item.collectionIds.includes(from)?{effect:'move',run:()=>updateLibraryItem(item.id,x=>{x.collectionIds=x.collectionIds.filter(c=>c!==from)},'已将'+title+'移出当前分类')}:null}
    const name='“'+(state.collections.find(c=>c.id===target.id)?.name||'')+'”';
    if(item.deletedAt)return {effect:'move',run:()=>updateLibraryItem(item.id,x=>{delete x.deletedAt;if(!x.collectionIds.includes(target.id))x.collectionIds.push(target.id)},'已恢复并归入'+name)};
    if(shift&&from&&from!==target.id)return {effect:'move',run:()=>updateLibraryItem(item.id,x=>{x.collectionIds=[...x.collectionIds.filter(c=>c!==from&&c!==target.id),target.id]},'已移到'+name)};
    return item.collectionIds.includes(target.id)?null:{effect:'copy',run:()=>updateLibraryItem(item.id,x=>{x.collectionIds.push(target.id)},'已归入'+name)};
  }
  if(d.kind==='collection'){
    const current=state.collections.find(c=>c.id===d.id);if(!current)return null;
    if(target.kind==='trash')return {effect:'move',run:()=>confirmCollectionDelete(d.id,false)};
    if(target.kind!=='collection')return null;
    const parentId=target.id==='all'?null:target.id;if((current.parentId||null)===parentId||parentId&&collectionSubtreeIds(d.id).has(parentId))return null;
    return {effect:'move',run:()=>collectionCommand('move',{id:d.id,parentId})};
  }
  if(d.kind==='attachment'&&target.kind==='item'){const to=state.items.find(x=>x.id===target.id);return to&&to.id!==d.itemId&&!to.deletedAt?{effect:'move',run:()=>moveLibraryAttachment(d.id,d.itemId,to.id)}:null}
  return null;
}
function libraryDropTarget(node,target){
  node.ondragover=event=>{const action=libraryDropAction(target,event.shiftKey);if(!action)return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect=action.effect;node.classList?.add?.('drop-target')};
  node.ondragleave=event=>{if(!node.contains?.(event.relatedTarget))node.classList?.remove?.('drop-target')};
  node.ondrop=event=>{node.classList?.remove?.('drop-target');const action=libraryDropAction(target,event.shiftKey);if(!action)return;event.preventDefault();event.stopPropagation?.();endLibraryDrag();action.run()};
}
function updateLibraryItem(id,change,message){if(busy||!state)return false;const next=clone(state),item=next.items.find(x=>x.id===id);if(!item)return false;change(item);return mutate(next,message)}
function trashLibraryItem(id){return updateLibraryItem(id,x=>{x.deletedAt=new Date().toISOString()},'已移到回收站，可在回收站恢复')}
function copyLibrarySelection(cut=false){
 if(busy||sessionExpired||!state)return false;
 const item=state.items.find(x=>x.id===selected);if(!item)return false;
 libraryClipboard={item:clone(item),cut,owner:sessionUser?.id,fromCollection:collection};
 notify(cut?'已剪切，按 Ctrl+V 移动':'已复制，按 Ctrl+V 粘贴');return true
}
async function pasteLibraryClipboard(){
 if(busy||sessionExpired||!state||!libraryClipboard)return false;
 const clipboard=libraryClipboard;
 if(clipboard.owner!==sessionUser?.id){libraryClipboard=null;notify('账号已变化，请重新复制或剪切',true);return false}
 if(collection===TRASH){notify('请在文库或收藏集中粘贴',true);return false}
 if(collection!=='all'&&!state.collections.some(x=>x.id===collection)){notify('收藏集不存在',true);return false}
 if(clipboard.cut){
  const next=clone(state),item=next.items.find(x=>x.id===clipboard.item.id);
  if(!item||Boolean(item.deletedAt)!==Boolean(clipboard.item.deletedAt)){notify('条目状态已变化，请重新剪切',true);return false}
  const source=clipboard.fromCollection;
  item.collectionIds=(item.collectionIds||[]).filter(id=>source==='all'||source===TRASH||source===collection||id!==source);
  if(collection!=='all'&&!item.collectionIds.includes(collection))item.collectionIds.push(collection);
  delete item.deletedAt;
  if(JSON.stringify(next)===JSON.stringify(state)){libraryClipboard=null;notify('条目已在当前位置');return true}
  if(await mutate(next,'已移动')){if(libraryClipboard===clipboard)libraryClipboard=null;selected=item.id;selectedAttachment=null;render();return true}return false
 }
 const item=clone(clipboard.item);item.id=uid();item.title=(item.title||'未命名条目')+' 副本';
 item.collectionIds=collection!=='all'?[collection]:[];item.attachments=[];item.versions=[];delete item.deletedAt;
 item.provenance={source:'manual',retrievedAt:new Date().toISOString()};item.ai={status:'not_connected'};
 const next=clone(state);next.items.unshift(item);
 if(await mutate(next,'已粘贴')){selected=item.id;selectedAttachment=null;render();return true}return false
}
async function undoLibraryChange(){
 if(busy||sessionExpired||canvasGeometryStatus().pending||!libraryUndoStack.length)return false;
 const snapshot=libraryUndoStack.at(-1);
 if(snapshot.afterRevision!==revision||snapshot.owner!==sessionUser?.id){libraryUndoStack=[];canvasRuntime?.refreshHistory?.();notify('资料或账号已变化，撤销记录已清除',true);return false}
 const current={state:clone(state),revision,owner:sessionUser?.id};
 libraryUndoStack.pop();libraryUndoBusy=true;
 try{
  const restoreCanvasGroupIndexes=canvasHistoryRestoreGroupIndexes(state,snapshot.state);
  const ok=await mutate(snapshot.state,'已撤销上一步',{restoreCanvasGroupIndexes});
  if(ok){current.afterRevision=revision;libraryRedoStack.push(current);if(libraryRedoStack.length>30)libraryRedoStack.shift();if(libraryUndoStack.length)libraryUndoStack.at(-1).afterRevision=revision}
  return ok;
 }finally{libraryUndoBusy=false;canvasRuntime?.refreshHistory?.()}
}
async function redoLibraryChange(){
 if(busy||sessionExpired||canvasGeometryStatus().pending||!libraryRedoStack.length)return false;
 const snapshot=libraryRedoStack.at(-1);
 if(snapshot.owner!==sessionUser?.id){libraryRedoStack=[];canvasRuntime?.refreshHistory?.();notify('账号已变化，重做记录已清除',true);return false}
 if(snapshot.afterRevision!==revision){libraryRedoStack=[];canvasRuntime?.refreshHistory?.();return false}
 const current={state:clone(state),revision,owner:sessionUser?.id};
 libraryRedoStack.pop();libraryUndoBusy=true;
 try{
  const ok=await mutate(snapshot.state,'已重做下一步');
  if(ok){current.afterRevision=revision;libraryUndoStack.push(current);if(libraryUndoStack.length>30)libraryUndoStack.shift();if(libraryRedoStack.length)libraryRedoStack.at(-1).afterRevision=revision}
  return ok;
 }finally{libraryUndoBusy=false;canvasRuntime?.refreshHistory?.()}
}
function restoreLibraryItem(id){return updateLibraryItem(id,x=>{delete x.deletedAt},'已恢复')}
async function purgeLibraryItems(ids){
 if(busy||sessionExpired||!state||!Array.isArray(ids)||(!ids.length&&!pendingAttachmentCleanup))return false;
 const owner=sessionUser?.id,expectedRevision=revision,targets=[...new Set(ids)];
 if(targets.some(id=>!state.items.some(x=>x.id===id&&x.deletedAt))){notify('删除范围已变化，请重新查看回收站',true);return false}
 const one=targets.length===1&&state.items.find(x=>x.id===targets[0]);
 if(targets.length&&!confirm(one?'彻底删除“'+(one.title||'未命名条目')+'”及其未被其他条目使用的附件？此操作无法撤销。':'彻底删除回收站中的 '+targets.length+' 个条目及其未被其他条目使用的附件？此操作无法撤销。'))return false;
 if(sessionExpired||sessionUser?.id!==owner||revision!==expectedRevision)return false;
 lock(true);
 try{
  const result=await api('/api/trash/purge',{method:'POST',body:JSON.stringify({itemIds:targets,revision:expectedRevision,confirmed:true})});
  if(sessionExpired||sessionUser?.id!==owner)return false;
  const verified=await verifyLibraryMutation(result,owner);
  state=verified.state;revision=verified.revision;pendingAttachmentCleanup=Number.isInteger(verified.cleanupPending)&&verified.cleanupPending>=0?verified.cleanupPending:Number.isInteger(result.cleanupPending)&&result.cleanupPending>=0?result.cleanupPending:result.complete===true?0:-1;
  for(const id of targets)libraryDrafts.delete(id);
  render();notify(pendingAttachmentCleanup?'条目已移除，部分附件尚未清理完成，请在回收站重试清理。':'已彻底删除',pendingAttachmentCleanup!==0);return !pendingAttachmentCleanup;
 }catch(error){notify(error.message+' 请刷新回收站核实清理状态。',true);return false}finally{lock(false)}
}
async function moveLibraryAttachment(attachmentId,fromItemId,toItemId){if(busy||sessionExpired||!state)return false;const owner=sessionUser?.id,target=state.items.find(x=>x.id===toItemId);lock(true);try{const result=await api('/api/attachments/move',{method:'POST',body:JSON.stringify({attachmentId,fromItemId,toItemId,revision})});if(sessionExpired||sessionUser?.id!==owner)return false;const verified=await verifyLibraryMutation(result,owner);state=verified.state;revision=verified.revision;if(selectedAttachment===attachmentId)selected=toItemId;render();notify('附件已移到“'+(target?.title||'未命名条目')+'”');return true}catch(e){notify(e.message,true);return false}finally{lock(false)}}
async function deleteLibraryAttachment(item,attachment){
 if(busy||sessionExpired||!state)return false;
 const owner=sessionUser?.id,expectedRevision=revision;
 if(!confirm('将附件“'+(attachment.name||attachment.filename||'附件')+'”移到回收站？恢复后作为独立文件。'))return false;
 if(sessionExpired||sessionUser?.id!==owner||revision!==expectedRevision)return false;
 libraryUndoStack=[];lock(true);
 try{
  const result=await api('/api/attachments/delete',{method:'POST',body:JSON.stringify({attachmentId:attachment.id,itemId:item.id,revision:expectedRevision})});
  if(sessionExpired||sessionUser?.id!==owner)return false;
  const verified=await verifyLibraryMutation(result,owner);state=verified.state;revision=verified.revision;selected=item.id;selectedAttachment=null;render();notify('附件已移到回收站');return true;
 }catch(e){notify('附件移动结果尚未核实，请刷新资料库后查看回收站。',true);return false}finally{lock(false)}
}
function title(name,sub,action){return append(el('div','titleline'),el('h1','',name),action)}
function empty(){return el('div','empty')}
let lastRenderedView=null,lastRenderedPage=null,pageAnimator=null,motionCards=[];
const restoreMotionCards=()=>{for(const [node,old] of motionCards)node.style.viewTransitionName=old;motionCards=[]};
import('/page-motion.mjs?v=558076cb705c6466').then(({createPageMotion,markVisibleCards})=>{
 pageAnimator=createPageMotion(document,{prepare(kind){restoreMotionCards();if(kind==='canvas')motionCards=markVisibleCards($('#content'),innerWidth,innerHeight)},finish:restoreMotionCards});
}).catch(()=>{});
function render(allowMotion=false){
 const next=view==='map'?'map/'+canvasParent:view;
 const animate=allowMotion===true&&!!state&&lastRenderedPage!==null&&next!==lastRenderedPage&&!document.querySelector('dialog[open]')&&!previewModule?.isPreviewOpen?.();
 const kind=view==='map'&&lastRenderedView==='map'?'canvas':'section';
 const update=()=>{renderNow();if(state)lastRenderedPage=view==='map'?'map/'+canvasParent:view;else lastRenderedPage=null};
 if(pageAnimator)return pageAnimator(update,{animate,kind});
 return update();
}
function renderNow(){canvasNoteTrackNavigation();if(canvasRuntime&&!canvasRuntime.matches?.())canvasDispose?.();canvasSyncMemory();if(view!==lastRenderedView){previewGeneration++;previewModule?.showLibrary()}disposeAttachmentInfo();closeReferenceCard();closeCollectionMenu();rememberView();const mode=modeOf(view);modeViews[mode]=view;nav();renderLibraryTags();modeSwitch();renderNoteList();$('#breadcrumb').textContent='我的工作空间　/　'+modes[mode].label+'　/　'+labels[view];document.body.dataset.view=view;document.body.dataset.mode=mode;window.closeMobileSidebar?.();const p=$('#content');if(state&&view==='map'&&canvasRuntime?.reconcile?.(p)){rememberReading();lastRenderedView=view;return}canvasDispose?.();p.replaceChildren();p.classList.remove('research-page','project-page');if(!state)return;if(view==='library')library(p);if(view==='topics')showProjects(p);if(view==='map')map(p);if(view==='subscriptions')subscriptions(p);if(view==='bulletin')bulletin(p);if(view==='journals')legacySubscriptions(p);if(view==='wechat')renderWechat(p);if(view==='notes')notes(p);if(view==='web')webReader(p);rememberReading();if(lastRenderedView!==null&&lastRenderedView!==view){try{window.scrollTo?.(0,0)}catch{}}lastRenderedView=view}
const WEB_HISTORY_LIMIT=100,WEB_WINDOW_NAME='_blank',WEB_FRAME_SANDBOX='allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads';
let webHistory={entries:[],index:-1},webWindow=null,webProbe=0;
function webTarget(){return webHistory.index<0?null:webHistory.entries[webHistory.index]}
function webCanGoBack(){return webHistory.index>0}
function webCanGoForward(){return webHistory.index>=0&&webHistory.index<webHistory.entries.length-1}
function webWindowOpen(){try{return !!webWindow&&!webWindow.closed}catch{return false}}
function webWindowFeatures(){const s=globalThis.screen||{},aw=s.availWidth||1280,ah=s.availHeight||800,w=Math.round(Math.min(1200,Math.max(480,aw*.5))),h=Math.round(ah*.9);return `popup,width=${w},height=${h},left=${(s.availLeft||0)+aw-w},top=${(s.availTop||0)+Math.round((ah-h)/2)}`}
function showWebPage(url,quiet=false){
 let fresh=false;
 if(!webWindowOpen()){let candidate;try{candidate=window.open?.('about:blank',WEB_WINDOW_NAME,webWindowFeatures());if(!candidate){if(!quiet)notify('浏览器拦截了弹出窗口，请允许本站打开弹出窗口后重试',true);return false}candidate.opener=null;if(candidate.opener!==null)throw Error('无法隔离窗口');webWindow=candidate;fresh=true}catch{try{candidate?.close()}catch{}if(!quiet)notify('无法安全打开窗口，请在新标签页打开网址',true);return false}}
 try{webWindow.location.href=url}catch{if(fresh){const failed=webWindow;webWindow=null;try{failed?.close()}catch{}}if(!quiet)notify('无法控制该窗口，请重新打开或使用新标签页',true);return false}
 try{webWindow.focus?.()}catch{}return true
}
function webNavigate(url,mode){const entries=webHistory.entries.slice(0,webHistory.index+1).concat({url,mode});if(entries.length>WEB_HISTORY_LIMIT)entries.splice(0,entries.length-WEB_HISTORY_LIMIT);webHistory={entries,index:entries.length-1}}
function webShow(entry){
 const request=++webProbe;entry.mode='checking';render();
 api('/api/web/frame?url='+encodeURIComponent(entry.url)).then(r=>r?.embed===true,()=>false).then(embed=>{if(request!==webProbe||webTarget()!==entry)return;entry.mode=embed?'frame':'window';if(!embed)showWebPage(entry.url,true);if(view==='web')render()});
}
function webReaderURL(value){
 const raw=String(value||'').trim();if(!raw||raw.startsWith('/')||raw.length>4096||/[\u0000-\u0020\u007f\\]/.test(raw))throw Error('请输入完整的 HTTPS 网页地址');
 const address=/^[a-z][a-z0-9+.-]*:/i.test(raw)?raw:'https://'+raw;
 let url;try{url=new URL(address)}catch{throw Error('请输入完整的 HTTPS 网页地址')}
 if(url.protocol!=='https:'||url.username||url.password)throw Error('仅支持不含账号密码的 HTTPS 地址');
 const own=globalThis.location?.origin;if(!own||url.origin===own)throw Error('请打开 KnowHow 以外的网页');
 const host=url.hostname.toLowerCase().replace(/\.$/,'');if(!host.includes('.')||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||host.startsWith('[')||/^\d+\.\d+\.\d+\.\d+$/.test(host))throw Error('请使用公开网站的域名');
 return url.href;
}
function clearWebReader(){const previous=webWindow;webWindow=null;webProbe++;webHistory={entries:[],index:-1};try{previous?.close()}catch{}const input=$('#webAddress');if(input)input.value=''}
function openWebAddress(value,popup=false){
 if(sessionExpired||busy)return;let url;try{url=webReaderURL(value)}catch(error){notify(error.message,true);return}
 if(popup){if(!showWebPage(url))return;webProbe++;if(webTarget()?.url===url)webTarget().mode='window';else webNavigate(url,'window');view='web';render();return}
 if(webTarget()?.url!==url)webNavigate(url,'checking');
 view='web';webShow(webTarget());
}
function openCollectedLink(url){let target;try{target=webReaderURL(url)}catch{const a=link('',url);a.click?.();return}openWebAddress(target)}
function routeToBrowser(a,url){if(!a.href)return a;a.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.button)return;try{webReaderURL(url)}catch{return}e.preventDefault();openCollectedLink(url)};return a}
function webLink(txt,url){return routeToBrowser(link(txt,url),url)}
function stepWebAddress(delta){
 if(sessionExpired||busy||!Number.isInteger(delta)||Math.abs(delta)!==1)return;
 if(delta<0?!webCanGoBack():!webCanGoForward())return;
 const entry=webHistory.entries[webHistory.index+delta];
 if(entry.mode==='window'){if(!showWebPage(entry.url))return;webProbe++;webHistory={...webHistory,index:webHistory.index+delta};render();return}
 webHistory={...webHistory,index:webHistory.index+delta};webShow(entry);
}
function reloadWebAddress(){if(sessionExpired||busy)return;const target=webTarget();if(!target)return;if(target.mode!=='window')webShow(target);else if(showWebPage(target.url))render()}
function popoutWebAddress(){if(sessionExpired||busy)return;const target=webTarget();if(target&&showWebPage(target.url)){webProbe++;target.mode='window';render()}}
function focusWebWindow(){if(webWindowOpen()){try{webWindow.focus?.()}catch{notify('无法切换到窗口，请在浏览器中选择该窗口',true)}}else popoutWebAddress()}
function webWindowStatus(){return webWindowOpen()?'网页已在新窗口中打开。':'该网站不允许在此显示，请在新窗口打开。'}
function copyWebAddress(){const target=webTarget(),clipboard=globalThis.navigator?.clipboard;if(!target)return;if(!clipboard){notify('无法复制网址',true);return}clipboard.writeText(target.url).then(()=>notify('已复制网址'),()=>notify('无法复制网址',true))}
function webIconButton(icon,label,id,fn){const b=btn('',fn,'web-icon');b.innerHTML=icon;b.id=id;b.setAttribute('aria-label',label);b.title=label;return b}
function webMenu(target){
 const menu=el('details','web-menu'),summary=el('summary','web-icon');summary.innerHTML=icons.more;summary.setAttribute('aria-label','更多操作');summary.title='更多操作';menu.append(summary);
 const list=el('div','web-menu-list'),item=(label,fn,id)=>{const b=btn(label,()=>{menu.open=false;fn()},'text-btn');b.disabled=!target;if(id)b.id=id;return b};
 append(list,item('重新加载',reloadWebAddress,'webMenuReload'),item('复制 URL',copyWebAddress,'webCopy'),item('在新窗口打开',popoutWebAddress,'webMenuPopout'));
 if(target){const tab=link('在新标签页打开',target.url);tab.id='webExternal';tab.className='web-external';tab.referrerPolicy='no-referrer';tab.onclick=()=>{menu.open=false};list.append(tab)}
 append(list,el('div','web-menu-separator'),item('关闭网页',()=>{clearWebReader();render()},'webClose'));
 menu.append(list);return menu
}
function webReader(p){
 const target=webTarget(),url=target?.url;
 const form=el('form','web-toolbar'),input=el('input');
 input.id='webAddress';input.type='text';input.inputMode='url';input.placeholder='输入网址，如 example.com';input.value=url||'';input.autocomplete='off';input.spellcheck=false;input.enterKeyHint='go';
 input.setAttribute('aria-label','要打开的 HTTPS 地址');
 const back=webIconButton(icons.back,'上一个提交的地址','webBack',()=>stepWebAddress(-1)),forward=webIconButton(icons.forward,'下一个提交的地址','webForward',()=>stepWebAddress(1));
 back.disabled=!webCanGoBack();forward.disabled=!webCanGoForward();
 const reload=webIconButton(icons.reload,'重新加载','webReload',reloadWebAddress);reload.disabled=!target;
 const popout=webIconButton(icons.popout,'在新窗口打开','webPopout',popoutWebAddress);popout.disabled=!target;
 form.onsubmit=event=>{event.preventDefault();openWebAddress(input.value)};
 append(form,append(el('div','web-controls'),back,forward,reload),input,popout,webMenu(target));const shell=el('div','web-shell');shell.append(form);
 if(url&&!sessionExpired&&target.mode==='frame'){
  const frame=el('iframe','web-frame');frame.id='webFrame';frame.src=url;frame.title='网页：'+url;frame.referrerPolicy='no-referrer';frame.setAttribute('sandbox',WEB_FRAME_SANDBOX);frame.setAttribute('allow','fullscreen');
  shell.append(frame);p.append(shell);return
 }
 const panel=el('div','web-empty');
 if(!url||sessionExpired)panel.append(el('p','','输入网址后按回车打开网页'));
 else if(target.mode==='checking')panel.append(el('p','','正在打开…'));
 else{const open=webWindowOpen(),status=el('p','web-hint',webWindowStatus());status.id='webPopupStatus';append(panel,el('p','web-current',url),status,btn(open?'切换到窗口':'在新窗口打开',focusWebWindow,'outline'))}
 shell.append(panel);p.append(shell);
}
let noteDraft=null,noteTimer=null,noteSaving=false,noteQuery='',noteSource=false,activeNoteId=null;
const noteFence=/^ {0,3}(`{3,}|~{3,})(.*)$/,noteListLine=/^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/;
function noteFenceStart(line){const match=String(line||'').match(noteFence);return match&&!(match[1][0]==='`'&&match[2].includes('`'))?{marker:match[1],info:match[2].trim()}:null}
function noteFenceEnd(line,opening){const match=/^ {0,3}(`+|~+)[ \t]*$/.exec(String(line||''));return Boolean(opening&&match&&match[1][0]===opening.marker[0]&&match[1].length>=opening.marker.length)}
function noteLineType(line){if(noteFenceStart(line))return 'code';if(/^\$\$\s*$/.test(line))return 'math';if(/^#{1,6}(\s|$)/.test(line))return 'heading';if(/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line))return 'hr';if(/^\s{0,3}>/.test(line))return 'quote';if(noteListLine.test(line))return 'list';if(/^\s*\|/.test(line))return 'table';return 'paragraph'}
function noteBlocks(text){
 const lines=String(text??'').replace(/\r\n?/g,'\n').split('\n'),blocks=[];let i=0;
 while(i<lines.length){
  const line=lines[i],type=noteLineType(line);if(!line.trim()){i++;continue}
  const start=i;
  if(type==='code'||type==='math'){const close=type==='code'?noteFenceStart(line):'$$';i++;while(i<lines.length&&!(type==='code'?noteFenceEnd(lines[i],close):/^\$\$\s*$/.test(lines[i])))i++;i=Math.min(i+1,lines.length)}
  else if(type==='heading'||type==='hr')i++;
  else if(type==='quote'||type==='table')while(i<lines.length&&lines[i].trim()&&noteLineType(lines[i])===type)i++;
  else if(type==='list')while(i<lines.length&&lines[i].trim()&&(noteLineType(lines[i])==='list'||/^\s+\S/.test(lines[i])))i++;
  else{i++;while(i<lines.length&&lines[i].trim()&&noteLineType(lines[i])==='paragraph')i++}
  blocks.push(lines.slice(start,i).join('\n'))
 }
 return blocks
}
const noteJoin=blocks=>blocks.filter(b=>b.trim()).join('\n\n');
function notePlain(line){return String(line||'').replace(/^#{1,6}\s+|^\s*>\s*|^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/,'').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\*\*|~~|==|`|\*|(?<![A-Za-z0-9])__?|__?(?![A-Za-z0-9])/g,'').trim()}
function noteTitle(body){const line=String(body||'').split('\n').find(l=>l.trim()&&!noteFence.test(l))||'';return notePlain(line).slice(0,60)||'无标题笔记'}
function noteWords(body){const text=String(body||'').replace(/```[^\n]*|[#>*_~`|=\-\[\]()!]/g,' ');return (text.match(/[㐀-鿿豈-﫿]/g)||[]).length+(text.replace(/[㐀-鿿豈-﫿]/g,' ').match(/[A-Za-z0-9À-ɏ]+/g)||[]).length}
function findReaderAttachment(id){
 for(const item of liveItems()){
  const file=item.attachments?.find(a=>a.id===id&&a.kind!=='link'&&!a.deletedAt);
  if(file)return file;
 }
}
function noteLink(label,href,nodes){
 if(href.startsWith('knowhow-source:')){
  const link=el('a','note-link');append(link,...nodes);link.href='#';link.title='定位 PDF 原文';
  link.onclick=e=>{
   e.preventDefault();e.stopPropagation();
   try{
    const {id,page,indices,rects}=JSON.parse(decodeURIComponent(href.slice(15)));
    const file=findReaderAttachment(id);
    if(!file)throw Error('原附件已移除');
    if(!Number.isSafeInteger(page)||page<1)throw Error('原文页码无效');
    const anchor={page};
    if(Array.isArray(indices))anchor.indices=indices.filter(i=>Number.isSafeInteger(i)&&i>=0);
    if(Array.isArray(rects))anchor.rects=rects.filter(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite));
    void previewAttachment(file,anchor);
   }catch(error){notify(error.message,true)}
  };
  return link;
 }
const a=el('a','note-link');append(a,...nodes);const safe=safeURL(href);if(safe){a.href=safe;a.target='_blank';a.rel='noopener noreferrer';a.title=safe+'（Ctrl/⌘ + 点击打开）';a.onclick=e=>{if(!(e.ctrlKey||e.metaKey))e.preventDefault()}}else a.className='note-link note-link-invalid';return a}
function noteImage(alt,href){
 const safe=safeURL(href);if(!safe)return noteLink(alt,href,['🖼 '+(alt||'图片')]);
 const normalized=safe.startsWith('http://')?'https://'+safe.slice(7):safe,wrap=el('span','note-image-wrap'),img=el('img','note-image');
 img.src=normalized;img.alt=alt||'';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
 const fallback=noteLink(alt,normalized,['🖼 '+(alt||'图片')]);fallback.classList?.add?.('note-image-fallback');fallback.hidden=true;
 img.onerror=()=>{img.hidden=true;fallback.hidden=false};
 wrap.append(img,fallback);return wrap
}
function noteInline(text){
 const out=[];let buffer='',i=0;const flush=()=>{if(buffer){out.push(buffer);buffer=''}},s=String(text??'');
 const rules=[
  [/^\\([\\`*_~=\[\]()#>!|+\-.])/,m=>m[1]],
  [/^(`+)([\s\S]*?[^`])\1(?!`)/,m=>el('code','',m[2].replace(/^ (.*) $/,'$1'))],
  [/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/,m=>noteImage(m[1],m[2])],
  [/^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/,m=>noteLink(m[1],m[2],noteInline(m[1]))],
  [/^<(https?:\/\/[^>\s]+)>/,m=>noteLink(m[1],m[1],[m[1]])],
  [/^https?:\/\/[^\s<>()]+[^\s<>().,;:!?，。；：！？）」』]/,m=>noteLink(m[0],m[0],[m[0]])],
  [/^(\*\*|__)(?=\S)([\s\S]*?\S)\1/,m=>append(el('strong'),...noteInline(m[2]))],
  [/^~~(?=\S)([\s\S]*?\S)~~/,m=>append(el('del'),...noteInline(m[1]))],
  [/^==(?=\S)([\s\S]*?\S)==/,m=>append(el('mark'),...noteInline(m[1]))],
  [/^\*(?=\S)([\s\S]*?\S)\*/,m=>append(el('em'),...noteInline(m[1]))],
  [/^_(?=\S)([\s\S]*?\S)_(?![A-Za-z0-9])/,m=>append(el('em'),...noteInline(m[1]))]
 ];
 while(i<s.length){
  const rest=s.slice(i);let hit=null;
  if(s[i]==='_'&&/[A-Za-z0-9]/.test(s[i-1]||'')){buffer+=s[i++];continue}
  if('\\`*_~=[!<h'.includes(s[i]))for(const [re,make] of rules){const m=rest.match(re);if(m){hit=[m[0].length,make(m)];break}}
  if(hit){flush();typeof hit[1]==='string'?buffer+=hit[1]:out.push(hit[1]);i+=hit[0]}else buffer+=s[i++]
 }
 flush();return out
}
function noteLines(text){const out=[];String(text).split('\n').forEach((line,i)=>{if(i)out.push(el('br'));out.push(...noteInline(line))});return out}
function noteTable(src){
 const rows=src.split('\n').map(r=>r.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(c=>c.trim().replace(/\\\|/g,'|')));
 if(rows.length<2||!rows[1].every(c=>/^:?-{1,}:?$/.test(c)))return null;
 const align=rows[1].map(c=>c.startsWith(':')&&c.endsWith(':')?'center':c.endsWith(':')?'right':''),table=el('table','note-table'),head=el('thead'),body=el('tbody');
 const row=(cells,tag)=>{const tr=el('tr');align.forEach((a,i)=>{const cell=append(el(tag),...noteInline(cells[i]??''));if(a)cell.style&&(cell.style.textAlign=a);tr.append(cell)});return tr};
 head.append(row(rows[0],'th'));rows.slice(2).forEach(r=>body.append(row(r,'td')));append(table,head,body);return table
}
function noteList(src,index){
 const root={indent:-1,list:null,item:null},stack=[root];let lineNo=0;
 for(const line of src.split('\n')){
  const m=line.match(noteListLine),at=lineNo++;
  if(!m){const host=stack.at(-1).item;if(host)host.append(el('br'),...noteInline(line.trim()));continue}
  const indent=m[1].replace(/\t/g,'  ').length,ordered=/\d/.test(m[2]);
  while(stack.length>1&&indent<stack.at(-1).indent)stack.pop();
  let level=stack.at(-1);
  if(level===root||indent>level.indent){const list=el(ordered?'ol':'ul','note-list');if(ordered&&parseInt(m[2])!==1)list.setAttribute('start',String(parseInt(m[2])));(level.item||(level===root?null:level.item))?.append(list);level={indent,list,item:null};if(stack.length===1)root.list=list;stack.push(level)}
  const li=el('li'),task=m[3];
  if(task){li.className='note-task';const box=el('input');box.type='checkbox';box.checked=/x/i.test(task);box.setAttribute('aria-label','完成状态');if(index<0)box.disabled=true;box.onmousedown=e=>e.stopPropagation();box.onclick=e=>{e.stopPropagation();toggleNoteTask(index,at)};li.append(box)}
  li.append(...noteInline(line.slice(m[0].length)));level.list.append(li);level.item=li
 }
 return root.list||el('ul','note-list')
}
function toggleNoteTask(index,line){if(!noteDraft||noteComposing()||index<0||typeof noteDraft.blocks[index]!=='string')return;const lines=noteDraft.blocks[index].split('\n');lines[line]=lines[line].replace(/\[( |x|X)\]/,m=>m==='[ ]'?'[x]':'[ ]');noteDraft.blocks[index]=lines.join('\n');noteChanged();renderNoteBody()}
function noteBlockView(src,index){
 const type=noteLineType(src.split('\n')[0]);let node;
 if(!src.trim()){node=el('p','note-empty-line');node.append(el('br'))}
 else if(type==='heading'){const m=src.match(/^(#{1,6})\s*(.*)$/);node=append(el('h'+m[1].length),...noteInline(m[2].replace(/\s+#+\s*$/,'')))}
 else if(type==='hr')node=el('hr');
 else if(type==='code'||type==='math'){const lines=src.split('\n'),fence=lines[0],closed=lines.length>1&&(type==='math'?/^\$\$\s*$/.test(lines.at(-1)):noteFenceEnd(lines.at(-1),noteFenceStart(fence)));node=el('pre',type==='math'?'note-code note-math':'note-code');const lang=type==='code'?noteFenceStart(fence).info:'公式';if(lang)node.append(el('span','note-code-lang',lang));node.append(el('code','',lines.slice(1,closed?-1:undefined).join('\n')))}
 else if(type==='quote'){node=el('blockquote');noteBlocks(src.split('\n').map(l=>l.replace(/^\s{0,3}>\s?/,'')).join('\n')).forEach(b=>node.append(noteBlockView(b,-1)))}
 else if(type==='list')node=noteList(src,index);
 else if(type==='table')node=noteTable(src)||append(el('p'),...noteLines(src));
 else node=append(el('p'),...noteLines(src));
 return node
}
function openNoteDraft(note,isNew=false){noteDraft={id:note.id,owner:sessionUser?.id,epoch:sessionEpoch,base:clone(note),body:note.body,blocks:noteBlocks(note.body),active:-1,caret:0,isNew,dirty:false,generation:0,error:'',conflict:false};if(!noteDraft.blocks.length)noteDraft.blocks=[''];activeNoteId=note.id;noteOutlineActive=-1}
function normalizeNoteBlocks(keep=noteDraft.active){const next=[];let active=-1;noteDraft.blocks.forEach((b,i)=>{if(i===keep){active=next.length;next.push(b)}else next.push(...noteBlocks(b))});if(!next.length)next.push('');noteDraft.blocks=next;noteDraft.active=active;return active}
function activateNoteBlock(i,caret){if(!noteDraft||noteComposing())return;const keep=normalizeNoteBlocks(i);noteDraft.caret=Math.max(0,Math.min(caret??noteDraft.blocks[keep].length,noteDraft.blocks[keep].length));renderNoteBody()}
function leaveNoteBlock(){if(!noteDraft||noteComposing()||noteDraft.active<0)return;normalizeNoteBlocks(-1);renderNoteBody()}
function noteSetBlocks(blocks,active,caret){if(!noteDraft||noteComposing())return;noteDraft.blocks=blocks.length?blocks:[''];noteDraft.active=active;noteDraft.caret=caret;noteChanged();renderNoteBody()}
function noteCaretFromPoint(e,node,src){try{const r=document.caretRangeFromPoint?.(e.clientX,e.clientY)||(()=>{const p=document.caretPositionFromPoint?.(e.clientX,e.clientY);return p&&{startContainer:p.offsetNode,startOffset:p.offset}})();if(!r||!node.contains?.(r.startContainer))return src.length;const walker=document.createTreeWalker(node,4);let before='',t;while((t=walker.nextNode())){if(t===r.startContainer){before+=t.nodeValue.slice(0,r.startOffset);break}before+=t.nodeValue}let at=0;for(const ch of before.replace(/\s+/g,'')){const found=src.indexOf(ch,at);if(found<0)break;at=found+1}return at}catch{return src.length}}
function noteBlockClass(src){return 'note-input note-input-'+noteLineType(src.split('\n')[0])+(/^#{1,6}\s/.test(src)?' note-input-h'+src.match(/^#+/)[0].length:'')}
function fitNoteInput(t){if(!t.style)return;t.style.height='auto';t.style.height=t.scrollHeight+'px'}
function noteComposing(draft=noteDraft){return Boolean(draft?.composing?.isConnected&&draft.composing===noteInput)}
function noteEditorCurrent(draft,input){return noteDraft===draft&&draft.owner===sessionUser?.id&&draft.epoch===sessionEpoch&&!sessionExpired&&view==='notes'&&input===noteInput&&input.isConnected}
function bindNoteComposition(input,draft){input.addEventListener('compositionstart',()=>{if(!noteEditorCurrent(draft,input))return;draft.composing=input;globalThis.clearTimeout?.(noteTimer)});input.addEventListener('compositionend',()=>{if(draft.composing===input)draft.composing=null;if(noteEditorCurrent(draft,input))input.oninput?.()})}
function renderNoteBody(){
 const page=$('#notePage'),draft=noteDraft;if(!page||!draft)return;if(noteComposing(draft)&&page.contains(noteInput))return;page.replaceChildren();noteInput=null;draft.composing=null;page.oncontextmenu=openNoteEditMenu;
 if(noteSource){const t=el('textarea','note-source');noteInput=t;t.value=noteDraft.body;t.spellcheck=false;t.setAttribute('aria-label','Markdown 源代码');t.oninput=()=>{if(!noteEditorCurrent(draft,t))return;draft.blocks=[t.value];noteChanged()};t.onkeydown=e=>noteShortcut(e,t);bindNoteComposition(t,draft);page.append(t);t.focus?.();return}
 let focusInput=null;
 noteDraft.blocks.forEach((src,i)=>{
  if(i===noteDraft.active){const t=el('textarea',noteBlockClass(src));t.value=src;t.rows=1;t.spellcheck=false;t.placeholder=noteDraft.blocks.length===1?'开始书写…':'';t.setAttribute('aria-label','编辑段落 Markdown');t.oninput=()=>{if(!noteEditorCurrent(draft,t))return;draft.blocks[i]=t.value;t.className=noteBlockClass(t.value);fitNoteInput(t);noteChanged()};t.onkeydown=e=>noteKey(e,t,i);bindNoteComposition(t,draft);t.onblur=()=>{setTimeout(()=>{if(noteEditorCurrent(draft,t)&&!noteComposing(draft)&&!noteMenu?.editor&&draft.active===i&&document.activeElement!==t)leaveNoteBlock()},0)};page.append(t);focusInput=noteInput=t;return}
  const node=noteDraft.blocks.length===1&&!src.trim()?el('p','note-placeholder','开始书写…'):noteBlockView(src,i);node.classList?.add?.('note-block');if(node.dataset)node.dataset.block=String(i);node.onmousedown=e=>{if(e.target?.closest?.('a')&&(e.ctrlKey||e.metaKey))return;e.preventDefault();activateNoteBlock(i,noteCaretFromPoint(e,node,src))};page.append(node)
 });
 const tail=el('div','note-tail');tail.setAttribute('aria-hidden','true');tail.onmousedown=e=>{e.preventDefault();if(e.button===2||noteComposing())return;const last=noteDraft.blocks.length-1;if(noteDraft.blocks[last].trim()){noteDraft.blocks.push('');activateNoteBlock(last+1,0)}else activateNoteBlock(last,0)};page.append(tail);
 if(focusInput){fitNoteInput(focusInput);focusInput.focus?.();focusInput.setSelectionRange?.(noteDraft.caret,noteDraft.caret)}
}
function noteWrap(t,before,after=before,placeholder=''){if(!noteEditorCurrent(noteDraft,t)||noteComposing())return;const a=t.selectionStart,b=t.selectionEnd,sel=t.value.slice(a,b)||placeholder;t.value=t.value.slice(0,a)+before+sel+after+t.value.slice(b);t.setSelectionRange?.(a+before.length,a+before.length+sel.length);t.oninput?.()}
function noteShortcut(e,t){
 if(e.isComposing||noteComposing()||e.keyCode===229)return false;
 const mod=(e.ctrlKey||e.metaKey)&&!e.altKey,k=String(e.key||'').toLowerCase();if(!mod)return false;
 if(k==='s'){e.preventDefault();globalThis.clearTimeout?.(noteTimer);saveNote();return true}
 if(k==='/'){e.preventDefault();e.stopPropagation?.();toggleNoteSource();return true}
 if(noteSource)return false;
 const wrap={b:['**'],i:['*'],e:['`'],k:['[','](https://)','链接文字']}[k];
 if(wrap&&!e.shiftKey){e.preventDefault();e.stopPropagation?.();noteWrap(t,...wrap);return true}
 if(k==='x'&&e.shiftKey){e.preventDefault();noteWrap(t,'~~');return true}
 return false
}
function noteKey(e,t,i){
 if(e.isComposing||noteComposing()||e.keyCode===229)return;
 if(noteShortcut(e,t))return;
 const v=t.value,a=t.selectionStart,b=t.selectionEnd,type=noteLineType(v.split('\n')[0]),blocks=noteDraft.blocks;
 if(e.key==='Escape'){e.preventDefault();t.blur?.();leaveNoteBlock();return}
 if(e.key==='Tab'&&(type==='list'||type==='code')){e.preventDefault();const start=v.lastIndexOf('\n',a-1)+1;if(e.shiftKey){const n=v.slice(start).match(/^( {1,2}|\t)/)?.[0].length||0;if(n){t.value=v.slice(0,start)+v.slice(start+n);t.setSelectionRange?.(Math.max(start,a-n),Math.max(start,b-n))}}else{t.value=v.slice(0,start)+'  '+v.slice(start);t.setSelectionRange?.(a+2,b+2)}t.oninput();return}
 if(e.key==='Enter'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey){
  if(!v.includes('\n')&&(noteFenceStart(v)||v.trim()==='$$')&&a===v.length){const close=v.trim()==='$$'?'$$':noteFenceStart(v).marker;{e.preventDefault();noteSetBlocks([...blocks.slice(0,i),v.trim()+'\n\n'+close,...blocks.slice(i+1)],i,v.trim().length+1);return}}
  if(type==='code'||type==='math'){const lines=v.split('\n'),closed=lines.length>1&&(type==='math'?/^\$\$\s*$/.test(lines.at(-1)):noteFenceEnd(lines.at(-1),noteFenceStart(lines[0])));if(closed&&a===v.length){e.preventDefault();noteSetBlocks([...blocks.slice(0,i+1),'',...blocks.slice(i+1)],i+1,0)}return}
  if(type==='table')return;
  e.preventDefault();const head=v.slice(0,a),tail=v.slice(b);
  const line=head.slice(head.lastIndexOf('\n')+1),list=line.match(noteListLine),quote=line.match(/^\s{0,3}>\s?/);
  if(type==='list'&&list){
   if(!line.slice(list[0].length).trim()&&!tail.split('\n')[0].trim()){const before=head.slice(0,head.length-line.length).replace(/\n$/,''),after=tail.replace(/^\n/,'');noteSetBlocks([...blocks.slice(0,i),...(before?[before]:[]),'',...(after?[after]:[]),...blocks.slice(i+1)],i+(before?1:0),0);return}
   const marker=list[1]+(/\d/.test(list[2])?(parseInt(list[2])+1)+list[2].slice(-1):list[2])+' '+(list[3]?'[ ] ':'');t.value=head+'\n'+marker+tail;t.setSelectionRange?.(a+1+marker.length,a+1+marker.length);t.oninput();return}
  if(type==='quote'&&quote){if(!line.slice(quote[0].length).trim()){const before=head.slice(0,head.length-line.length).replace(/\n$/,'');noteSetBlocks([...blocks.slice(0,i),...(before?[before]:[]),tail.replace(/^\n/,'').replace(/^\s{0,3}>\s?/gm,''),...blocks.slice(i+1)],i+(before?1:0),0);return}t.value=head+'\n> '+tail;t.setSelectionRange?.(a+3,a+3);t.oninput();return}
  if(type==='heading'&&!a){noteSetBlocks([...blocks.slice(0,i),'',...blocks.slice(i)],i+1,0);return}
  noteSetBlocks([...blocks.slice(0,i),head.replace(/\s+$/,''),tail.replace(/^\s+/,''),...blocks.slice(i+1)],i+1,0);return
 }
 if(e.key==='Backspace'&&a===0&&b===0){
  const prefix=v.match(/^(#{1,6}\s+|\s{0,3}>\s?|\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/)?.[0];
  if(prefix&&type!=='paragraph'){e.preventDefault();t.value=v.slice(prefix.length);t.oninput();t.setSelectionRange?.(0,0);return}
  if(i===0)return;e.preventDefault();const prev=blocks[i-1];
  if(noteLineType(prev)==='hr'){noteSetBlocks([...blocks.slice(0,i-1),...blocks.slice(i)],i-1,0);return}
  const glue=!prev.trim()||!v?'':['code','math','list','quote','table'].includes(noteLineType(prev))?'\n':'';noteSetBlocks([...blocks.slice(0,i-1),prev+glue+v,...blocks.slice(i+1)],i-1,prev.length+glue.length);return
 }
 if((e.key==='ArrowUp'||e.key==='ArrowLeft')&&a===0&&b===0&&i>0){e.preventDefault();activateNoteBlock(i-1);return}
 if((e.key==='ArrowDown'||e.key==='ArrowRight')&&a===v.length&&b===v.length&&!e.shiftKey){if(i<blocks.length-1){e.preventDefault();activateNoteBlock(i+1,0)}else if(e.key==='ArrowDown'&&v.trim()){e.preventDefault();noteDraft.blocks.push('');activateNoteBlock(i+1,0)}}
}
function cacheNoteDraft(draft){
 if(!draft||sessionExpired||draft.owner!==sessionUser?.id||draft.epoch!==sessionEpoch)return;
 try{
  const key='knowhow-note-draft:'+draft.owner;
  if(draft.dirty||(noteSaving&&draft.attempted&&draft.body!==draft.attempted.body))sessionStorage.setItem(key,JSON.stringify({base:draft.base,isNew:draft.isNew,body:draft.body,attempted:draft.attempted}));
  else sessionStorage.removeItem(key);
 }catch{if(draft.dirty)notify('浏览器无法暂存笔记；请保持页面打开',true)}
}
function restoreNoteDraft(){
 if(noteDraft||!sessionUser?.id)return;
 try{
  const record=JSON.parse(sessionStorage.getItem('knowhow-note-draft:'+sessionUser.id));
  if(!record?.base?.id||typeof record.body!=='string')return;
  const saved=state.notes?.find(note=>note.id===record.base.id);
  const committed=noteRecordSame(saved,record.attempted);
  openNoteDraft(committed?saved:record.base,!committed&&record.isNew);
  const draft=noteDraft;draft.body=record.body;openNoteDraftBlocks();
  draft.dirty=draft.body!==saved?.body;
  if(!draft.dirty){cacheNoteDraft(draft);return}
  if(!committed&&(saved?!noteRecordSame(saved,record.base):!draft.isNew)){
   draft.conflict=true;draft.error='云端版本已变化，本地草稿已恢复';
  }else noteTimer=setTimeout(()=>saveNote(),800);
 }catch{}
}
async function retryOfflineNote(){
 const draft=noteDraft;
 if(!draft?.offlineRetry||draft.refreshing||noteSaving||sessionExpired||draft.epoch!==sessionEpoch)return;
 if(!await refreshNoteConflict(draft)||draft!==noteDraft)return;
 const saved=state.notes?.find(n=>n.id===draft.id);
 draft.offlineRetry=false;
 if(draft.dirty&&(noteRecordSame(saved,draft.base)||(draft.isNew&&!saved))){
  draft.error='';draft.conflict=false;await saveNote();
 }
 cacheNoteDraft(draft);
}
globalThis.addEventListener?.('online',retryOfflineNote);
function noteChanged(sourceBody){if(!noteDraft)return;noteDraft.body=typeof sourceBody==='string'?sourceBody:noteSource?(noteDraft.blocks[0]??''):noteJoin(noteDraft.blocks);noteDraft.dirty=noteDraft.body!==(noteDraft.isNew?'':noteDraft.base.body);noteDraft.generation++;cacheNoteDraft(noteDraft);if(!noteDraft.conflict&&!noteDraft.needsRefresh)noteDraft.error='';noteStatus();drawNoteItems();drawNoteOutline();const wt=$('#noteWindowTitle');if(wt)wt.textContent=noteTitle(noteDraft.body);globalThis.clearTimeout?.(noteTimer);if(noteDraft.dirty&&!noteComposing())noteTimer=setTimeout(()=>saveNote(),800)}
function noteRecordSame(a,b){return Boolean(a&&b)&&['id','body','createdAt','updatedAt'].every(key=>a[key]===b[key])}
async function saveNote(){
 const draft=noteDraft;if(noteComposing(draft))return false;
 if(!draft||!draft.dirty||draft.error||draft.needsRefresh||sessionExpired||!state||draft.owner!==sessionUser?.id||draft.epoch!==sessionEpoch)return !draft?.dirty&&!draft?.error;
 if(busy||noteSaving){globalThis.clearTimeout?.(noteTimer);noteTimer=setTimeout(()=>saveNote(),300);return false}
 const notes=state.notes||[],current=notes.find(n=>n.id===draft.id);
 if(!current&&!draft.isNew){draft.error='这篇笔记已在其他页面删除，正文仍保留在这里';draft.conflict=true;noteStatus();return false}
 if(current&&!noteRecordSame(current,draft.base)){draft.error='这篇笔记已在其他页面修改，你的输入仍保留';draft.conflict=true;noteStatus();return false}
 const now=new Date().toISOString(),sent={id:draft.id,body:draft.body,createdAt:current?.createdAt||draft.base.createdAt||now,updatedAt:now},owner=sessionUser?.id,epoch=sessionEpoch;
 draft.attempted=sent;cacheNoteDraft(draft);
 noteSaving=true;lock(true);noteStatus();
 try{
  const baseRevision=revision;
  const result=await api('/api/notes',{method:'PATCH',body:JSON.stringify({note:sent,base:draft.isNew?null:draft.base,revision:baseRevision})});
  if(sessionExpired||sessionUser?.id!==owner||sessionEpoch!==epoch)return false;
  if(!Number.isSafeInteger(result.revision)||result.revision<baseRevision)throw Error('保存响应版本无效');
  if(result.state){
   if(result.revision>=revision){
    if(!workspaceResponseCanAdvance(result))throw Error('保存结果待核实');
    state=result.state;revision=result.revision;
   }
  }else{
   if(result.revision!==baseRevision+1||!noteRecordSame(result.note,sent))throw Error('保存结果待核实');
   if(revision===baseRevision){
    state={...state,notes:[result.note,...(state.notes||[]).filter(note=>note.id!==draft.id)]};
    revision=result.revision;
   }
  }
  const saved=(state.notes||[]).find(note=>note.id===draft.id);
  if(!noteRecordSame(saved,sent))throw Error('保存结果待核实');
  draft.base=clone(saved);draft.isNew=false;draft.dirty=draft.body!==saved.body;draft.attempted=null;draft.offlineRetry=false;cacheNoteDraft(draft);return true}
 catch(error){if(sessionExpired||sessionUser?.id!==owner||sessionEpoch!==epoch)return false;draft.error='保存结果待核实，输入已保留';draft.needsRefresh=true;draft.conflict=false;if(error.status===409)await refreshNoteConflict(draft,owner);else if(error.networkFailure||globalThis.navigator?.onLine===false){draft.offlineRetry=true;draft.error='保存失败，草稿已保留；联网后重试';setTimeout(()=>{if(noteDraft===draft)void retryOfflineNote()},5000)}return false}
 finally{noteSaving=false;lock(false);if(noteDraft===draft){noteStatus();renderNoteList();globalThis.clearTimeout?.(noteTimer);if(draft.dirty&&!draft.error&&!sessionExpired&&sessionUser?.id===owner&&sessionEpoch===epoch&&!noteComposing(draft))noteTimer=setTimeout(()=>saveNote(),800)}}
}
async function refreshNoteConflict(draft,owner=draft.owner){
 if(draft.refreshing||sessionExpired||sessionUser?.id!==owner||noteDraft!==draft||draft.epoch!==sessionEpoch)return false;draft.refreshing=true;const epoch=sessionEpoch;
 try{const fresh=await api('/api/state',{method:'GET',cache:'no-store'});if(sessionExpired||sessionUser?.id!==owner||noteDraft!==draft||epoch!==sessionEpoch)return false;if(!workspaceResponseCanAdvance(fresh))throw Error('云端读回不完整');state=fresh.state;revision=fresh.revision;draft.needsRefresh=false;const saved=(state.notes||[]).find(n=>n.id===draft.id);
  if(draft.attempted&&noteRecordSame(saved,draft.attempted)){draft.base=clone(saved);draft.isNew=false;draft.dirty=draft.body!==saved.body;draft.error='';draft.conflict=false;draft.attempted=null}
  else{draft.conflict=true;draft.error=saved?noteRecordSame(saved,draft.base)?'尚未保存，输入已保留':'云端版本已更新，你的输入仍保留。请选择要保留的版本':draft.isNew?'尚未保存，输入已保留':'这篇笔记已在其他页面删除，正文仍保留在这里'}return true
 }catch(error){if(!sessionExpired&&sessionUser?.id===owner&&noteDraft===draft&&epoch===sessionEpoch){draft.needsRefresh=true;draft.conflict=false;draft.error='无法核对云端版本，输入仍保留。请重试核对'}return false}finally{draft.refreshing=false;if(noteDraft===draft)noteStatus()}
}
function keepMyNote(){const draft=noteDraft;if(!draft||draft.needsRefresh||sessionExpired||draft.owner!==sessionUser?.id)return;const current=(state.notes||[]).find(n=>n.id===draft.id);if(current)draft.base=clone(current);else draft.isNew=true;draft.error='';draft.conflict=false;draft.dirty=true;saveNote()}
function loadCloudNote(){if(!noteDraft||noteDraft.needsRefresh||sessionExpired||noteDraft.owner!==sessionUser?.id)return;const current=(state.notes||[]).find(n=>n.id===noteDraft.id);if(confirm(current?'放弃当前输入，载入云端版本？':'云端已删除这篇笔记，放弃当前保留的输入？')){noteDraft.dirty=false;cacheNoteDraft(noteDraft);if(current)openNoteDraft(current);else noteDraft=null;render()}}
function noteStatus(){
 const box=$('#noteStatus');if(!box||!noteDraft)return;box.replaceChildren();const d=noteDraft;
 const text=d.error||(noteSaving?'保存中…':d.dirty?'未保存':d.isNew?'输入后自动保存':'已保存');box.append(el('span',d.error?'note-state note-error':'note-state',text));
 if(d.error&&d.needsRefresh){box.append(btn('重试核对',()=>refreshNoteConflict(d),'text-btn'))}
 else if(d.error&&d.conflict){box.append(btn('保留我的版本',keepMyNote,'text-btn'),btn('载入云端版本',loadCloudNote,'text-btn'))}
 else if(d.error)box.append(btn('重试',()=>{d.error='';saveNote()},'text-btn'));
 box.append(el('span','note-count',noteWords(d.body)+' 字'));
}
function noteEntries(){const saved=(state?.notes||[]).map(n=>n.id===noteDraft?.id?{...n,body:noteDraft.body}:n);if(noteDraft&&(noteDraft.isNew||noteDraft.dirty||noteDraft.error)&&!saved.some(n=>n.id===noteDraft.id))saved.unshift({id:noteDraft.id,body:noteDraft.body,updatedAt:noteDraft.base.updatedAt});return saved.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))}
let noteSideTab='files';
function renderNoteList(){
 const box=$('#notesPanel');if(!box)return;if(modeOf(view)!=='notes'||!state){closeNoteMenu();box.replaceChildren();delete box.dataset.noteSideTab;return}
 const existing=box.querySelector(noteSideTab==='outline'?'#noteOutline':'#noteItems');if(box.dataset.noteSideTab===noteSideTab&&existing){if(noteSideTab==='outline')drawNoteOutline();else drawNoteItems();return}
 closeNoteMenu();box.replaceChildren();box.dataset.noteSideTab=noteSideTab;
 const tabs=el('div','note-side-tabs');tabs.setAttribute('role','tablist');for(const [id,label] of [['files','文件'],['outline','大纲']]){const t=btn(label,()=>{noteSideTab=id;renderNoteList()},'note-side-tab'+(noteSideTab===id?' active':''));t.setAttribute('role','tab');t.setAttribute('aria-selected',String(noteSideTab===id));tabs.append(t)}
 box.append(tabs);
 if(noteSideTab==='outline'){const outline=el('div','note-outline');outline.id='noteOutline';outline.setAttribute('role','navigation');outline.setAttribute('aria-label','大纲');box.append(outline);drawNoteOutline();return}
 const search=el('input','note-search');search.type='search';search.placeholder='搜索笔记';search.setAttribute('aria-label','搜索笔记');search.value=noteQuery;search.oninput=()=>{noteQuery=search.value;drawNoteItems()};
 const items=el('div','note-items');items.id='noteItems';
 const add=btn('',newNote,'note-new');add.id='newNote';const icon=el('span','row-icon');icon.innerHTML=icons.add;append(add,icon,el('span','','新建笔记'));
 append(box,search,items,add);drawNoteItems()
}
let noteOutlineCollapsed=new Set(),noteOutlineActive=-1,noteSpyFrame=0;
function noteHeadings(){return (noteDraft?.blocks||[]).map((b,i)=>{const m=b.match(/^(#{1,6})\s+(.+)$/);return m&&{level:m[1].length,text:notePlain('# '+m[2])||'无标题',index:i}}).filter(Boolean)}
function scrollToNoteBlock(i){const node=[...($('#notePage')?.children||[])].find(c=>c.dataset?.block===String(i));node?.scrollIntoView?.({block:'start',behavior:'smooth'});noteOutlineActive=i;drawNoteOutline();window.closeMobileSidebar?.()}
function drawNoteOutline(){
 const box=$('#noteOutline');if(!box)return;const heads=noteHeadings(),signature=JSON.stringify([noteDraft?.id,heads,noteOutlineActive,[...noteOutlineCollapsed]]);if(box.noteSignature===signature)return;box.noteSignature=signature;const focused=document.activeElement,focusKey=box.contains(focused)?focused.dataset.noteOutlineControl:null,scrollTop=box.scrollTop;box.replaceChildren();
 if(!heads.length)return;
 const min=Math.min(...heads.map(h=>h.level));let hideBelow=Infinity;
 heads.forEach((h,k)=>{
  if(h.level>hideBelow)return;hideBelow=Infinity;
  const key=(noteDraft?.id||'')+':'+h.index+':'+h.level+':'+h.text,parent=heads[k+1]?.level>h.level,collapsed=parent&&noteOutlineCollapsed.has(key);
  const row=el('div','note-outline-row'+(h.index===noteOutlineActive?' active':''));if(row.style)row.style.paddingLeft=((h.level-min)*16)+'px';
  if(parent){const toggle=btn('',()=>{collapsed?noteOutlineCollapsed.delete(key):noteOutlineCollapsed.add(key);drawNoteOutline()},'note-outline-toggle'+(collapsed?' collapsed':''));toggle.setAttribute('aria-label',(collapsed?'展开 ':'折叠 ')+h.text);toggle.setAttribute('aria-expanded',String(!collapsed));toggle.dataset.noteOutlineControl='toggle:'+h.index;row.append(toggle)}else row.append(el('span','note-outline-spacer'));
  const item=btn(h.text,()=>scrollToNoteBlock(h.index),'note-outline-item note-outline-h'+h.level);item.title=h.text;item.dataset.noteOutlineControl='item:'+h.index;if(h.index===noteOutlineActive)item.setAttribute('aria-current','location');row.append(item);box.append(row);
  if(collapsed)hideBelow=h.level
 });box.scrollTop=scrollTop;if(focusKey&&document.activeElement===document.body)[...box.querySelectorAll('button')].find(button=>button.dataset.noteOutlineControl===focusKey)?.focus({preventScroll:true})
}
function noteScrollSpy(){if(view!=='notes'||noteSideTab!=='outline'||!noteDraft)return;let current=-1;for(const c of $('#notePage')?.children||[]){if(c.dataset?.block===undefined||!/^h[1-6]$/i.test(c.tagName||''))continue;if(c.getBoundingClientRect().top<=90)current=Number(c.dataset.block);else break}if(current!==noteOutlineActive){noteOutlineActive=current;drawNoteOutline()}}
window.addEventListener?.('scroll',()=>{closeNoteMenu();if(noteSpyFrame)return;noteSpyFrame=(globalThis.requestAnimationFrame||setTimeout)(()=>{noteSpyFrame=0;noteScrollSpy()})},{passive:true});
function drawNoteItems(){
 const box=$('#noteItems');if(!box)return;const needle=noteQuery.trim().toLocaleLowerCase(),entries=noteEntries().filter(n=>!needle||n.body.toLocaleLowerCase().includes(needle)),focused=document.activeElement,hadFocus=box.contains(focused),scrollTop=box.scrollTop;
 box.oncontextmenu=e=>{e.preventDefault();openNoteMenu(e,null,null)};
 const old=new Map([...box.children].filter(node=>node.dataset?.noteId).map(node=>[node.dataset.noteId,node]));
 if(!entries.length){const message=needle?'没有匹配的笔记':'还没有笔记';if(box.firstChild?.textContent!==message||box.children.length!==1||box.firstChild?.dataset?.noteId)box.replaceChildren(el('p','hint',message));if(hadFocus&&!focused.isConnected)$('#notesPanel .note-search')?.focus({preventScroll:true});return}
 let previous=null;const live=new Set();
 for(const n of entries){let row=old.get(n.id);if(!row){row=btn('',()=>switchNote(n.id),'note-item');row.dataset.noteId=n.id}live.add(row);row.classList.toggle('active',n.id===noteDraft?.id);row.setAttribute('aria-current',n.id===noteDraft?.id?'page':'false');
  if(row.noteBody!==n.body||row.noteDate!==n.updatedAt||row.noteQuery!==noteQuery){row.noteBody=n.body;row.noteDate=n.updatedAt;row.noteQuery=noteQuery;const title=noteTitle(n.body),snippet=String(n.body).split('\n').filter(l=>l.trim()&&!noteFence.test(l)&&!/^\s*\|?\s*:?-{3,}/.test(l)).slice(1).map(notePlain).join(' ').replace(/\s*\|\s*/g,' ').trim().slice(0,90);const terms=oneSearchPhrase(noteQuery),hit=searchHitSnippet(hiddenSearchTerms(terms,title),title,n.body);row.title=title;row.replaceChildren(hitEl('span','note-item-title',title,terms),el('span','note-item-date',n.updatedAt?new Date(n.updatedAt).toLocaleDateString('zh-CN'):'未保存'));if(hit||snippet)row.append(hitEl('span','note-item-snippet',hit||snippet,terms))}
  row.oncontextmenu=e=>{e.preventDefault();e.stopPropagation?.();openNoteMenu(e,n,row)};const expected=previous?previous.nextSibling:box.firstChild;if(expected!==row){if(typeof box.moveBefore==='function'&&row.parentNode===box)box.moveBefore(row,expected);else box.insertBefore(row,expected)}previous=row;
 }
 for(const node of [...box.children])if(!live.has(node))node.remove();box.scrollTop=scrollTop;if(hadFocus&&focused.isConnected&&document.activeElement===document.body)focused.focus({preventScroll:true})
}

let noteMenu=null;
function closeNoteMenu(){if(!noteMenu)return;noteMenu.host?.classList?.remove?.('menu-open');noteMenu.node.remove?.();document.removeEventListener?.('mousedown',noteMenu.outside,true);const restore=noteMenu.restore;noteMenu=null;restore?.()}
function noteBody(n){return n.id===noteDraft?.id?noteDraft.body:n.body}
function noteMenuItem(label,fn,{disabled=false,danger=false,hint='',checked}={}){const b=btn('',()=>{closeNoteMenu();fn()},'note-context-item'+(danger?' danger':'')+(checked?' checked':''));b.setAttribute('role',checked===undefined?'menuitem':'menuitemradio');if(checked!==undefined)b.setAttribute('aria-checked',String(checked));b.onmousedown=e=>e.preventDefault?.();append(b,el('span','',label),(hint||checked)&&el('span','note-context-hint',checked?'✓':hint));if(disabled){b.disabled=true;b.dataset.uiDisabled='true'}return b}
function noteMenuSep(){const d=el('div','note-context-separator');d.setAttribute('role','separator');return d}
function noteSubMenu(label,rows){const group=el('div','note-context-group'),sub=el('div','note-context-menu note-context-submenu'),b=btn('',()=>openNoteSub(group),'note-context-item has-sub');sub.setAttribute('role','menu');sub.setAttribute('aria-label',label);b.setAttribute('role','menuitem');b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');b.onmousedown=e=>e.preventDefault?.();append(b,el('span','',label),el('span','note-context-arrow','›'));b.noteSub=sub;sub.noteGroup=group;append(sub,...rows.filter(Boolean));append(group,b,sub);group.onmouseenter=()=>openNoteSub(group);group.onmouseleave=()=>closeNoteSub(group);return group}
function noteMenuRows(box){return [...box.children].map(c=>/\bnote-context-group\b/.test(c.className)?c.children[0]:c).filter(c=>c.tagName?.toLowerCase()==='button'&&!c.disabled)}
function openNoteSub(group){const root=noteMenu?.node;if(!root)return;for(const g of root.children)if(g!==group&&/\bopen\b/.test(g.className))closeNoteSub(g);group.classList?.add?.('open');group.children[0].setAttribute('aria-expanded','true');const sub=group.children[1];if(!sub.style)return;sub.style.top='';const r=sub.getBoundingClientRect?.(),vh=globalThis.innerHeight||800;if(r)sub.style.top=(-6+Math.max(8-r.top,Math.min(0,vh-8-r.bottom)))+'px'}
function closeNoteSub(group){group.classList?.remove?.('open');group.children[0]?.setAttribute?.('aria-expanded','false')}
function showNoteMenu(menu,e,anchor,extra={}){
 document.body.append(menu);
 const box=anchor?.getBoundingClientRect?.(),x=e.clientX||box?.left||0,y=e.clientY||box?.bottom||0,w=menu.offsetWidth||220,h=menu.offsetHeight||260,vw=globalThis.innerWidth||1280,vh=globalThis.innerHeight||800;
 if(menu.style){menu.style.left=Math.max(8,Math.min(x,vw-w-8))+'px';menu.style.top=Math.max(8,Math.min(y,vh-h-8))+'px'}
 if(Math.min(x,vw-w-8)+w*2+8>vw)menu.classList?.add?.('flip');
 const outside=ev=>{if(!menu.contains?.(ev.target))closeNoteMenu()};noteMenu={node:menu,outside,...extra};document.addEventListener?.('mousedown',outside,true);
 menu.onkeydown=ev=>{
  const open=[...menu.children].find(g=>/\bopen\b/.test(g.className)),level=open&&open.children[1].contains?.(document.activeElement)?open.children[1]:menu,items=noteMenuRows(level),at=items.indexOf(document.activeElement),cur=items[at];
  if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();items[(at+(ev.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus?.()}
  else if(cur?.noteSub&&['ArrowRight','Enter',' '].includes(ev.key)){ev.preventDefault();openNoteSub(cur.noteSub.noteGroup);noteMenuRows(cur.noteSub)[0]?.focus?.()}
  else if(level!==menu&&(ev.key==='ArrowLeft'||ev.key==='Escape')){ev.preventDefault();closeNoteSub(open);open.children[0].focus?.()}
  else if(ev.key==='Escape'){ev.preventDefault();closeNoteMenu();extra.host?.focus?.()}
  else if(ev.key==='Tab')closeNoteMenu()
 };
 noteMenuRows(menu)[0]?.focus?.()
}
function openNoteMenu(e,n,host){
 closeNoteMenu();const menu=el('div','note-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label',n?'笔记操作：'+noteTitle(noteBody(n)):'笔记操作');
 const item=noteMenuItem,sep=noteMenuSep,empty=n&&!noteBody(n).trim(),unsaved=n&&n.id===noteDraft?.id&&noteDraft.isNew&&!noteDraft.dirty;
 if(n)append(menu,item('打开',()=>switchNote(n.id),{disabled:n.id===noteDraft?.id}),sep());
 menu.append(item('新建笔记',newNote));
 if(n)append(menu,item('创建副本',()=>duplicateNote(n),{disabled:empty}),sep(),item('复制 Markdown',()=>copyNoteText(n),{disabled:empty}),item('导出为 .md 文件',()=>exportNoteFile(n),{disabled:empty}),sep(),item(unsaved?'丢弃空白笔记':'删除',()=>deleteNote(n),{danger:true}));
 host?.classList?.add?.('menu-open');showNoteMenu(menu,e,host,{host})
}
const noteMod=/Mac|iPhone|iPad/.test(globalThis.navigator?.platform||'')?'⌘':'Ctrl+';
function noteBlockKind(src){const first=src.split('\n')[0],type=noteLineType(first);if(type==='heading')return 'h'+first.match(/^#+/)[0].length;if(type==='list'){const m=first.match(noteListLine);return m[3]?'task':/\d/.test(m[2])?'ol':'ul'}return type==='paragraph'?'p':type}
function noteBlockText(src){const kind=noteBlockKind(src);let lines=src.split('\n');if(kind==='code'||kind==='math'){lines=lines.slice(1);if(lines.length&&(kind==='code'?noteFenceEnd(lines.at(-1),noteFenceStart(src.split('\n')[0])):/^\$\$\s*$/.test(lines.at(-1))))lines.pop()}else if(kind==='hr')lines=[''];else if(/^h/.test(kind))lines=lines.map(l=>l.replace(/^#{1,6}\s*/,''));else if(kind==='quote')lines=lines.map(l=>l.replace(/^\s{0,3}>\s?/,''));else if(['ul','ol','task'].includes(kind))lines=lines.map(l=>l.replace(noteListLine,''));return lines.length?lines:['']}
function noteFormatBlock(src,kind){if(noteBlockKind(src)===kind)kind='p';const lines=noteBlockText(src),text=lines.join('\n');
 if(/^h[1-6]$/.test(kind))return '#'.repeat(Number(kind[1]))+' '+lines.map(l=>l.trim()).filter(Boolean).join(' ');
 if(kind==='quote')return lines.map(l=>'> '+l).join('\n');
 if(kind==='ul'||kind==='ol'||kind==='task')return lines.map((l,k)=>(kind==='ol'?k+1+'. ':kind==='task'?'- [ ] ':'- ')+l).join('\n');
 if(kind==='code'){const size=text.split('\n').reduce((max,line)=>Math.max(max,(/^ {0,3}(`+)[ \t]*$/.exec(line)?.[1].length||0)+1),3),marker='`'.repeat(size);return marker+'\n'+text+'\n'+marker}
 if(kind==='math')return '$$\n'+text+'\n$$';
 return text}
function setNoteBlockKind(i,kind){if(!noteDraft||noteComposing()||noteSource||i<0)return;const k=normalizeNoteBlocks(i),blocks=[...noteDraft.blocks],v=noteFormatBlock(blocks[k],kind);blocks[k]=v;const end=noteBlockKind(v),closing=end==='code'?(noteFenceStart(v.split('\n')[0])?.marker.length||3)+1:end==='math'?3:0;noteSetBlocks(blocks,k,v.length-closing)}
const noteTemplates={table:['| 列 1 | 列 2 |\n| --- | --- |\n|  |  |',2],code:['```\n\n```',4],math:['$$\n\n$$',3],hr:['---',0]};
function insertNoteBlock(i,kind){if(!noteDraft||noteComposing()||noteSource)return;const [tpl,caret]=noteTemplates[kind],k=normalizeNoteBlocks(i),blocks=[...noteDraft.blocks];let at;if(k>=0&&!blocks[k].trim()){blocks[k]=tpl;at=k}else{at=k<0?blocks.length:k+1;blocks.splice(at,0,tpl)}if(kind==='hr'){blocks.splice(at+1,0,'');noteSetBlocks(blocks,at+1,0)}else noteSetBlocks(blocks,at,caret)}
function noteEditText(t,a,b,text){if(!noteEditorCurrent(noteDraft,t)||noteComposing())return;t.focus?.();t.setSelectionRange?.(a,b);if(document.execCommand?.(text?'insertText':'delete',false,text))return;t.value=t.value.slice(0,a)+text+t.value.slice(b);t.setSelectionRange?.(a+text.length,a+text.length);t.oninput?.()}
function noteClipboard(kind,t,a,b){
 const draft=noteDraft;if(!t||!noteEditorCurrent(draft,t)||noteComposing(draft))return;
 const value=t.value,selected=value.slice(a,b),current=()=>noteEditorCurrent(draft,t)&&!noteComposing(draft)&&t.value===value&&t.selectionStart===a&&t.selectionEnd===b;
 const apply=text=>{if(current())noteEditText(t,a,b,text);else if(noteDraft===draft&&draft.owner===sessionUser?.id&&draft.epoch===sessionEpoch&&!sessionExpired)notify('正文或选区已变化，请重新操作',true)};
 if(kind==='paste')return Promise.resolve().then(()=>navigator.clipboard.readText()).then(apply,()=>{if(noteEditorCurrent(draft,t))notify('浏览器未允许读取剪贴板，请按 '+noteMod+'V 粘贴',true)});
 return Promise.resolve().then(()=>navigator.clipboard.writeText(selected)).then(()=>{if(kind==='cut')apply('')},()=>{if(noteEditorCurrent(draft,t))notify('无法访问剪贴板，请按 '+noteMod+(kind==='cut'?'X':'C'),true)})
}

let noteInput=null;
function openNoteEditMenu(e){
 if(!noteDraft||noteComposing())return;e.preventDefault?.();closeNoteMenu();
 const t=noteInput,a=t?.selectionStart??0,b=t?.selectionEnd??0,i=noteSource?-1:noteDraft.active,src=i>=0?noteDraft.blocks[i]:'',kind=i>=0?noteBlockKind(src):'',item=noteMenuItem,sep=noteMenuSep,noSel=!t||a===b;
 const menu=el('div','note-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','编辑');
 append(menu,item('剪切',()=>noteClipboard('cut',t,a,b),{disabled:noSel,hint:noteMod+'X'}),item('复制',()=>noteClipboard('copy',t,a,b),{disabled:noSel,hint:noteMod+'C'}),item('粘贴',()=>noteClipboard('paste',t,a,b),{disabled:!t,hint:noteMod+'V'}),sep());
 if(!noteSource){
  const para=(label,k)=>item(label,()=>setNoteBlockKind(i,k),{disabled:i<0||kind==='table',checked:kind===k}),wrap=(label,args,hint)=>item(label,()=>noteWrap(t,...args),{disabled:!t,hint}),ins=(label,k)=>item(label,()=>insertNoteBlock(i,k));
  append(menu,
   noteSubMenu('段落',[para('正文','p'),sep(),...[1,2,3,4,5,6].map(n=>para(['一','二','三','四','五','六'][n-1]+'级标题','h'+n)),sep(),para('引用','quote'),para('无序列表','ul'),para('有序列表','ol'),para('任务列表','task'),sep(),para('代码块','code'),para('公式块','math')]),
   noteSubMenu('格式',[wrap('加粗',['**'],noteMod+'B'),wrap('斜体',['*'],noteMod+'I'),wrap('删除线',['~~'],noteMod+'Shift+X'),wrap('行内代码',['`'],noteMod+'E'),wrap('链接',['[','](https://)','链接文字'],noteMod+'K')]),
   noteSubMenu('插入',[ins('表格','table'),ins('代码块','code'),ins('公式块','math'),ins('分隔线','hr')]),
   sep());
 }
 menu.append(item('源代码模式',toggleNoteSource,{checked:noteSource,hint:noteSource?'':noteMod+'/'}));
 showNoteMenu(menu,e,t,{editor:true,restore:()=>{if(t&&noteInput===t){t.focus?.();t.setSelectionRange?.(a,b)}}})
}
function copyNoteText(n){Promise.resolve().then(()=>navigator.clipboard.writeText(noteBody(n))).then(()=>notify('已复制 Markdown'),()=>notify('无法复制，请在源代码模式中手动复制',true))}
function exportNoteFile(n){const body=noteBody(n),name=noteTitle(body).replace(/[\\/:*?"<>|\s]+/g,' ').trim().slice(0,60)||'笔记',url=URL.createObjectURL(new Blob([body],{type:'text/markdown;charset=utf-8'})),a=el('a');a.href=url;a.download=name+'.md';document.body.append(a);a.click();a.remove?.();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function duplicateNote(n){const body=noteBody(n),draft=noteDraft,owner=sessionUser?.id,generation=draft?.generation;if(!body.trim()||!await flushNote())return;if(sessionExpired||sessionUser?.id!==owner||noteDraft!==draft)return;if(draft&&(draft.generation!==generation||draft.dirty||draft.error)){notify('笔记仍有新输入，请保存后再创建副本',true);return}const now=new Date().toISOString();openNoteDraft({id:uid(),body:'',createdAt:now,updatedAt:now},true);noteDraft.blocks=noteBlocks(body);noteSource=false;view='notes';render();noteChanged(body);notify('已创建副本')}
async function deleteNote(n){
 if(busy||noteSaving){notify('正在保存，请稍后再删除',true);return}
 const isDraft=n.id===noteDraft?.id,saved=(state.notes||[]).some(x=>x.id===n.id);
 if(isDraft&&!saved){if(noteDraft.dirty&&!confirm('丢弃这篇未保存的笔记？'))return;globalThis.clearTimeout?.(noteTimer);noteDraft.dirty=false;cacheNoteDraft(noteDraft);noteDraft=null;activeNoteId=null;render();return}
 const linked=(state.topics||[]).filter(topic=>topic.canvasNoteId===n.id).length;
 if(!confirm('删除“'+noteTitle(noteBody(n))+'”？'+(linked?' '+linked+' 张画布卡片将显示失效关联。':'')+'此操作无法撤销。'))return;
 const draft=isDraft?noteDraft:null;if(draft){globalThis.clearTimeout?.(noteTimer);noteDraft=null;activeNoteId=null}
 const next=clone(state);next.notes=(next.notes||[]).filter(x=>x.id!==n.id);
 const removed=await mutate(next,'已删除笔记');if(draft){if(removed){draft.dirty=false;cacheNoteDraft(draft)}else{noteDraft=draft;activeNoteId=draft.id;render()}}
}
async function flushNote(){const draft=noteDraft;if(!draft)return true;globalThis.clearTimeout?.(noteTimer);if(draft.error){notify('当前笔记未保存：'+draft.error,true);return false}if(draft.dirty)await saveNote();if(draft.error)notify('当前笔记未保存：'+draft.error,true);return noteDraft===draft&&!draft.dirty&&!draft.error&&!sessionExpired&&draft.owner===sessionUser?.id}
async function switchNote(id){if(id===noteDraft?.id){window.closeMobileSidebar?.();return}if(!await flushNote())return;const note=(state.notes||[]).find(n=>n.id===id);if(!note)return;openNoteDraft(note);noteSource=false;render()}
async function newNote(){if(!state||sessionExpired)return;if(view!=='notes')view='notes';if(noteDraft?.isNew&&!noteDraft.dirty){noteDraft.active=0;render();return}if(!await flushNote())return;const now=new Date().toISOString();openNoteDraft({id:uid(),body:'',createdAt:now,updatedAt:now},true);noteDraft.active=0;noteSource=false;render()}
function toggleNoteSource(){if(!noteDraft||noteComposing())return;if(noteSource){noteSource=false;openNoteDraftBlocks()}else{noteDraft.blocks=[noteDraft.body];noteDraft.active=-1;noteSource=true}render()}
function openNoteDraftBlocks(){noteDraft.blocks=noteBlocks(noteDraft.body);if(!noteDraft.blocks.length)noteDraft.blocks=[''];noteDraft.active=-1}
function clearNotes(){globalThis.clearTimeout?.(noteTimer);noteDraft=null;activeNoteId=null;noteQuery='';noteSource=false}
function notes(p){
 if(noteDraft&&noteDraft.owner!==sessionUser?.id)clearNotes();
 const list=noteEntries(),saved=(state.notes||[]).find(n=>n.id===noteDraft?.id);
 if(noteDraft&&saved&&!noteDraft.dirty&&!noteDraft.error&&saved.updatedAt!==noteDraft.base.updatedAt)openNoteDraft(saved);
 if(noteDraft&&!saved&&!noteDraft.isNew){if(noteDraft.dirty||noteDraft.error){noteDraft.conflict=true;noteDraft.error='这篇笔记已在其他页面删除，正文仍保留在这里';globalThis.clearTimeout?.(noteTimer)}else noteDraft=null;}
 if(!noteDraft){const first=(state.notes||[]).find(n=>n.id===activeNoteId)||[...(state.notes||[])].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];if(first)openNoteDraft(first)}
 renderNoteList();
 const shell=el('div','note-shell');
 if(!noteDraft){const empty=el('div','note-welcome');append(empty,el('h2','','Markdown 笔记'),btn('新建笔记',newNote,'primary'));if(canvasNoteReturnCurrent())empty.append(btn('返回画布',()=>void canvasReturnFromNote(),'text-btn'));shell.append(empty);p.append(shell);return}
 const bar=el('div','note-toolbar'),title=el('div','note-window-title',noteTitle(noteDraft.body));title.id='noteWindowTitle';
 if(canvasNoteReturnCurrent()){const back=btn('‹ 返回画布',()=>void canvasReturnFromNote(),'text-btn canvas-note-return');bar.append(back)}bar.append(title);
 const page=el('article','note-page'+(noteSource?' note-page-source':''));page.id='notePage';page.setAttribute('aria-label','笔记正文');
 const foot=el('footer','note-footer'),source=btn('',toggleNoteSource,'note-foot-button'+(noteSource?' active':''));source.innerHTML=icons.code;source.setAttribute('aria-label',noteSource?'返回实时预览':'源代码模式');source.title=(noteSource?'返回实时预览':'源代码模式')+'（Ctrl+/）';source.setAttribute('aria-pressed',String(noteSource));
 const status=el('div','note-status');status.id='noteStatus';append(foot,source,status);
 append(shell,bar,page,foot);p.append(shell);renderNoteBody();noteStatus()
}
let bulletinPeriod='month',bulletinTopic='',bulletinJournal='',bulletinCollection='';
function bulletinEditorial(note){
 const raw=String(note||'').trim();if(!raw.startsWith('【前沿简报】'))return null;
 const result={};let key=null;
 for(const line of raw.slice('【前沿简报】'.length).split('\n')){const match=line.match(/^\s*(中文摘要|核心发现|简评|适合读者|期刊|主题)[：:]\s*(.*)$/);if(match){key=match[1];result[key]=match[2]}else if(key)result[key]+='\n'+line}
 for(const key of Object.keys(result))result[key]=result[key].trim();return result;
}
function bulletinTopicOf(item){return bulletinEditorial(item.note)?.主题||item.tags?.[0]||'综合阅读'}
function bulletinJournalOf(item){return item.journal||item.provenance?.metadata?.journal||bulletinEditorial(item.note)?.期刊||''}
function bulletinDateCutoff(period,now=new Date()){
 const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());if(period==='all')return '';
 today.setDate(today.getDate()-(period==='week'?(today.getDay()+6)%7:29));return `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
}
function itemDisplayType(item){if(item.metadataOverrides?.includes('type'))return item.type||'文献';const confirmation=item.provenance?.typeConfirmation;if(confirmation?.source==='user'&&['article','review'].includes(confirmation.type))return confirmation.type==='article'?'研究论文':'综述';return item.type||'文献'}
function bulletinIsLiterature(item){const type=String(itemDisplayType(item)).trim();if(item.provenance?.source==='wechat')return false;if(item.provenance?.source==='top-journal')return true;if(/项目|研究问题|报告|笔记|report|note/i.test(type))return false;return !type||/article|review|preprint|posted-content|文献|论文|综述|预印本/i.test(type)||Boolean(item.doi||bulletinJournalOf(item)||bulletinEditorial(item.note)||(item.ai?.status==='success'&&item.ai?.review?.schemaVersion===1))}
function bulletinItems(items,period,topic,journal,now=new Date()){
 const cutoff=bulletinDateCutoff(period,now),today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
 return items.filter(x=>bulletinIsLiterature(x)&&(!cutoff||(/^\d{4}-\d{2}-\d{2}/.test(x.date||'')&&x.date.slice(0,10)>=cutoff&&x.date.slice(0,10)<=today))&&(!topic||bulletinTopicOf(x)===topic)&&(!journal||bulletinJournalOf(x)===journal)).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
}
function bulletin(p){
 const page=el('div','bulletin-page');p.append(page);
 const header=el('div','bulletin-header');append(header,el('div','bulletin-eyebrow','我的研究阅读'),el('h1','','前沿简报'));page.append(header);
 const auto=autoBulletinConfig(),autoBar=el('div','bulletin-auto'),autoToggle=el('input'),autoField=el('select'),autoDays=el('select'),autoRun=btn('立即更新',()=>void runAuto(),'outline'),autoStatus=el('span','hint bulletin-auto-status');
 autoToggle.type='checkbox';autoToggle.checked=auto.enabled;autoToggle.setAttribute('aria-label','自动推送前沿简报');autoToggle.onchange=()=>{auto.enabled=autoToggle.checked;saveAutoBulletin()};
 autoField.setAttribute('aria-label','自动推送领域');for(const [key,label] of Object.entries(topJournalFields))autoField.add(new Option(label,key));autoField.value=auto.field;autoField.onchange=()=>{auto.field=autoField.value;saveAutoBulletin()};
 autoDays.setAttribute('aria-label','自动推送时间范围');[7,30,90].forEach(value=>autoDays.add(new Option(`最近 ${value} 天`,String(value))));autoDays.value=String(auto.days);autoDays.onchange=()=>{auto.days=Number(autoDays.value);saveAutoBulletin()};
 const autoLabel=el('label','bulletin-auto-toggle');autoLabel.append(autoToggle,el('span','','自动同步'));
 append(autoBar,autoLabel,autoField,autoDays,autoRun,autoStatus);
 autoStatus.textContent=auto.enabled?'打开应用时自动抓取顶刊和公众号源':'自动同步已关闭';
 const runAuto=async()=>{autoRun.disabled=true;autoStatus.textContent='正在同步顶刊与公众号源…';try{await syncAutoBulletin({force:true});autoStatus.textContent='同步完成'}catch{autoStatus.textContent='同步失败'}finally{autoRun.disabled=false}};
 page.append(autoBar);
 const leads=state.wechatTracking?.entries.filter(e=>e.important&&!['已忽略','疑似转载'].includes(e.status)).slice(0,8)||[];
 if(leads.length){const section=block(page,'公众号重要线索');for(const e of leads)if(safeURL(e.url))section.append(link(e.title,e.url),el('p','hint',e.reason))}

 const toolbar=el('div','bulletin-toolbar'),period=el('select'),topicsSelect=el('select'),journals=el('select'),collectionsSelect=el('select');
 if(!state.collections.some(c=>c.id===bulletinCollection))bulletinCollection='';
 const collectionItems=liveItems().filter(x=>!bulletinCollection||(x.collectionIds||[]).includes(bulletinCollection));
 collectionsSelect.setAttribute('aria-label','简报收藏集');collectionsSelect.add(new Option('全部收藏集',''));state.collections.forEach(c=>collectionsSelect.add(new Option(c.name,c.id)));collectionsSelect.value=bulletinCollection;collectionsSelect.onchange=()=>{bulletinCollection=collectionsSelect.value;bulletinTopic='';bulletinJournal='';render()};
 period.setAttribute('aria-label','简报日期范围');[['month','最近 30 天'],['week','本周'],['all','全部时间']].forEach(([v,t])=>period.add(new Option(t,v)));period.value=bulletinPeriod;period.onchange=()=>{bulletinPeriod=period.value;render()};
 topicsSelect.setAttribute('aria-label','简报主题');topicsSelect.add(new Option('所有主题',''));[...new Set(collectionItems.filter(bulletinIsLiterature).map(bulletinTopicOf))].sort().forEach(t=>topicsSelect.add(new Option(t,t)));topicsSelect.value=bulletinTopic;topicsSelect.onchange=()=>{bulletinTopic=topicsSelect.value;render()};
 journals.setAttribute('aria-label','简报期刊');journals.add(new Option('所有期刊',''));[...new Set(collectionItems.filter(bulletinIsLiterature).map(bulletinJournalOf).filter(Boolean))].sort().forEach(t=>journals.add(new Option(t,t)));journals.value=bulletinJournal;journals.onchange=()=>{bulletinJournal=journals.value;render()};append(toolbar,collectionsSelect,period,topicsSelect,journals);page.append(toolbar);
 const items=bulletinItems(collectionItems,bulletinPeriod,bulletinTopic,bulletinJournal);page.append(el('p','bulletin-count',`${items.length} 篇资料库文献`));
 if(!items.length){page.append(el('p','bulletin-empty','当前范围暂无文献'),btn('查看全部时间',()=>{bulletinPeriod='all';bulletinTopic='';bulletinJournal='';render()}));return}
 const groups=new Map();items.forEach(item=>{const topic=bulletinTopicOf(item);if(!groups.has(topic))groups.set(topic,[]);groups.get(topic).push(item)});
 const contents=el('nav','bulletin-contents');contents.setAttribute('aria-label','简报目录');page.append(contents);
 let index=0;for(const [topic,records]of groups){const group=el('section','bulletin-group');group.id='bulletin-section-'+index++;const anchor=el('a','',topic+' · '+records.length);anchor.href='#'+group.id;contents.append(anchor);group.append(el('h2','bulletin-topic',topic));records.forEach((item,i)=>group.append(bulletinCard(item,i+1)));page.append(group)}
}
function bulletinCard(item,index){
 const card=el('article','bulletin-card'),editorial=bulletinEditorial(item.note),review=item.ai?.status==='success'&&item.ai?.review?.schemaVersion===1?item.ai.review:null;
 const meta=el('div','bulletin-meta');append(meta,el('span','bulletin-number',String(index).padStart(2,'0')),el('span','',[bulletinJournalOf(item),item.date,itemDisplayType(item)].filter(Boolean).join(' · ')));if(/preprint|posted-content|预印本/i.test(item.type||''))meta.append(el('span','pill','预印本'));card.append(meta,el('h3','bulletin-paper-title',item.title));if(item.authors)card.append(el('p','bulletin-authors',item.authors));
 const section=(title,text)=>{if(typeof text!=='string'||!text.trim())return;const block=el('section','bulletin-reading-section');append(block,el('h4','',title),el('p','',text));card.append(block)};
 if(editorial&&['中文摘要','核心发现','简评','适合读者'].some(k=>editorial[k])){for(const label of ['中文摘要','核心发现','简评','适合读者'])section(label,editorial[label])}
 else if(review){section('研究问题',review.question);section('方法',review.method);section('核心发现',review.conclusions);section('贡献',review.contribution);section('简评',review.limitations);section('阅读建议',review.reading?.reason)}
 else{section('原文摘要',item.abstract);if(!item.abstract)card.append(el('p','bulletin-missing','摘要未提供'))}
 const footer=el('div','bulletin-card-footer');footer.append(oaControl(item));
 const url=item.doi?'https://doi.org/'+item.doi:item.url;if(safeURL(url))footer.append(link('原文 ↗',url));
 footer.append(btn('资料与笔记',()=>{view='library';collection='all';query='';tag='';selected=item.id;detailTab='reading';render()},'text-btn'));card.append(footer);return card;
}

let selectedAttachment=null,attachmentInfoDispose=null,attachmentInfoGeneration=0,libraryInspectorCollapsed=false;
function attachmentDisplayTitle(attachment){const name=attachment.name||attachment.filename||'附件';return name.replace(/\.(pdf|png|jpe?g|md|markdown|txt)$/i,'')||name}
function attachmentDate(value){if(!value)return '未提供';const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{hour12:false}):'未提供'}
async function mountLibraryAttachment(host,attachment,pages){
 const generation=++attachmentInfoGeneration;
 try{
  if(sessionExpired||!sessionUser){if(pages)pages.textContent='未读取';return}
  previewModule=await import('/attachment-preview.mjs?v=c951d8e70ac71cc3');if(generation!==attachmentInfoGeneration)return;
  attachmentInfoDispose=previewModule.mountAttachmentInfo(host,attachment,{userId:sessionUser.id,onExpired:expireSession,onOpen:()=>previewAttachment(attachment),onMetadata:value=>{if(generation===attachmentInfoGeneration&&pages)pages.textContent=Number.isInteger(value.numPages)&&value.numPages>0?String(value.numPages):'未读取'},onError:()=>{if(generation===attachmentInfoGeneration&&pages)pages.textContent='未读取'}})
 }catch(error){if(generation===attachmentInfoGeneration){if(pages)pages.textContent='未读取';host.append(el('p','hint',error.message||'预览暂不可用，请下载查看'))}}
}
function openAttachmentParentSection(item,label,field){
 selectedAttachment=null;libraryInspectorCollapsed=false;renderLibraryResults();
 const section=[...document.querySelectorAll('.library-info-section')].find(node=>node.dataset.sectionLabel===label);
 if(section){section.open=true;section.scrollIntoView?.({block:'start'})}
 if(field)$('#libraryField-'+field)?.focus();
}
function libraryAttachmentInspector(parent,item,attachment){
 const name=attachment.name||attachment.filename||'附件',isLink=attachment.kind==='link',isPDF=!isLink&&/\.pdf$/i.test(name);
 parent.dataset.attachment='true';parent.append(el('h2','library-record-heading',attachmentDisplayTitle(attachment)));
 const section=el('details','library-info-section library-attachment-information');section.open=true;section.append(el('summary','','附件信息'));
 let pages=null,thumb=null;
 if(isLink){section.append(el('p','library-attachment-url',attachment.url),webLink('打开网页',attachment.url))}
 else{
  thumb=el('div','library-file-thumbnail');thumb.setAttribute('aria-label','文件首页预览');section.append(thumb);
  const metadata=el('dl','metadata library-attachment-metadata');
  const add=(label,value)=>{const valueNode=el('dd','',value);append(metadata,el('dt','',label),valueNode);return valueNode};
  add('标题',attachmentDisplayTitle(attachment));add('文件名',name);
  if(isPDF)pages=add('页数','读取中…');
  add('修改日期',attachmentDate(attachment.updatedAt));
  add('已索引','未建立全文索引');
  section.append(metadata);
  const actions=el('div','library-attachment-actions');actions.append(btn('预览',()=>previewAttachment(attachment),'text-btn'));
  if(isPDF)actions.append(btn('检索文献信息',()=>identifyAttachment(item,attachment),'text-btn'));
  if(liveItems().some(x=>x.id!==item.id))actions.append(btn('移动…',()=>chooseAttachmentParent(item,attachment),'text-btn'));
  actions.append(btn('删除附件…',()=>deleteLibraryAttachment(item,attachment),'text-btn'));
  const download=el('a','text-btn','下载');download.href='/api/attachments/'+encodeURIComponent(attachment.id);download.download=name;actions.append(download);section.append(actions);
  const facts=el('details','library-file-facts');facts.append(el('summary','','文件详情'));const details=el('dl','metadata');
  for(const[label,value]of [['大小',Number.isFinite(attachment.size)?Math.ceil(attachment.size/1024)+' KB':null],['类型',attachment.mime||attachment.type],['上传日期',attachment.createdAt?attachmentDate(attachment.createdAt):null]])if(value)append(details,el('dt','',label),el('dd','',value));
  facts.append(details);section.append(facts)
 }
 parent.append(section);
 const groups=[
  {label:'文库和分类',values:(item.collectionIds||[]).map(id=>state.collections.find(c=>c.id===id)?.name).filter(Boolean),target:'收藏集'},
  {label:(item.tags||[]).length+' 个标签',values:item.tags||[],target:'标签',field:'tags'},
  {label:(item.links||[]).length+' 个相关',values:(item.links||[]).map(relation=>state.topics.find(t=>t.id===relation.topic)?.title).filter(Boolean),target:'关联'}
 ];
 for(const group of groups){
  const detail=el('details','library-info-section'),summary=el('summary','',group.label);summary.title=group.target==='关联'?'所属条目的知识域关联':'所属条目的'+group.target;
  const edit=btn('＋',event=>{event?.preventDefault?.();event?.stopPropagation?.();openAttachmentParentSection(item,group.target,group.field)},'library-section-add');edit.setAttribute('aria-label','编辑所属条目的'+group.target);edit.title='编辑所属条目的'+group.target;summary.append(edit);detail.append(summary);
  if(group.values.length)group.values.forEach(value=>detail.append(el('p','library-section-value',value)));else detail.append(el('p','hint','所属条目暂无'+group.target));parent.append(detail)
 }
 parent.append(referencesSection(item,{open:true}));
 parent.append(btn('‹ '+item.title,()=>{selectedAttachment=null;renderLibraryResults()},'text-btn library-parent-return'));
 if(thumb)mountLibraryAttachment(thumb,attachment,pages)
}
function mountLibraryInspectorRail(detail,hasItem){
 const index=el('nav','library-section-index');index.setAttribute('aria-label','条目章节');
 const toggle=btn('',()=>{libraryInspectorCollapsed=!libraryInspectorCollapsed;renderLibraryResults()},'library-pane-toggle');toggle.append(libraryGlyph('pane'));toggle.setAttribute('aria-label',libraryInspectorCollapsed?'展开条目窗格':'收起条目窗格');toggle.title='开/合条目窗格';toggle.setAttribute('aria-expanded',String(!libraryInspectorCollapsed));toggle.setAttribute('aria-controls','libraryInspectorContent');index.append(toggle);
 const sections=[...detail.children].filter(node=>node.tagName?.toLowerCase()==='details');
 for(const section of sections){const summary=section.children[0],label=summary._libraryLabel||summary.childNodes?.[0]?.textContent||summary.textContent.replace('＋','');section.dataset.sectionLabel=label;summary.prepend(libraryGlyph(librarySectionGlyph(label)));const button=btn('',()=>{libraryInspectorCollapsed=false;$('#content').dataset.inspectorCollapsed='false';toggle.setAttribute('aria-label','收起条目窗格');toggle.setAttribute('aria-expanded','true');section.open=true;section.scrollIntoView?.({block:'start'})},'');button.append(libraryGlyph(librarySectionGlyph(label)));button.setAttribute('aria-label',label);button.title=label;index.append(button)}
 if(!hasItem)for(const[label,glyph]of [['信息','info'],['摘要','abstract'],['附件','attachment'],['笔记','note'],['文库和分类','library'],['标签','tag'],['相关','related']]){const button=btn('',()=>{},'');button.append(libraryGlyph(glyph));button.setAttribute('aria-label',label);button.title=label+'（请先选择条目）';button.disabled=true;button.dataset.uiDisabled='true';index.append(button)}
 const content=el('div','library-inspector-content');content.id='libraryInspectorContent';content.append(...detail.children);detail.replaceChildren(content,index);$('#content').dataset.inspectorCollapsed=String(libraryInspectorCollapsed)
}
const libraryDrafts=new Map();
let librarySaving=false;
function libraryDraft(item){if(libraryDrafts.has(item.id)&&libraryDrafts.get(item.id).owner!==sessionUser?.id)libraryDrafts.delete(item.id);if(libraryDrafts.has(item.id)&&!libraryDrafts.get(item.id).dirty){const clean=libraryDrafts.get(item.id);clean.item=clone(state.items.find(x=>x.id===item.id)||item);clean.base=clone(clean.item)}if(!libraryDrafts.has(item.id))libraryDrafts.set(item.id,{item:clone(item),base:clone(item),owner:sessionUser?.id,isNew:!state.items.some(x=>x.id===item.id),changed:new Set(),generation:0,dirty:false,error:''});return libraryDrafts.get(item.id)}
function savedDraftWorkspace(result,expectedRevision){
 if(!result?.state||result.revision!==expectedRevision+1)throw Error('保存响应不完整，请刷新核实');
 if(result.revision<revision)return {state,revision};
 if(!workspaceResponseCanAdvance(result))throw Error('保存结果待核实');
 return result;
}
function libraryDraftStatus(id){const draft=libraryDrafts.get(id),node=$('#librarySaveStatus');if(node&&selected===id){node.textContent=draft?.error||'';const box=$('#librarySaveState');if(box)box.hidden=!draft?.error;for(const button of box?.children||[])if(button.tagName?.toLowerCase()==='button')button.hidden=!draft?.error}}
function updateLibraryDraft(id,key,value){const draft=libraryDrafts.get(id);if(!draft)return;draft.item[key]=value;draft.changed.add(key);draft.generation++;draft.dirty=true;draft.error='';libraryDraftStatus(id)}
async function saveLibraryDraft(id){
 const draft=libraryDrafts.get(id);if(!draft||!draft.dirty||draft.error||draft.composing||sessionExpired||!state)return false;
 if(!draft.item.title.trim()){draft.error=draft.isNew?'':'标题不能为空，修改尚未保存';libraryDraftStatus(id);return false}
 if(draft.item.url&&!safeURL(draft.item.url)){draft.error='链接只支持 http 或 https';libraryDraftStatus(id);return false}
 if(busy||librarySaving){setTimeout(()=>saveLibraryDraft(id),150);return false}
 const current=state.items.find(x=>x.id===id);if(!current&&!draft.isNew){draft.error='条目已不在当前资料库，未保存的内容仍保留';libraryDraftStatus(id);return false}if(draft.owner!==sessionUser?.id)return false;if(current&&[...draft.changed].some(key=>JSON.stringify(current[key])!==JSON.stringify(draft.base[key])&&JSON.stringify(current[key])!==JSON.stringify(draft.item[key]))){draft.error='此字段已在其他操作中修改，输入已保留；请核对后重新编辑';libraryDraftStatus(id);return false}const submittedFields=[...draft.changed],sentDraft=clone(draft.item),generation=draft.generation,owner=sessionUser?.id,snapshot=current?{...clone(current),...Object.fromEntries([...draft.changed].map(key=>[key,clone(draft.item[key])]))}:clone(draft.item),baseRevision=revision,next=clone(state);const index=next.items.findIndex(x=>x.id===id);if(index<0)next.items.unshift(snapshot);else next.items[index]=snapshot;
 librarySaving=true;lock(true);libraryDraftStatus(id);
 try{const result=await api('/api/state',{method:'PUT',body:JSON.stringify({state:next,revision:baseRevision})});if(sessionExpired||sessionUser?.id!==owner)return false;const verified=savedDraftWorkspace(result,baseRevision);
 const committed=result.state.items.find(item=>item.id===id);
 const saved=verified.state.items.find(item=>item.id===id);
 if(!committed||!saved||submittedFields.some(key=>JSON.stringify(saved[key])!==JSON.stringify(committed[key])))throw Error('条目已再次修改，请核对；本地输入已保留');
 state=verified.state;revision=verified.revision;nav();renderLibraryTags();draft.isNew=false;if(draft.generation===generation){draft.item=clone(saved);draft.base=clone(saved);draft.changed.clear();draft.dirty=false;draft.error=''}else{const changes=Object.fromEntries(Object.keys(draft.item).filter(key=>JSON.stringify(draft.item[key])!==JSON.stringify(sentDraft[key])).map(key=>[key,draft.item[key]]));draft.item={...clone(saved),...changes};draft.base=clone(saved);draft.changed=new Set(Object.keys(changes))}const cell=[...document.querySelectorAll('[data-library-title]')].find(node=>node.getAttribute('data-library-title')===id);if(cell){cell.textContent=draft.item.title;cell.title=draft.item.title}const attach=$('#libraryAttachButton');if(attach&&selected===id){attach.disabled=false;attach.dataset.uiDisabled='false'}const upload=$('#libraryDraftUpload');if(upload&&selected===id){upload.disabled=false;upload.dataset.uiDisabled='false'}return true
 }catch(error){draft.error=error.message||'保存失败，输入已保留';return false}finally{librarySaving=false;lock(false);libraryDraftStatus(id);if(draft.dirty&&!draft.error&&!draft.composing&&!sessionExpired&&sessionUser?.id===owner)saveLibraryDraft(id)}
}
async function reconcileLibraryDraft(id){const draft=libraryDrafts.get(id),owner=sessionUser?.id;if(!draft||busy||sessionExpired)return;lock(true);try{const result=await api('/api/state');if(sessionExpired||sessionUser?.id!==owner)return;if(!result.state||result.revision===undefined)throw Error('云端响应不完整');state=result.state;revision=result.revision;draft.review=true;renderLibraryResults()}catch(error){draft.error=error.message;libraryDraftStatus(id)}finally{lock(false)}}
function newLibraryItem(type='journal-article'){if(busy||!state)return;if(collection===TRASH)collection='all';if(view!=='library'){view='library';render()}const item={id:uid(),title:'',type,authors:'',date:'',doi:'',url:'',abstract:'',note:'',tags:[],collectionIds:filedIn(),links:[],attachments:[],versions:[],provenance:{source:'manual',retrievedAt:new Date().toISOString()},ai:{status:'not_connected'}};const draft=libraryDraft(item);draft.dirty=true;selected=item.id;renderLibraryResults();$('#libraryField-title')?.focus()}
const libraryItemTypes=[['journal-article','期刊文章'],['book','图书'],['book-chapter','图书章节'],['conference-paper','会议论文'],['thesis','学位论文'],['report','报告'],['webpage','网页'],['newspaper-article','报纸文章'],['magazine-article','杂志文章'],['dataset','数据集'],['preprint','预印本'],['standard','标准'],['patent','专利'],['manuscript','手稿'],['document','文档'],['encyclopedia-article','百科全书条目'],['dictionary-entry','词典词条'],['blog-post','博客文章'],['forum-post','论坛帖子'],['letter','信件'],['email','电子邮件'],['interview','访谈'],['presentation','演示文稿'],['computer-program','计算机程序'],['artwork','艺术品'],['map','地图'],['audio-recording','音频'],['video-recording','视频'],['film','电影'],['podcast','播客'],['radio-broadcast','广播节目'],['tv-broadcast','电视节目'],['case','法律案例'],['bill','法案'],['statute','法规'],['hearing','听证会'],['instant-message','即时消息'],['note','笔记']];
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
function libraryPopup(label,glyph){const menu=el('details','library-new-menu library-operation-menu'),summary=el('summary');summary.setAttribute('aria-label',label);summary.title=label;summary.append(libraryGlyph(glyph));menu.append(summary);const panel=el('div','library-operation-options');menu.append(panel);return {menu,panel}}
function libraryIdentifierMenu(){
 const {menu,panel}=libraryPopup('通过标识符添加','search'),form=el('form','identifier-form'),input=el('input');
 input.placeholder='ISBN、DOI、PMID、arXiv ID 或 ADS Bibcode';input.setAttribute('aria-label','文献标识符');input.autocomplete='off';input.spellcheck=false;
 const submit=el('button','outline','检索');submit.type='submit';
 const status=el('p','hint identifier-status');status.hidden=true;status.setAttribute('aria-live','polite');
 const results=el('div','identifier-results');results.setAttribute('aria-live','polite');let generation=0;
 const lookup=async()=>{
  if(busy||!input.value.trim())return;const request=++generation,owner=sessionUser?.id;
  status.hidden=false;status.textContent='正在检索…';results.replaceChildren();lock(true);
  try{
   const identifier=input.value.trim(),terms=[...oneSearchPhrase(identifier),...oneSearchPhrase(identifier.replace(/^(?:https?:\/\/(?:doi\.org\/|arxiv\.org\/(?:abs|pdf)\/)|(?:doi|isbn|pmid|pmc|arxiv)\s*:\s*)/i,''))];const found=await api('/api/identifiers/lookup',{method:'POST',body:JSON.stringify({identifier})});
   if(sessionExpired||sessionUser?.id!==owner||request!==generation)return;
   status.textContent=found.candidates.length?found.source+' · '+found.candidates.length+' 条结果':'没有找到匹配文献';
   for(const candidate of found.candidates){const card=el('div','identifier-result');card.append(hitEl('strong','',candidate.title,terms),hitEl('p','hint',[candidate.authors,candidate.date].filter(Boolean).join(' · '),terms));const hit=searchHitSnippet(terms,candidate.doi,candidate.pmid,candidate.pmcid,candidate.isbn,candidate.arxiv,candidate.url);if(hit)card.append(hitEl('p','identifier-abstract search-hit-context',hit,terms));if(candidate.abstract)card.append(hitEl('p','identifier-abstract',searchHitSnippet(terms,candidate.abstract)||candidate.abstract.slice(0,240)+(candidate.abstract.length>240?'…':''),terms));if(candidate.oa||candidate.pdfUrl)card.append(el('span','identifier-oa','开放获取'));const actions=el('div','identifier-actions'),original=candidate.url||(candidate.doi?'https://doi.org/'+candidate.doi:'');actions.append(btn(candidate.oa||candidate.pdfUrl?'添加并下载全文':'添加到文库',async()=>{if(await addIdentifierCandidate(candidate,owner)){menu.open=false;generation++}},'outline'));actions.append(oaControl(candidate));if(original)actions.append(link('打开原文',original));if(candidate.pdfUrl&&candidate.pdfUrl!==original)actions.append(link('打开 PDF',candidate.pdfUrl));card.append(actions);results.append(card)}
  }catch(e){if(request===generation)status.textContent=e.message}finally{lock(false)}
 };
 form.onsubmit=event=>{event.preventDefault();lookup()};
 input.oninput=()=>{if(!input.value.trim()){status.hidden=true;status.textContent='';results.replaceChildren()}};
 menu.ontoggle=()=>{if(menu.open)input.focus()};
 form.append(input,submit);panel.append(form,status,results);return menu;
}
async function addIdentifierCandidate(candidate,expectedOwner=sessionUser?.id){if(busy||sessionExpired||!state||sessionUser?.id!==expectedOwner)return false;const duplicate=state.items.find(i=>candidate.doi&&i.doi?.toLowerCase()===candidate.doi.toLowerCase()||candidate.pmid&&i.pmid===candidate.pmid||candidate.isbn&&i.isbn===candidate.isbn||candidate.arxiv&&i.arxiv===candidate.arxiv);if(duplicate){if(!duplicate.deletedAt)attachIdentifierPdf(candidate,duplicate.id,expectedOwner);view='library';collection=duplicate.deletedAt?TRASH:'all';query='';tag='';selected=duplicate.id;render();return true}newLibraryItem(candidate.type||'document');const id=selected;for(const key of ['title','authors','date','type','doi','url','abstract','journal','pmid','pmcid','isbn','arxiv','pdfUrl'])if(typeof candidate[key]==='string'&&candidate[key])updateLibraryDraft(id,key,candidate[key]);const saved=await saveLibraryDraft(id);if(saved){render();void attachIdentifierPdf(candidate,id,expectedOwner)}return saved}
const oaJobs=new Map();
let oaQueue=Promise.resolve();
function oaCandidate(c){
 const ids=c.provenance?.identifiers||{};
 return {...Object.fromEntries(['doi','pmid','pmcid','arxiv','title'].map(k=>[k,String(c[k]||ids[k]||'')])),pdfUrl:String(c.pdfUrl||c.provenance?.pdfUrl||''),url:String(c.url||''),oa:c.oa===true};
}
function oaIdentifier(c){
 const ids=oaCandidate(c);return ['doi','pmid','pmcid','arxiv','pdfUrl'].find(k=>ids[k])||(/\.pdf(?:[?#]|$)/i.test(ids.url)?'url':'');
}
function oaItem(c){
 const ids=oaCandidate(c),exact=state.items.find(i=>!i.deletedAt&&(i===c||i.id===c.id));
 if(exact)return exact;
 return state.items.find(i=>!i.deletedAt&&['doi','pmid','pmcid','arxiv'].some(k=>ids[k]&&oaCandidate(i)[k].toLowerCase()===ids[k].toLowerCase()));
}
function oaPdf(item){return item?.attachments?.find(a=>a.kind!=='link'&&(a.mime==='application/pdf'||/\.pdf$/i.test(a.name||a.filename)))}
function oaKey(c,id){const k=oaIdentifier(c);return sessionEpoch+':'+(id||k+':'+oaCandidate(c)[k])}
function oaRefresh(){document.querySelectorAll('[data-oa-control]').forEach(node=>node.refreshOA?.())}
function oaRun(candidate,itemId,download,expectedOwner=sessionUser?.id){
 const epoch=sessionEpoch,key=oaKey(candidate,itemId),previous=oaJobs.get(key);
 if(sessionExpired||sessionUser?.id!==expectedOwner||previous?.pending||oaPdf(state.items.find(i=>i.id===itemId)))return;
 oaJobs.set(key,{pending:true,label:download?'等待下载':'正在查找'});oaRefresh();
 const current=()=>!sessionExpired&&sessionRequestCurrent(epoch,expectedOwner);
 const run=async()=>{
  if(!current())return;
  try{
   oaJobs.set(key,{pending:true,label:download?'正在获取全文':'正在查找'});oaRefresh();
   const result=await api('/api/identifiers/attach',{method:'POST',body:JSON.stringify({itemId,candidate:oaCandidate(candidate),checkOnly:!download})});
   if(!current())return;
   if(result.attached){
    if(!result.state||!Number.isInteger(result.revision))throw Error('附件保存响应不完整');
    if(result.revision>revision){state=result.state;revision=result.revision}
    oaJobs.delete(key);
   }else oaJobs.set(key,{status:result.status,url:result.url});
  }catch(error){if(current())oaJobs.set(key,{status:'failed',error:error.message})}
  finally{if(current())oaRefresh()}
 };
 if(download)oaQueue=oaQueue.then(run,run);else void run();
}
function attachIdentifierPdf(candidate,itemId,owner=sessionUser?.id){
 if(oaIdentifier(candidate))oaRun(candidate,itemId,true,owner);
}
function queueImportedOriginals(rows){
 for(const c of rows){const item=oaItem(c);if(item)attachIdentifierPdf(c,item.id)}
 oaRefresh();
}
function oaControl(candidate){
 const box=el('span','attachment-actions');box.dataset.oaControl='';box.setAttribute('aria-live','polite');
 box.refreshOA=()=>{
  box.replaceChildren();
  const item=oaItem(candidate),pdf=oaPdf(item),job=oaJobs.get(oaKey(candidate,item?.id));
  const publisher=safeURL(candidate.url)||(candidate.doi?'https://doi.org/'+encodeURI(candidate.doi):'');
  if(pdf){const download=el('a','text-btn','下载原文');download.href='/api/attachments/'+encodeURIComponent(pdf.id);download.download=pdf.name||pdf.filename||'paper.pdf';box.append(btn('阅读原文',()=>previewAttachment(pdf),'text-btn'),download);return}
  if(!oaIdentifier(candidate)){if(publisher)box.append(link('打开原文页面',publisher));return}
  if(job?.pending){box.append(el('span','hint',job.label));return}
  if(job?.status==='missing'){box.append(el('span','hint','未找到开放版本'));if(publisher)box.append(link('出版商页面',publisher))}
  if(job?.status==='failed'){box.append(el('span','hint',job.error||'来源访问失败'));if(publisher)box.append(link('出版商页面',publisher))}
  if(job?.status==='available'&&!item){if(safeURL(job.url))box.append(link('打开开放版本',job.url));return}
  const save=Boolean(item&&(oaCandidate(candidate).pdfUrl||oaCandidate(candidate).arxiv||job?.status==='available'||job?.status==='failed'));
  box.append(btn(save?(job?.status==='failed'?'重试下载':'下载并保存'):job?'重新查找':'查找原文',()=>oaRun(candidate,item?.id,save),'text-btn'));
 };
 box.refreshOA();return box;
}
function libraryFileMenu(){const {menu,panel}=libraryPopup('文件操作','attachment');const pick=standalone=>{menu.open=false;const itemId=selected,owner=sessionUser?.id,targetCollection=collection===TRASH?'all':collection;if(!standalone&&(!itemId||!state.items.some(i=>i.id===itemId)))return;const item=standalone?{title:'新文件',attachments:[]}:state.items.find(i=>i.id===itemId);openMacFilePicker(item,{onSubmit:async(file,active)=>{if(!active()||sessionExpired||sessionUser?.id!==owner)return;if(standalone)return uploadStandaloneFile(file,targetCollection,owner);if(!state.items.some(i=>i.id===itemId))return;if(libraryDrafts.get(itemId)?.dirty&&!await saveLibraryDraft(itemId))return;if(!active()||sessionExpired||sessionUser?.id!==owner)return;await uploadAttachment(itemId,file)}})};panel.append(btn('添加文件…',()=>pick(true),'text-btn'),btn('添加网页链接…',()=>{menu.open=false;libraryLinkEditor(false)},'text-btn'));const attach=btn('附加文件…',()=>pick(false),'text-btn');attach.id='libraryAttachButton';attach.disabled=!state.items.some(i=>i.id===selected);panel.append(attach);const url=btn('附加网页链接…',()=>{menu.open=false;libraryLinkEditor(true)},'text-btn');url.id='libraryAttachLinkButton';url.disabled=attach.disabled;panel.append(url);return menu}
async function uploadStandaloneFile(file,targetCollection=collection,expectedOwner=sessionUser?.id){if(!file||busy||sessionExpired||sessionUser?.id!==expectedOwner)return;const owner=sessionUser?.id;lock(true);try{const result=await api('/api/files'+(targetCollection!=='all'?'?collectionId='+encodeURIComponent(targetCollection):''),{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}});if(sessionExpired||sessionUser?.id!==owner)return;if(!result.state||result.revision===undefined||!result.itemId)throw Error('文件保存响应不完整，请刷新核实');const verified=await verifyLibraryMutation(result,owner);state=verified.state;revision=verified.revision;selected=result.itemId;selectedAttachment=result.attachment?.id||null;view='library';render();notify('文件已添加');if(result.attachment&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(file.name))void previewAttachment(result.attachment)}catch(error){notify(error.message,true)}finally{lock(false)}}
function libraryLinkEditor(attach){const target=attach?selected:null;if(attach&&!state.items.some(i=>i.id===target))return;openLibraryEditor(attach?'附加网页链接':'添加网页链接',async form=>{const url=form.get('url').trim(),title=form.get('title').trim()||url;let parsed;try{parsed=new URL(url)}catch{throw Error('请输入完整 HTTP 或 HTTPS 地址')}if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('链接只支持无登录凭证的 HTTP 或 HTTPS 地址');if(attach){const owner=sessionUser?.id;lock(true);try{const result=await api('/api/attachment-links',{method:'POST',body:JSON.stringify({itemId:target,name:title,url:parsed.href,revision})});if(sessionExpired||sessionUser?.id!==owner)return;const verified=await verifyLibraryMutation(result,owner);state=verified.state;revision=verified.revision;selected=target;render();$('#editor').close()}finally{lock(false)}}else{const n=clone(state);n.items.unshift({id:uid(),title,type:'webpage',url:parsed.href,authors:'',date:'',doi:'',abstract:'',note:'',tags:[],collectionIds:filedIn(),links:[],attachments:[],versions:[]});if(await mutate(n)){selected=n.items[0].id;render();$('#editor').close()}}});field('url','网址','','url',true).required=true;field('title','标题（可选）','','text',true)}
function libraryNewMenu(){const menu=el('details','library-new-menu'),summary=el('summary');summary.title='新建条目';summary.setAttribute('aria-label','新建条目');append(summary,libraryGlyph('new'),el('span','sr-only','＋ 新建条目'));menu.append(summary);const choices=el('div','library-type-menu');for(const[type,label]of libraryItemTypes)choices.append(btn(label,()=>{menu.open=false;newLibraryItem(type)},'text-btn'));menu.append(choices);return menu}
const referenceCache=new Map(),itemMetricsCache=new Map(),referenceDetailCache=new Map();
function itemMetricsKey(item){return [sessionUser?.id||'',item.id,item.doi||'',item.pmid||''].join('|')}
function referenceCacheKey(item){return [sessionUser?.id||'',item.id,item.doi||'',item.pmid||''].join('|')}
function exportReferencesRIS(references,item){
 const lines=[];
 for(const ref of references||[]){
  lines.push('TY  - JOUR');if(ref.title)lines.push('TI  - '+ref.title);
  const authors=String(ref.authors||''),names=authors.includes(';')?authors.split(/\s*;\s*/):String(ref.id||'').startsWith('crossref-')?[authors]:authors.split(/,\s*/);for(const author of names.map(name=>name.trim()).filter(Boolean))lines.push('AU  - '+author);
  if(ref.journal)lines.push('T2  - '+ref.journal);if(ref.year)lines.push('PY  - '+ref.year);
  if(ref.volume)lines.push('VL  - '+ref.volume);if(ref.issue)lines.push('IS  - '+ref.issue);if(ref.pages)lines.push('SP  - '+ref.pages);
  if(ref.doi)lines.push('DO  - '+ref.doi);if(ref.url)lines.push('UR  - '+ref.url);lines.push('ER  - ','');
 }
 if(!lines.length)return;
 const blob=new Blob([lines.join('\r\n')],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),anchor=el('a');
 anchor.href=url;anchor.download=(item.title||'references').replace(/[\\/:*?"<>|]/g,'_').slice(0,80)+'.ris';
 document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function renderItemMetrics(host,metrics){
 host.replaceChildren();
 const cas=metrics?.journalRank?.cas,jcr=metrics?.journalRank?.jcr;
 const rows=[
  ['中科院分区',cas?`${cas.tier} 区${cas.top?' Top':''}`:'未收录'],
  ['IF',Number.isFinite(jcr?.impactFactor)?`${jcr.impactFactor}（JCR ${jcr.year}）`:'未收录'],
  ['被引',Number.isFinite(metrics?.citedBy)?`${metrics.citedBy} 次`:'—']
 ];
 const dl=el('dl','metadata library-info-metrics-list');
 for(const [label,value] of rows){append(dl,el('dt','',label),el('dd','',value))}
 host.append(dl);
}
async function loadItemMetrics(item,host){
 const key=itemMetricsKey(item),owner=sessionUser?.id,cached=itemMetricsCache.get(key);
 if(cached){renderItemMetrics(host,cached);return}
 host.textContent='读取期刊指标…';
 try{
  const metrics=await api('/api/items/metrics',{method:'POST',body:JSON.stringify({itemId:item.id})});
  if(sessionExpired||sessionUser?.id!==owner)return;
  itemMetricsCache.set(key,metrics);renderItemMetrics(host,metrics);
 }catch(error){if(host.isConnected!==false)host.textContent=error.message||'期刊指标暂不可用'}
}
let referenceCard=null;
function markReferenceRow(row,on){if(!row)return;row.className=row.className.replace(/(^|\s)active(?=\s|$)/g,'').trim()+(on?' active':'');row.setAttribute('aria-expanded',String(on))}
function closeReferenceCard(){const card=referenceCard;referenceCard=null;if(!card)return;markReferenceRow(card.row,false);card.node.remove();document.removeEventListener?.('pointerdown',card.outside,true);document.removeEventListener?.('keydown',card.key,true)}
function referenceInLibrary(ref){const doi=String(ref.doi||'').toLowerCase(),title=String(ref.title||'').trim().toLowerCase();return state.items.find(x=>!x.deletedAt&&(doi?String(x.doi||'').toLowerCase()===doi:title&&String(x.title||'').trim().toLowerCase()===title))}
function placeReferenceCard(node,row){const r=row.getBoundingClientRect?.();if(!r)return;const vw=globalThis.innerWidth||1280,vh=globalThis.innerHeight||800,w=Math.min(560,Math.max(280,r.left-24));node.style.width=w+'px';node.style.left=Math.max(12,r.left-w-12)+'px';const h=node.offsetHeight||240;node.style.top=Math.max(12,Math.min(r.top,vh-h-12))+'px'}
function openReferenceCard(ref,row,item){
 if(referenceCard?.ref===ref){closeReferenceCard();return}
 closeReferenceCard();
 const node=el('div','reference-card');node.id='referenceCard';node.setAttribute('role','dialog');node.setAttribute('aria-label',ref.title||'参考文献');node.tabIndex=-1;
 const card={ref,row,node,outside:e=>{if(!node.contains(e.target)&&!row.contains(e.target))closeReferenceCard()},key:e=>{if(e.key==='Escape'){e.preventDefault();closeReferenceCard();row.focus?.()}}};
 referenceCard=card;markReferenceRow(row,true);
 document.body.append(node);paintReferenceCard(card,referenceDetailCache.get(referenceDetailKey(ref)),item);placeReferenceCard(node,row);
 document.addEventListener?.('pointerdown',card.outside,true);document.addEventListener?.('keydown',card.key,true);
 if(!referenceDetailCache.has(referenceDetailKey(ref)))void loadReferenceDetail(card,item);
}
function referenceDetailKey(ref){return JSON.stringify([sessionUser?.id||'',...['pmid','doi','title','authors','journal','year','url'].map(key=>String(ref[key]||'').trim())])}
async function loadReferenceDetail(card,item){
 const ref=card.ref,key=referenceDetailKey(ref),owner=sessionUser?.id;
 try{const detail=await api('/api/references/detail',{method:'POST',body:JSON.stringify({reference:{pmid:ref.pmid||'',doi:ref.doi||'',title:ref.title||''}})});if(sessionExpired||sessionUser?.id!==owner)return;referenceDetailCache.set(key,detail);if(referenceCard===card){paintReferenceCard(card,detail,item);placeReferenceCard(card.node,card.row)}}
 catch(error){if(referenceCard===card)paintReferenceCard(card,{error:error.message||'摘要读取失败'},item)}
}
function paintReferenceCard(card,detail,item){
 const ref=card.ref,d=detail&&!detail.error?detail:{},node=card.node;node.replaceChildren();
 const url=d.url||ref.url,title=d.title||ref.title||ref.doi||'未命名文献';
 const heading=url?webLink(title,url):el('span','',title);heading.className='reference-card-title';node.append(heading);
 const authors=String(d.authors||ref.authors||'').split(/\s*;\s*|,\s+(?=[A-Z][a-z])/).map(x=>x.trim().replace(/\.$/,'')).filter(Boolean);
 if(authors.length)node.append(el('p','reference-card-authors',authors.join(' / ')));
 const venue=[d.journal||ref.journal,d.year||ref.year].filter(Boolean).join(' · ');if(venue)node.append(el('p','reference-card-venue',venue));
 node.append(el('p','reference-card-abstract',detail?.error||(!detail?'读取摘要…':d.abstract||'暂无摘要')));
 const cited=d.citedBy??ref.citedBy,foot=el('div','reference-card-foot');
 foot.append(el('span','reference-card-cited',Number.isFinite(cited)?'被引用 '+cited.toLocaleString('en-US')+' 次':'被引用 —'));
 const owned=referenceInLibrary(ref);
 foot.append(owned?btn('在文库中查看',()=>{closeReferenceCard();revealLibraryItem(owned.id)},'text-btn'):btn('加入文库',async()=>{await importReferenceToLibrary(ref,d);closeReferenceCard()},'text-btn'));
 node.append(foot);
}
async function importReferenceToLibrary(reference,detail){
 if(busy||sessionExpired||!state)return;
 const data={...reference};for(const [key,value] of Object.entries(detail||{}))if(value!==null&&value!==undefined&&(typeof value!=='string'||value.trim()))data[key]=value;
 const doi=String(data.doi||'').toLowerCase(),title=String(data.title||'').trim();
 const duplicate=state.items.find(entry=>doi&&String(entry.doi||'').toLowerCase()===doi||!doi&&String(entry.title||'').trim()===title);
 if(duplicate){revealLibraryItem(duplicate.id);notify('文献已在文库中');return}
 const pmid=String(data.pmid||''),url=String(data.url||(doi?'https://doi.org/'+doi:(pmid?'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/':'')));
 if(!url){notify('该参考文献缺少原文链接，无法加入',true);return}
 const item={id:uid(),title:title||'未命名文献',authors:String(data.authors||''),date:String(data.year||''),type:'journal-article',doi:doi?String(data.doi):'',url,abstract:String(data.abstract||''),journal:String(data.journal||''),pmid,note:'',tags:[],collectionIds:collection!=='all'&&collection!==TRASH?[collection]:[],links:[],attachments:[],versions:[],provenance:{source:'reference',retrievedAt:new Date().toISOString()},ai:{status:'not_connected'}};
 const next=clone(state);next.items.unshift(item);if(await mutate(next,'已加入文库')){revealLibraryItem(item.id);notify('已加入文库')}
}
function referencesSection(item,{open=false}={}){
 const details=el('details','library-info-section');details.open=open;details.append(el('summary','','参考文献'));
 const body=el('div','library-references'),toolbar=el('div','library-references-toolbar'),search=el('input');
 search.type='search';search.placeholder='搜索参考文献';search.setAttribute('aria-label','搜索参考文献');
 const exportButton=btn('导出 RIS',()=>{const cached=referenceCache.get(referenceCacheKey(item));exportReferencesRIS(cached?.references||[],item)},'text-btn');
 toolbar.append(search,exportButton);
 const status=el('p','hint library-references-status'),actions=el('div','library-references-actions'),list=el('div','library-reference-list');
 body.append(toolbar,status,actions,list);details.append(body);
 const key=referenceCacheKey(item),owner=sessionUser?.id;let query='';
 const paint=()=>{
  const cached=referenceCache.get(key),references=cached?.references||[];
  exportButton.disabled=!references.length;exportButton.dataset.uiDisabled=String(exportButton.disabled);
  actions.replaceChildren();list.replaceChildren();
  if(!cached){status.textContent='尚未抓取参考文献';actions.append(btn('抓取参考文献',()=>void load(),'outline'));return}
  if(cached.phase==='loading'){status.textContent='正在抓取参考文献…';return}
  if(cached.error){status.textContent=cached.error;actions.append(btn('重试',()=>void load(),'outline'));return}
  const terms=searchTerms(query),filtered=references.filter(ref=>matchesSearchTerms(terms,ref.title,ref.authors,ref.journal,String(ref.year??''),ref.doi,ref.pmid,referenceDetailCache.get(referenceDetailKey(ref))?.abstract));
  const total=cached.total??references.length;status.textContent=(terms.length?`匹配 ${filtered.length} / ${references.length} 条`:`共 ${total} 条`)+(cached.source?' · '+cached.source:'')+' · 按被引次数排序'+(cached.truncated?' · 已截断':'');
  if(!filtered.length){list.append(el('p','hint','没有匹配的参考文献'));return}
  for(const ref of filtered){const owned=referenceInLibrary(ref),row=el('div','library-reference-item'+(owned?' owned':''));row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-haspopup','dialog');row.setAttribute('aria-expanded','false');
   const text=el('div','library-reference-text');text.append(hitEl('span','library-reference-title',ref.title||ref.doi||'未命名文献',terms));const meta=[Number.isFinite(ref.citedBy)?'被引 '+ref.citedBy.toLocaleString('en-US'):'',ref.year,ref.journal,ref.authors].filter(Boolean).join(' · ');if(meta)text.append(hitEl('span','library-reference-meta',meta,terms));const remaining=hiddenSearchTerms(terms,ref.title,meta),snippet=searchHitSnippet(remaining,ref.title,meta,ref.doi,ref.pmid,referenceDetailCache.get(referenceDetailKey(ref))?.abstract);if(snippet)text.append(hitEl('span','library-reference-meta search-hit-context',snippet,remaining));
   const dot=el('span','library-reference-dot');dot.title=owned?'已在文库中':'';
   const add=btn('+',async e=>{e?.stopPropagation?.();if(referenceInLibrary(ref)){const x=referenceInLibrary(ref);revealLibraryItem(x.id);return}await importReferenceToLibrary(ref,referenceDetailCache.get(referenceDetailKey(ref))||{})},'library-reference-add');add.setAttribute('aria-label',owned?'在文库中查看':'加入文库');add.title=owned?'在文库中查看':'加入文库';
   append(row,dot,text,add);row.onclick=e=>{if(e.target===add)return;openReferenceCard(ref,row,item)};row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openReferenceCard(ref,row,item)}};
   if(referenceCard?.ref===ref){referenceCard.row=row;markReferenceRow(row,true)}
   list.append(row)}
  if(referenceCard&&!filtered.includes(referenceCard.ref))closeReferenceCard();
 };
 const load=async()=>{
  if(referenceCache.get(key)?.phase==='loading')return;
  referenceCache.set(key,{...referenceCache.get(key),phase:'loading',error:''});paint();
  try{
   const result=await api('/api/items/references',{method:'POST',body:JSON.stringify({itemId:item.id})});
   if(sessionExpired||sessionUser?.id!==owner)return;
   referenceCache.set(key,{...result,phase:'ready'});paint();
  }catch(error){if(sessionUser?.id!==owner)return;referenceCache.set(key,{...referenceCache.get(key),phase:'error',error:error.message||'抓取失败'});paint()}
 };
 search.oninput=()=>{query=search.value.trim().toLowerCase();paint()};search.onkeydown=e=>{if(e.key==='Escape'&&search.value){e.preventDefault();e.stopPropagation?.();search.value='';query='';paint()}else if(e.key==='ArrowDown'){const first=list.querySelector?.('.library-reference-item');if(first){e.preventDefault();first.focus()}}};
 details.ontoggle=()=>{if(!details.open)closeReferenceCard();if(details.open&&!referenceCache.has(key))void load()};
 paint();if(open&&!referenceCache.has(key))void load();return details;
}
function libraryInspector(parent,original){
 parent.append(el('h2','library-record-heading',original.title||'未命名条目'));const draft=libraryDraft(original),item=draft.item;const status=el('div','library-save-state');status.id='librarySaveState';const message=el('span','hint');message.id='librarySaveStatus';message.setAttribute('role','status');append(status,message,btn('重试保存',()=>{draft.error='';saveLibraryDraft(item.id)},'text-btn'));status.append(btn('核对云端',()=>reconcileLibraryDraft(item.id),'text-btn'));parent.append(status);if(draft.review){const review=el('section','library-conflict');review.append(el('h3','','核对修改'));const current=state.items.find(x=>x.id===item.id);if(current){for(const key of draft.changed){review.append(el('p','hint',key+' · 云端：'+JSON.stringify(current[key]??'')+' · 我的修改：'+JSON.stringify(item[key]??'')))}review.append(btn('采用我的修改',()=>{draft.base=clone(current);draft.error='';draft.review=false;saveLibraryDraft(item.id)},'outline'),btn('采用云端内容',()=>{libraryDrafts.delete(item.id);renderLibraryResults()},'text-btn'))}else review.append(el('p','hint','云端已没有此条目，请复制保留需要的内容。'));parent.append(review)}libraryDraftStatus(item.id);
 function section(name,open=true){const s=el('details','library-info-section');s.open=open;s.append(el('summary','',name));parent.append(s);return s}
 function input(container,key,label,multiline=false){const fullWidth=['abstract','note','tags'].includes(key),row=el('label','library-property'+(fullWidth?' library-property-full':''),fullWidth?'':label),control=el(multiline?'textarea':'input');control.id='libraryField-'+key;control.value=key==='abstract'&&item.provenance?.source==='wechat'?notePlain(item.note||item.abstract).slice(0,300):item[key]||'';control.setAttribute('aria-label',label);control.oninput=()=>updateLibraryDraft(item.id,key,control.value);let composing=false,saveAfterComposition=false;control.oncompositionstart=()=>{composing=true;draft.composing=true};control.oncompositionend=()=>{composing=false;draft.composing=false;control.oninput();if(saveAfterComposition){saveAfterComposition=false;saveLibraryDraft(item.id)}};control.onblur=()=>{if(composing)saveAfterComposition=true;else saveLibraryDraft(item.id)};row.append(control);container.append(row);return control}
 const info=section('信息');const type=el('select');type.setAttribute('aria-label','条目类型');const types=libraryItemTypes.map(pair=>[...pair]);if(!types.some(([key])=>key===item.type))types.unshift([item.type||'文献',itemDisplayType(item)]);types.forEach(([key,label])=>type.add(new Option(label,key)));type.value=item.type;type.onchange=()=>{updateLibraryDraft(item.id,'type',type.value);saveLibraryDraft(item.id)};info.append(append(el('label','library-property','条目类型'),type));for(const[key,label]of[['title','标题'],['authors','作者'],['journal','期刊'],['date','日期'],['doi','DOI'],['url','网址'],['version','版本']])input(info,key,label,key==='title');
 const source=item.doi?'https://doi.org/'+item.doi:item.url;if(safeURL(source))info.append(link('原文 ↗',source));const infoMetrics=el('div','library-info-metrics');info.append(infoMetrics);void loadItemMetrics(item,infoMetrics);input(section('摘要'),'abstract','摘要',true);input(section('笔记'),'note','笔记',true);
 const tags=section('标签'),tagInput=input(tags,'tags','标签');tagInput.value=(item.tags||[]).join(', ');tagInput.oninput=()=>updateLibraryDraft(item.id,'tags',tagInput.value.split(/[,，]/).map(x=>x.trim()).filter(Boolean));
 const collections=section('收藏集',false);state.collections.forEach(c=>{const check=el('input');check.type='checkbox';check.checked=(item.collectionIds||[]).includes(c.id);check.onchange=()=>{const ids=new Set(draft.item.collectionIds||[]);check.checked?ids.add(c.id):ids.delete(c.id);updateLibraryDraft(item.id,'collectionIds',[...ids]);saveLibraryDraft(item.id)};collections.append(append(el('label','check'),check,el('span','',c.name)))});
 const attachments=section('附件');attachments.id='libraryAttachmentSection';if(!draft.isNew)attachments.append(oaControl(original));for(const a of item.attachments||[]){const row=el('div','attachment'),download=el('a','',a.name||a.filename||'附件');download.href=a.kind==='link'?a.url:'/api/attachments/'+encodeURIComponent(a.id);if(a.kind==='link'){download.target='_blank';download.rel='noopener noreferrer';routeToBrowser(download,a.url)}else download.download=a.name||a.filename||'';row.append(download);if(a.kind!=='link'&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(a.name||a.filename||''))row.append(btn('预览',()=>previewAttachment(a),'text-btn'));if(a.kind!=='link'&&/\.pdf$/i.test(a.name||a.filename||''))row.append(btn('检索文献信息',()=>identifyAttachment(item,a),'text-btn'));attachments.append(row)}attachments.append(btn('添加附件',()=>openMacFilePicker(item),'outline'));if(state.items.some(x=>x.id===item.id)){const upload=el('input');upload.id='libraryFileUpload';upload.type='file';upload.hidden=true;upload.setAttribute('aria-label','上传附件');upload.onchange=async()=>{if(draft.dirty&&!await saveLibraryDraft(item.id))return;await uploadAttachment(item.id,upload.files[0]);renderLibraryResults()};attachments.append(upload)}else{const upload=el('input');upload.type='file';upload.hidden=true;upload.disabled=true;upload.dataset.uiDisabled='true';upload.id='libraryDraftUpload';upload.setAttribute('aria-label','上传附件');upload.onchange=async()=>{if(draft.dirty&&!await saveLibraryDraft(item.id))return;await uploadAttachment(item.id,upload.files[0]);renderLibraryResults()};attachments.append(upload)}
 const related=section('关联',false);let readLinks;const changed=()=>{updateLibraryDraft(item.id,'links',readLinks());saveLibraryDraft(item.id)};readLinks=itemLinkFields(item.links||[],related,changed);
 parent.append(referencesSection(item));
 renderReadingContent(section('阅读',false),item);if(item.ai?.status&&item.ai.status!=='not_connected'){const analysis=section('AI 解析',false);renderItemAI(analysis,item)}else if(state.items.some(x=>x.id===item.id))renderItemAI(section('AI 解析',false),item);
 if(item.versions?.length){const versions=section('历史版本',false);item.versions.forEach(v=>versions.append(el('p','hint',typeof v==='string'?v:JSON.stringify(v))))}
 if(!state.items.some(x=>x.id===item.id)&&!item.title&&!item.authors&&!item.note&&!item.abstract)parent.append(btn('丢弃空白草稿',()=>{libraryDrafts.delete(item.id);selected=null;renderLibraryResults()},'text-btn'));
}

function libraryGlyph(name){const paths={restore:'<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/><path d="M12 7v5l3 2"/>',pdf:'<path d="M6 3h8l4 4v14H6zM14 3v5h4"/><path stroke="#df6570" d="M3 8h10v4H3z"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',link:'<path d="M14 3h7v7m0-7L10 14M10 4H4v16h16v-6"/>',edit:'<path d="m4 16 12-12 4 4L8 20H4zM13 7l4 4"/>',move:'<path d="M5 3h9l4 4v6M14 3v5h4M5 3v18h7m2-4h8m-3-3 3 3-3 3"/>',copy:'<path d="M8 7h12v14H8zM4 17V3h12"/>','folder-add':'<path d="M3 7h7l2-2h8v9M3 7v13h10M3 10h17"/><circle cx="18" cy="18" r="4"/><path d="M18 16v4m-2-2h4"/>','folder-remove':'<path d="M3 7h7l2-2h8v9M3 7v13h10M3 10h17"/><circle cx="18" cy="18" r="4"/><path d="M16 18h4"/>',pane:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M15 4v16M18 8h1M18 12h1M18 16h1"/>',references:'<path d="M10 5H6a3 3 0 0 0-3 3v8h7v-6H6V8h4M21 5h-4a3 3 0 0 0-3 3v8h7v-6h-4V8h4"/>',abstract:'<path d="M4 5h16M4 10h11M4 15h16M4 20h9"/>',reading:'<path d="M12 6v15M12 6C8 3 5 3 2 4v15c3-1 6-1 10 2 4-3 7-3 10-2V4c-3-1-6-1-10 2z"/>',analysis:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',history:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2"/>',folder:'<path d="M3 7h7l2-2h8v15H3z"/><path d="M3 9h17"/>',library:'<path d="m3 8 9-5 9 5M3 9h18M5 10v9m5-9v9m4-9v9m5-9v9M3 21h18"/>',file:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6"/>',trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',attachment:'<path d="m9 17 8-8a3 3 0 0 0-4-4L5 13a5 5 0 0 0 7 7l8-8M8 15l7-7"/>',tag:'<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7" cy="7" r="1"/>',related:'<path d="M9 15H7a5 5 0 0 1 0-10h4m2 14h4a5 5 0 0 0 0-10h-2M8 12h8"/>',info:'<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 7h8M8 11h8M8 15h5"/>',note:'<path d="M4 3h16v14l-4 4H4zM16 21v-4h4M8 8h8M8 12h8"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',filter:'<path d="M3 4h18l-7 8v7l-4 2v-9z"/>',new:'<path d="M5 3h10l4 4v7M15 3v5h4M5 3v18h7"/><circle cx="17" cy="18" r="4"/><path d="M17 16v4m-2-2h4"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'};const node=el('span','library-glyph library-glyph-'+name);node.innerHTML=svg(paths[name]||paths.info);node.setAttribute('aria-hidden','true');return node}
function librarySectionGlyph(label){return /参考文献/.test(label)?'references':/摘要/.test(label)?'abstract':/阅读/.test(label)?'reading':/AI 解析/.test(label)?'analysis':/历史版本/.test(label)?'history':/附件/.test(label)?'attachment':/标签/.test(label)?'tag':/关联|相关/.test(label)?'related':/收藏|分类/.test(label)?'library':/笔记/.test(label)?'note':'info'}
function library(p){const bar=el('div','toolbar library-toolbar');bar.setAttribute('aria-label','资料库工具栏');bar.append(libraryNewMenu(),libraryIdentifierMenu(),libraryFileMenu());const search=el('input');search.type='search';search.placeholder='所有字段和标签';search.setAttribute('aria-label','搜索资料库');search.value=query;search.oninput=()=>{query=search.value;renderLibraryResults()};const filters=el('details','library-filter-menu'),summary=el('summary');summary.setAttribute('aria-label','筛选与排序');summary.append(libraryGlyph('filter'));filters.append(summary);const options=el('div','library-filter-options');const tagChoices=[['','所有标签'],...[...new Set(liveItems().flatMap(x=>x.tags||[]))].sort().map(v=>[v,v])];
 const sortChoices=[['recent','默认顺序'],['date','日期 ↓'],['title','标题 ↑'],['author','作者 ↑']];
 const refreshFilters=[];
 function filterGroup(label,choices,current,change){
  const group=el('div','library-filter-group'),trigger=el('button','library-filter-trigger');
  trigger.type='button';const value=el('span','library-filter-value');
  trigger.append(el('span','',label),value);
  const list=el('div','library-filter-choices');list.hidden=true;list.id='filter-'+uid();
  list.setAttribute('role','group');list.setAttribute('aria-label',label);trigger.setAttribute('aria-controls',list.id);
  function expand(open){list.hidden=!open;trigger.setAttribute('aria-expanded',String(open))}
  function refresh(){
   const selected=current();value.textContent=choices.find(([v])=>v===selected)?.[1]||choices[0][1];
   for(const input of list.querySelectorAll('input'))input.checked=input.value===selected;
   expand(false);
  }
  for(const [v,text] of choices){
   const row=el('label','library-filter-choice'),radio=el('input');radio.type='radio';radio.name=list.id;radio.value=v;
   radio.onchange=()=>{if(radio.checked){change(v);value.textContent=text}};
   row.append(radio,el('span','',text));list.append(row);
  }
  trigger.onclick=()=>{const open=list.hidden;refreshFilters.forEach(fn=>fn());expand(open);if(open)list.querySelector('input:checked')?.focus({preventScroll:true})};
  group.append(trigger,list);options.append(group);refreshFilters.push(refresh);refresh();
 }
 filterGroup('标签',tagChoices,()=>tag,v=>{tag=v;renderLibraryResults();renderLibraryTags()});
 filterGroup('排序',sortChoices,()=>sort,v=>{sort=v;renderLibraryResults()});
 filters.addEventListener('toggle',()=>{if(filters.open)refreshFilters.forEach(fn=>fn())});
 filters.append(options);append(bar,search,filters);bindLibraryMenus(bar);p.append(bar);const workspace=el('div','workspace library-workspace');workspace.id='workspace';p.append(workspace);renderLibraryResults()}
function renderLibraryTags(){const box=$('#libraryTags');if(!box)return;box.replaceChildren();const scoped=state.items.filter(inCollection),counts=new Map();for(const item of scoped)for(const name of new Set(item.tags||[]))counts.set(name,(counts.get(name)||0)+1);if(!counts.size){box.append(el('span','hint','暂无标签'));return}for(const [name,count]of [...counts].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN'))){const b=btn('',()=>{tag=tag===name?'':name;selected=null;render()},'library-tag'+(tag===name?' active':''));b.setAttribute('aria-pressed',String(tag===name));append(b,el('span','',name),el('span','',count));box.append(b)}}
function chooseLibraryItem(id,focusIndex=null){selected=id;renderLibraryResults();if(focusIndex!==null)$('#libraryRow-'+focusIndex)?.focus();else if(matchMedia('(max-width: 1000px)').matches)$('#libraryDetail')?.focus()}
function renderLibraryResults(){closeReferenceCard();closeCollectionMenu();disposeAttachmentInfo();const w=$('#workspace');if(!w)return;const terms=searchTerms(query),items=[...state.items.map(x=>libraryDrafts.has(x.id)&&libraryDrafts.get(x.id).owner===sessionUser?.id&&libraryDrafts.get(x.id).dirty?libraryDrafts.get(x.id).item:x),...[...libraryDrafts.values()].filter(d=>(d.isNew||d.dirty&&d.item.id===selected)&&d.owner===sessionUser?.id&&!state.items.some(x=>x.id===d.item.id)).map(d=>d.item)].filter(x=>x.id===selected&&libraryDrafts.get(x.id)?.dirty||inCollection(x)&&(!tag||(x.tags||[]).includes(tag))&&libraryItemMatches(x,terms));if(sort==='title')items.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'));if(sort==='date')items.sort((a,b)=>(b.date||'').localeCompare(a.date||''));if(sort==='author')items.sort((a,b)=>(a.authors||'').localeCompare(b.authors||'','zh-CN'));if(!items.some(x=>x.id===selected))selected=null;w.replaceChildren();w.dataset.selected=selected?'true':'false';const list=el('section','list');list.setAttribute('aria-label','资料条目');const head=el('div','listhead');append(head,el('span','',`${items.length} 条记录`));list.append(head);if(collection===TRASH){list.oncontextmenu=openTrashContext;list.tabIndex=0;list.setAttribute('aria-haspopup','menu');list.setAttribute('aria-keyshortcuts','Shift+F10');list.onkeydown=event=>{if(event.target===list&&isContextKey(event))openTrashContext(event)}}const table=el('table','library-table');table.setAttribute('aria-label','资料列表');const columns=el('thead'),header=el('tr');for(const [name,key]of [['标题','title'],['创建者','author'],['附件','']]){const cell=el('th');cell.setAttribute('scope','col');if(key){cell.setAttribute('aria-sort',sort===key?(key==='date'?'descending':'ascending'):'none');cell.append(btn(name,()=>{sort=key;renderLibraryResults()},'table-sort'))}else{cell.append(libraryGlyph('attachment'),el('span','sr-only',name));cell.title=name}header.append(cell)}columns.append(header);table.append(columns);const rows=el('tbody');items.forEach((x,index)=>{const row=el('tr','item'+(selected===x.id?' active':''));row.id='libraryRow-'+index;row.tabIndex=0;row.setAttribute('aria-selected',String(selected===x.id));row.setAttribute('aria-haspopup','menu');row.setAttribute('aria-keyshortcuts','Shift+F10');row.oncontextmenu=event=>openLibraryItemContext(event,x.id);row.onclick=()=>{selectedAttachment=null;chooseLibraryItem(x.id)};if(state.items.some(i=>i.id===x.id)){row.draggable=true;row.ondragstart=event=>startLibraryDrag(event,{kind:'item',id:x.id,from:collection,label:x.title});row.ondragend=endLibraryDrag;libraryDropTarget(row,{kind:'item',id:x.id})}row.onkeydown=event=>{if(event.target&&event.target!==row)return;if(isContextKey(event)){openLibraryItemContext(event,x.id)}else if(event.key==='Enter'||event.key===' '){event.preventDefault();chooseLibraryItem(x.id,index)}else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const next=Math.max(0,Math.min(items.length-1,index+(event.key==='ArrowDown'?1:-1)));chooseLibraryItem(items[next].id,next)}else if(event.key==='Delete'&&!x.deletedAt&&state.items.some(i=>i.id===x.id)){event.preventDefault();trashLibraryItem(x.id)}};for(const [value,cls]of [[x.title||'未命名条目','library-item-title'],[x.authors||'','library-item-author']]){const cell=hitEl('td',cls,value,terms);cell.title=value;if(cls==='library-item-title'){cell.textContent='';const text=hitEl('span','library-title-text',value,terms);text.setAttribute('data-library-title',x.id);append(cell,libraryGlyph('file'),text,el('span','sr-only',itemDisplayType(x)));const remaining=hiddenSearchTerms(terms,value,x.authors),snippet=searchHitSnippet(remaining,value,x.authors,librarySearchFields(x));if(snippet)cell.append(hitEl('span','library-search-hit-snippet search-hit-context',snippet,remaining))}row.append(cell)}const attached=el('td','library-item-files'),count=(x.attachments||[]).length;if(count){const b=btn(String(count),event=>{event?.stopPropagation?.();detailTab='connections';selectedAttachment=x.attachments[0]?.id;chooseLibraryItem(x.id)},'attachment-count');b.setAttribute('aria-label',`${x.title}：${count} 个附件`);attached.append(b)}else attached.append(el('span','hint','—'));row.append(attached);rows.append(row);if(selected===x.id)for(const file of x.attachments||[]){const child=el('tr','library-file-row'+(selectedAttachment===file.id?' active':'')),cell=el('td');child.tabIndex=-1;child.id='libraryFile-'+index+'-'+(x.attachments||[]).indexOf(file);child.oncontextmenu=event=>openLibraryItemContext(event,x.id,file.id);cell.colSpan=3;const fileButton=btn('',()=>{selectedAttachment=file.id;renderLibraryResults()},'text-btn');fileButton.setAttribute('aria-haspopup','menu');fileButton.setAttribute('aria-keyshortcuts','Shift+F10');fileButton.onkeydown=event=>{if(isContextKey(event))openLibraryItemContext({...event,preventDefault:()=>event.preventDefault(),stopPropagation:()=>event.stopPropagation?.(),currentTarget:child},x.id,file.id)};append(fileButton,libraryGlyph('file'),hitEl('span','',file.name||file.filename||'附件',terms));cell.append(fileButton);child.append(cell);{child.draggable=true;child.ondragstart=event=>startLibraryDrag(event,{kind:'attachment',id:file.id,itemId:x.id,label:file.name});child.ondragend=endLibraryDrag}rows.append(child)}});table.append(rows);list.append(table);if(!items.length){const blank=el('div','library-empty');blank.append(el('p','',collection===TRASH&&!query&&!tag?'回收站是空的':state.items.length?'没有匹配的条目':'暂无资料'));if(state.items.length&&collection!==TRASH)blank.append(btn('清除搜索与筛选',()=>{query='';tag='';collection='all';render()},'outline'));list.append(blank)}w.append(list);const d=el('section','detail library-inspector');d.id='libraryDetail';d.tabIndex=-1;d.setAttribute('aria-label','条目详情');const item=items.find(x=>x.id===selected);if(item){const close=btn('‹ 返回列表',()=>{selected=null;renderLibraryResults();$('#libraryRow-0')?.focus()},'text-btn library-detail-back');d.append(close);const file=(item.attachments||[]).find(a=>a.id===selectedAttachment);if(file)libraryAttachmentInspector(d,item,file);else libraryInspector(d,item)}else append(d,el('div','library-inspector-empty',items.length?'选择条目查看详情':'此视图中没有条目'));mountLibraryInspectorRail(d,Boolean(item));w.append(d);const attach=$('#libraryAttachButton');if(attach){attach.disabled=!state.items.some(x=>x.id===selected);attach.dataset.uiDisabled=String(attach.disabled)}const attachLink=$('#libraryAttachLinkButton');if(attachLink){attachLink.disabled=!state.items.some(x=>x.id===selected);attachLink.dataset.uiDisabled=String(attachLink.disabled)}libraryDraftStatus(selected);rememberReading()}
function block(parent,name){const b=el('div','detailblock');b.append(el('h3','',name));parent.append(b);return b}
function renderReadingContent(parent,item){
 const editorial=bulletinEditorial(item.note),abstract=String(item.abstract||'').trim(),isWechat=item.provenance?.source==='wechat';
 const comparable=text=>String(text||'').replace(/\s+/g,' ').trim();
 if(abstract&&!isWechat&&(!editorial||comparable(abstract)!==comparable(editorial['中文摘要'])))block(parent,'摘要').append(el('p','',abstract));
 if(editorial){for(const heading of ['中文摘要','核心发现','简评','适合读者'])if(editorial[heading])block(parent,heading).append(el('p','',editorial[heading]))}
 else if(item.note){const body=block(parent,'我的笔记');body.append(...noteLines(item.note))}
}
function details(d,x){const h=el('div','detailhead');append(h,el('span','pill',itemDisplayType(x)),btn('编辑条目',()=>itemEditor(x),'text-btn'));append(d,h,el('h2','',x.title),el('p','meta',[bulletinJournalOf(x),x.date,x.authors].filter(Boolean).join(' · ')));const original=x.doi?'https://doi.org/'+x.doi:x.url;if(safeURL(original))d.append(link('原文 ↗',original));const tabs=el('div','detail-tabs');tabs.setAttribute('role','tablist');[['reading','阅读与笔记'],['metadata','属性'],['connections','附件与关联']].forEach(([id,name])=>{const b=btn(name,()=>{detailTab=id;renderLibraryResults()},detailTab===id?'active':'');b.setAttribute('role','tab');b.setAttribute('aria-selected',String(detailTab===id));tabs.append(b)});d.append(tabs);const meta=el('dl','metadata');[['作者',x.authors],['期刊',bulletinJournalOf(x)],['日期',x.date],['DOI',x.doi],['版本',x.version]].forEach(([k,v])=>{append(meta,el('dt','',k),el('dd','',v||'—'))});append(meta,el('dt','','原文链接'),append(el('dd'),webLink(x.url||'—',x.url)));meta.hidden=detailTab!=='metadata';d.append(meta);const ct=(x.collectionIds||[]).map(id=>state.collections.find(c=>c.id===id)?.name).filter(Boolean);if(ct.length)d.append(el('p','hint','收藏集：'+ct.join(' / ')));const tags=el('div','tags');(x.tags||[]).forEach(t=>tags.append(el('span','pill',t)));d.append(tags);const reading=el('div');reading.hidden=detailTab!=='reading';d.append(reading);renderReadingContent(reading,x);renderItemAI(reading,x);const connections=el('div');connections.hidden=detailTab!=='connections';d.append(connections);const at=block(connections,'附件');(x.attachments||[]).forEach(a=>{const row=el('div','attachment');const l=el('a','',a.name||a.filename||'附件');l.href=a.kind==='link'?a.url:'/api/attachments/'+encodeURIComponent(a.id);if(a.kind==='link'){l.target='_blank';l.rel='noopener noreferrer';routeToBrowser(l,a.url)}else l.download=a.name||a.filename||'';const actions=el('div','attachment-actions');if(a.kind!=='link'&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(a.name||a.filename||''))actions.append(btn('预览',()=>previewAttachment(a),'text-btn'));append(actions,el('span','hint',a.size?Math.ceil(a.size/1024)+' KB':''));append(row,l,actions);at.append(row)});const upload=el('input');upload.type='file';upload.setAttribute('aria-label','上传附件');upload.onchange=()=>uploadAttachment(x.id,upload.files[0]);at.append(upload);const related=block(connections,'知识域关联');related.append(btn('编辑关联',()=>itemEditor(x),'text-btn'));(x.links||[]).forEach(l=>{const row=el('div','detailblock');row.append(btn(`${state.topics.find(t=>t.id===l.topic)?.title||'已移除的知识域'} · ${l.relation}`,()=>{const topic=state.topics.find(t=>t.id===l.topic);if(topic)topicReader(topic)},'text-btn'));if(l.note)row.append(el('p','',l.note));related.append(row)});if(x.versions?.length){const vs=block(d,'历史版本');vs.hidden=detailTab!=='metadata';x.versions.forEach(v=>vs.append(el('p','hint',typeof v==='string'?v:JSON.stringify(v))))}}
let previewModule=null,previewGeneration=0;
function disposeAttachmentInfo(){
 attachmentInfoGeneration++;
 attachmentInfoDispose?.();
 attachmentInfoDispose=null;
}
function closeAttachmentPreview(){disposeAttachmentInfo();previewGeneration++;previewModule?.closePreview()}
async function requestReaderAssist(owner,epoch,input,signal){
 const requireCurrent=()=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');if(sessionExpired||!sessionRequestCurrent(epoch,owner))throw Error('登录账号已变化，请重新打开阅读器')};
 requireCurrent();
 const config=await readProviderConfig(signal);
 requireCurrent();
 const provider=config.secureStorage&&config.providers.find(p=>p.active&&p.hasKey);
 if(!provider)throw Error('请在设置中启用 AI 服务');
 try{
  const response=await api('/api/reader/assist',{method:'POST',signal,body:JSON.stringify({...input,...providerSnapshot(provider)})});
  requireCurrent();
  if(typeof response?.result!=='string'||!response.result.trim())throw Error('模型没有返回有效文本');
  return {result:response.result};
 }catch(error){requireCurrent();throw error}
}
async function openPapergraphModel(owner,epoch,attachmentId,signal){
 const assertCurrent=()=>{signal.throwIfAborted();if(sessionExpired||!sessionRequestCurrent(epoch,owner))throw Error('登录账号已变化，请重新打开阅读器')};
 assertCurrent();
 const config=await readProviderConfig(signal);
 assertCurrent();
 const provider=config.secureStorage&&config.providers.find(p=>p.active&&p.hasKey);
 if(!provider)throw Error('请在设置中启用 AI 服务');
 return async (stage,payload)=>{
  assertCurrent();
  const response=await api('/api/reader/papergraph',{method:'POST',signal,body:JSON.stringify({attachmentId,stage,payload,...providerSnapshot(provider)})});
  assertCurrent();
  if(!response?.result||typeof response.result!=='object'||Array.isArray(response.result))throw Error('没有收到有效的证据图结果');
  return response.result;
 };
}
function restoreReaderDocument(){
 try{
  const id=sessionStorage.getItem('knowhow-reader:'+sessionUser.id);
  const file=id&&findReaderAttachment(id);
  if(file)void previewAttachment(file);
 }catch{}
}
function researchNoteAction(body,id=uid()){
 const owner=sessionUser?.id,epoch=sessionEpoch,now=new Date().toISOString();
 const note={id,body,createdAt:now,updatedAt:now};
 const exists=()=>state?.notes?.some(entry=>entry.id===id);
 const action=btn(exists()?'已保存为笔记':'保存为笔记',async()=>{
  if(action.disabled||sessionExpired||!sessionRequestCurrent(epoch,owner))return;
  action.disabled=true;
  try{
   const baseRevision=revision;
   const result=await api('/api/notes',{method:'PATCH',body:JSON.stringify({base:null,note,revision:baseRevision})});
   if(!sessionRequestCurrent(epoch,owner)||sessionExpired)return;
   if(result.state&&workspaceResponseCanAdvance(result)){state=result.state;revision=result.revision}
   else if(revision===baseRevision&&result.revision===baseRevision+1&&noteRecordSame(result.note,note)){
    state={...state,notes:[note,...(state.notes||[]).filter(n=>n.id!==id)]};revision=result.revision;
   }
   if(!exists())throw Error('请刷新核对笔记');
   action.textContent='已保存为笔记';renderNoteList();
  }catch(error){if(sessionRequestCurrent(epoch,owner)&&!sessionExpired){action.disabled=false;notify(error.message,true)}}
 },'text-btn');
 action.disabled=Boolean(exists());return action;
}
async function previewAttachment(a,anchor){const generation=++previewGeneration;try{if(sessionExpired||!sessionUser)throw Error('请重新登录后预览');previewModule=await import('/attachment-preview.mjs?v=c951d8e70ac71cc3');if(generation!==previewGeneration)return;const owner=sessionUser.id,epoch=sessionEpoch;await previewModule.openPreview(a,{userId:owner,anchor,findAttachment:findReaderAttachment,openAttachment:previewAttachment,noteAction:body=>researchNoteAction(body),onExpired:expireSession,assist:(input,signal)=>requestReaderAssist(owner,epoch,input,signal),papergraph:signal=>openPapergraphModel(owner,epoch,a.id,signal)})}catch(e){if(generation===previewGeneration)notify(e.message||'预览无法载入，请下载查看',true)}}
let identifyDialog=null;
function closeIdentifyDialog(){const dialog=identifyDialog;identifyDialog=null;try{dialog?.close()}catch{}dialog?.remove?.()}
function identifyCandidateMeta(candidate){return [candidate.authors,candidate.journal,candidate.date].filter(Boolean).join(' · ')||'—'}
function openIdentifyDialog(item,attachment,result){
 closeIdentifyDialog();
 const dialog=el('dialog','identify-dialog');dialog.id='identifyDialog';dialog.setAttribute('aria-label','从 PDF 检索文献信息');
 const head=el('div','modal-head');append(head,el('h2','','从 PDF 检索文献信息'),btn('×',closeIdentifyDialog,'icon-button'));
 dialog.append(head,el('p','hint','附件：'+(attachment.name||'PDF')+(result.hints?.doi?' · DOI '+result.hints.doi:'')));
 const list=el('div','identify-results'),terms=evidenceSearchTerms(result.hints?.query,[result.hints?.doi,result.hints?.pmid,result.hints?.pmcid,result.hints?.arxiv]);
 if(!result.candidates.length)list.append(el('p','notice-box',result.reason||'没有找到足够可靠的匹配。请核对 PDF 文字，或先补充 DOI/标题后重试。'));
 result.candidates.forEach(candidate=>{const card=el('article','identify-card');append(card,hitEl('h3','',candidate.title,terms),hitEl('p','meta',identifyCandidateMeta(candidate),terms),hitEl('p','hint',(candidate.doi?'DOI '+candidate.doi:'无 DOI')+' · 来源 '+(candidate.source||'Crossref'),terms));const kinds={doi:'DOI 精确匹配',arxiv:'arXiv 精确匹配',pmid:'PubMed 精确匹配',pmcid:'PMC 精确匹配'},kind=candidate.match?.kind,match=kinds[kind]||(kind==='title'?'标题匹配 '+Math.round((candidate.match.score||0)*100)+'%':'');if(match)card.append(el('span','identify-match',match));const row=el('div','identify-actions');row.append(btn('填入资料',()=>applyIdentifiedMetadata(item,candidate),'primary'));if(safeURL(candidate.url)){const external=link('打开原文',candidate.url);external.className='outline';row.append(external)}card.append(row);list.append(card)});
 dialog.append(list);
 const actions=el('div','modal-actions');actions.append(btn('关闭',closeIdentifyDialog,'outline'));dialog.append(actions);
 document.body.append(dialog);dialog.showModal();identifyDialog=dialog;
}
async function identifyAttachment(item,attachment,{auto=false}={}){
 if(sessionExpired||busy||!state)return;lock(true);
 try{const result=await api('/api/attachments/'+encodeURIComponent(attachment.id)+'/identify',{method:'POST',body:JSON.stringify({itemId:item.id})});if(!Array.isArray(result.candidates)||!result.hints)throw Error('检索结果不完整，请重试');openIdentifyDialog(item,attachment,result)}
 catch(e){notify(auto&&/没有可检索/.test(e.message)?'PDF 已上传，但没有可识别文字；请手动补充标题或 DOI。':e.message,true)}finally{lock(false)}
}
const identifiedTypeLabels={'journal-article':'期刊文章','book-chapter':'图书章节','book-section':'图书章节','proceedings-article':'会议论文','posted-content':'预印本','preprint':'预印本','book':'图书','monograph':'专著','report':'报告','dissertation':'学位论文','dataset':'数据集','peer-review':'同行评审','reference-entry':'参考条目','article':'研究论文','review':'综述'};
async function applyIdentifiedMetadata(item,candidate){
 if(busy||sessionExpired||!state)return;
 if(libraryDrafts.has(item.id)&&libraryDrafts.get(item.id).dirty){notify('请先保存或放弃当前编辑，再填入文献信息',true);return}
 const next=clone(state),current=next.items.find(i=>i.id===item.id);if(!current){notify('条目已不存在，请刷新后重试',true);return}
 for(const key of ['title','authors','date','type','doi','url','abstract','journal'])if(typeof candidate[key]==='string'&&candidate[key].trim())current[key]=candidate[key].trim();
 if(candidate.type)current.type=identifiedTypeLabels[candidate.type]||candidate.type;
 if(candidate.doi)current.url='https://doi.org/'+candidate.doi;
 closeIdentifyDialog();selected=item.id;
 await mutate(next,'已填入文献信息');
}
let macFileDialog=null,macFileInput=null,macFileItem=null,macFileChosen=null,macFileSubmit=null,macFileOwner=null,macSelectedAttachment=null;
function closeMacFilePicker(){const dialog=macFileDialog;macFileDialog=null;macFileInput=null;macFileItem=null;macFileChosen=null;macFileSubmit=null;macFileOwner=null;macSelectedAttachment=null;try{dialog?.close()}catch{}dialog?.remove?.();document.body.classList?.remove?.('mac-file-open')}
function fileSizeLabel(size){return !Number.isFinite(size)||size<=0?'—':size>=1024*1024?(size/1024/1024).toFixed(1)+' MB':Math.max(1,Math.ceil(size/1024))+' KB'}
function fileTypeLabel(file){const name=String(file?.name||''),type=String(file?.type||'');if(/\.pdf$/i.test(name)||type==='application/pdf')return 'PDF 文档';if(/\.(png|jpe?g)$/i.test(name)||type.startsWith('image/'))return '图片';if(/\.md$/i.test(name))return 'Markdown';if(/\.txt$/i.test(name)||type.startsWith('text/'))return '文本';const ext=name.split('.').pop();return ext&&ext!==name?ext.toUpperCase()+' 文件':'未知类型'}
function fileDateLabel(value){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})}
async function submitMacFile(){
 const file=macFileChosen,item=macFileItem,submit=macFileSubmit,dialog=macFileDialog,owner=macFileOwner,active=()=>macFileDialog===dialog&&!sessionExpired&&sessionUser?.id===owner;if(!file||!item||busy||!active())return;if(submit){await submit(file,active);if(active())closeMacFilePicker();return}
 if(!state.items.some(x=>x.id===item.id)&&!String(item.title||'').trim()){notify('请先填写标题，再上传附件',true);return}if(libraryDrafts.get(item.id)?.dirty||!state.items.some(x=>x.id===item.id)){if(!await saveLibraryDraft(item.id)){if(active())notify('草稿尚未保存，请重试',true);return}}
 if(!active())return;closeMacFilePicker();
 await uploadAttachment(item.id,file);
 renderLibraryResults();
}
function openMacFilePicker(item,{onSubmit=null}={}){
 if(!item||busy||sessionExpired||!state)return;closeMacFilePicker();macFileItem=item;macFileSubmit=onSubmit;macFileOwner=sessionUser?.id;const owner=macFileOwner;
 const dialog=el('dialog','mac-file-dialog'),active=()=>macFileDialog===dialog&&!sessionExpired&&sessionUser?.id===owner;dialog.id='macFileDialog';dialog.setAttribute('aria-label','最近使用');
 const window=el('div','mac-file-window'),titlebar=el('div','mac-file-titlebar'),lights=el('div','reader-lights');
 const closeLight=btn('',closeMacFilePicker,'reader-light reader-light-close');closeLight.setAttribute('aria-label','关闭文件选择');
 lights.append(closeLight,el('span','reader-light reader-light-min'),el('span','reader-light reader-light-max'));
 titlebar.append(lights,el('span','mac-file-title','最近使用'),el('span','mac-file-title-spacer'));
 const input=el('input');input.type='file';input.hidden=true;input.accept='.pdf,.png,.jpg,.jpeg,.txt,.md,application/pdf,image/png,image/jpeg,text/plain,text/markdown';macFileInput=input;
 const toolbar=el('div','mac-file-toolbar');
 const search=el('input');search.type='search';search.placeholder='搜索最近文件';search.setAttribute('aria-label','搜索最近文件');
 const add=btn('',()=>{if(active())input.click()},'mac-file-add');add.title='从电脑选择文件';add.setAttribute('aria-label','从电脑选择文件');add.innerHTML=svg('<path d="M12 5v14M5 12h14"/>');
 toolbar.append(search,add);
 const body=el('div','mac-file-body'),side=el('aside','mac-file-sidebar'),main=el('section','mac-file-main');
 const sideRow=(label,path,active=false)=>{const row=el('div','mac-file-side-item'+(active?' active':''));const icon=el('span','mac-file-side-icon');icon.innerHTML=svg(path);append(row,icon,el('span','',label));return row};
 append(side,sideRow('最近使用','<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',true),el('div','mac-file-side-title','个人收藏'),sideRow('我的文库','<path d="M4 5h4v14H4zM10 5h4v14h-4zM17 6l3 1-3 13-3-1z"/>'),el('div','mac-file-side-title','当前资料'),el('strong','mac-file-current',item.title||'未命名条目'),el('p','hint',(item.attachments||[]).length+' 个附件'));
 const table=el('table','mac-file-table'),thead=el('thead'),head=el('tr');for(const label of ['名称','种类','上次打开日期'])head.append(el('th','',label));thead.append(head);const tbody=el('tbody');table.append(thead,tbody);
 const empty=el('p','mac-file-empty','没有最近文件');
 append(main,table,empty);
 const footer=el('div','mac-file-footer'),nameField=el('label','mac-file-field','文件名'),name=el('input');name.readOnly=true;name.placeholder='未选择文件';nameField.append(name);
 const typeField=el('label','mac-file-field','文件类型'),type=el('span','mac-file-type','—');typeField.append(type);
 const actions=el('div','mac-file-actions'),cancel=btn('取消',closeMacFilePicker,'outline'),open=btn('打开',()=>void openMacSelection(),'primary');open.disabled=true;actions.append(cancel,open);append(footer,nameField,typeField,actions);
 append(window,titlebar,toolbar,body,footer,input);body.append(side,main);dialog.append(window);
 const recent=[];for(const owner of liveItems())for(const attachment of (owner.attachments||[]).filter(a=>a.kind!=='link'))recent.push({attachment,itemId:owner.id,itemTitle:owner.title});
 recent.sort((a,b)=>String(b.attachment.createdAt||'').localeCompare(String(a.attachment.createdAt||'')));
 const selectedRow=()=>recent.find(row=>row.attachment.id===macSelectedAttachment);
 const selectedSummary=()=>{
  for(const tr of tbody.querySelectorAll('[data-attachment-id]')){
   const current=tr.dataset.attachmentId===macSelectedAttachment;tr.classList.toggle('selected',current);tr.setAttribute('aria-selected',String(current));
  }
  const shown=macFileChosen||selectedRow()?.attachment;
  name.value=shown?.name||'';type.textContent=shown?fileTypeLabel(shown):'—';open.disabled=!shown;
 };
 const openAttachment=()=>{if(!active())return;const row=selectedRow();if(!row)return;closeMacFilePicker();void previewAttachment(row.attachment)};
 const openMacSelection=()=>{if(!active())return;if(macFileChosen)void submitMacFile();else openAttachment()};
 const paintPicker=()=>{
  if(!active())return;const query=search.value.trim().toLowerCase(),rows=recent.filter(row=>!query||String(row.attachment.name||'').toLowerCase().includes(query)||String(row.itemTitle||'').toLowerCase().includes(query));
  tbody.replaceChildren();
  if(macFileChosen){const row=el('tr','mac-file-row selected');row.tabIndex=0;const cell=el('td'),label=el('span','mac-file-name'),icon=el('span','mac-file-icon');icon.innerHTML=svg('<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>');append(label,icon,el('span','',macFileChosen.name));cell.append(label);row.append(cell,el('td','',fileTypeLabel(macFileChosen)),el('td','','待上传'));row.onclick=()=>{if(!active())return;macSelectedAttachment=null;paintPicker()};row.ondblclick=()=>{if(active())void submitMacFile()};tbody.append(row)}
  for(const row of rows){const tr=el('tr','mac-file-row'+(row.attachment.id===macSelectedAttachment?' selected':''));tr.tabIndex=0;tr.dataset.attachmentId=row.attachment.id;const cell=el('td'),label=el('span','mac-file-name'),icon=el('span','mac-file-icon');icon.innerHTML=svg('<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>');append(label,icon,hitEl('span','',row.attachment.name||'附件',oneSearchPhrase(query)));cell.append(label);const hit=searchHitSnippet(hiddenSearchTerms(oneSearchPhrase(query),row.attachment.name),row.itemTitle);if(hit)cell.append(hitEl('span','search-hit-context',hit,oneSearchPhrase(query)));tr.append(cell,el('td','',fileTypeLabel({name:row.attachment.name,mime:row.attachment.mime})),el('td','',fileDateLabel(row.attachment.createdAt)));tr.onclick=()=>{if(!active())return;const wasLocal=!!macFileChosen;macFileChosen=null;input.value='';macSelectedAttachment=row.attachment.id;if(wasLocal)paintPicker();else selectedSummary()};tr.ondblclick=()=>{if(!active())return;macSelectedAttachment=row.attachment.id;openAttachment()};tr.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();tr.ondblclick()}else if(e.key===' '){e.preventDefault();tr.click()}};tbody.append(tr)}
  selectedSummary();empty.hidden=Boolean(macFileChosen)||rows.length>0;
 };
 input.onchange=()=>{if(!active())return;macFileChosen=input.files&&input.files[0]||null;macSelectedAttachment=null;paintPicker()};
 search.oninput=paintPicker;
 main.ondragover=event=>{event.preventDefault();main.classList?.add?.('is-over')};main.ondragleave=()=>main.classList?.remove?.('is-over');
 main.ondrop=event=>{event.preventDefault();if(!active())return;main.classList?.remove?.('is-over');const file=event.dataTransfer?.files?.[0];if(file){macFileChosen=file;macSelectedAttachment=null;input.value='';paintPicker()}};
 dialog.onclose=()=>{if(macFileDialog===dialog)closeMacFilePicker()};
 document.body.append(dialog);document.body.classList?.add?.('mac-file-open');dialog.showModal();macFileDialog=dialog;paintPicker();search.focus?.();
}
async function uploadAttachment(id,file){if(!file||busy)return;let uploaded=null;lock(true);try{const d=await api('/api/attachments?itemId='+encodeURIComponent(id),{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}});if(!d.state||d.revision===undefined)throw Error('上传响应不完整，请刷新核实');state=d.state;revision=d.revision;uploaded=d.attachment;render();notify('附件已上传到云端')}catch(e){notify(e.message,true)}finally{lock(false)}if(uploaded&&/\.pdf$/i.test(uploaded.name||'')&&state&&!sessionExpired){const item=state.items.find(x=>x.id===id);if(item)await identifyAttachment(item,uploaded,{auto:true})}}
let editorReturn=null;
function openLibraryEditor(name,handler){openEditor(name,handler);$('#editor').dataset.surface='library'}
function openEditor(name,handler){canvasImportDismiss();editorReturn=null;$('#editor').dataset.surface='';const submit=$('#saveEditor');if(submit){submit.hidden=false;submit.textContent='保存'};$('#cancelEditor').textContent='取消';$('#editor').dataset.mode='edit';$('#editor').scrollTop=0;$('#modalTitle').textContent=name;$('#fields').replaceChildren();editing=handler;$('#editor').showModal()}
function field(name,label,value='',type='text',wide=false){const l=el('label',wide?'wide':'',label);const i=el(type==='textarea'?'textarea':'input');i.name=name;if(type!=='textarea')i.type=type;i.value=value??'';l.append(i);$('#fields').append(l);return i}
function itemEditor(x=null){if(!state||busy)return;let readLinks=()=>clone(x?.links||[]);openEditor(x?'编辑条目':'新建条目',async f=>{const next=clone(state),v={...(x||{}),id:x?.id||uid(),title:f.get('title').trim(),authors:f.get('authors').trim(),date:f.get('date'),type:f.get('type').trim()||'文献',doi:f.get('doi').trim(),url:f.get('url').trim(),abstract:f.get('abstract'),note:f.get('note'),tags:f.get('tags').split(/[,，]/).map(t=>t.trim()).filter(Boolean),collectionIds:f.getAll('collections'),links:readLinks(),version:f.get('version'),provenance:x?.provenance||{source:'manual',retrievedAt:new Date().toISOString()},versions:x?.versions||[],ai:x?.ai||{status:'not_connected'},attachments:x?.attachments||[]};if(!v.title)throw Error('请填写标题');if(v.url&&!safeURL(v.url))throw Error('链接只支持 http 或 https');if(x)next.items[next.items.findIndex(i=>i.id===x.id)]=v;else next.items.unshift(v);if(await mutate(next)){selected=v.id;$('#editor').close();render()}});field('title','标题',x?.title,'text',true).required=true;field('authors','作者',x?.authors);field('date','发表日期',x?.date);field('type','类型',x?.type||'文献');field('version','版本',x?.version);field('doi','DOI',x?.doi);field('url','原文链接',x?.url);field('tags','标签（逗号分隔）',(x?.tags||[]).join(', '),'text',true);field('abstract','摘要',x?.abstract,'textarea',true);field('note','笔记',x?.note,'textarea',true);$('#fields').append(el('div','wide hint','所属收藏集（可多选）'));const checks=el('div','checks');state.collections.forEach(c=>{const l=el('label','check');const i=el('input');i.type='checkbox';i.name='collections';i.value=c.id;i.checked=(x?.collectionIds||(filedIn())).includes(c.id);append(l,i,el('span','',c.name));checks.append(l)});$('#fields').append(checks);readLinks=itemLinkFields(x?.links||[])}

function normalizeItemLinks(links,topics){
 const ids=new Set(topics.map(t=>t.id)),result=[],seen=new Map();
 for(const raw of links){
  if(!ids.has(raw.topic))throw Error('关联的知识域已不存在，请移除该关联后保存');
  if(!['补充','挑战','迁移','前置'].includes(raw.relation))throw Error('请选择有效的关联类型');
  const note=String(raw.note||'').trim();if(note.length>1000)throw Error('关联依据最多 1000 字');
  const key=JSON.stringify([raw.topic,raw.relation]);
  if(seen.has(key)){const existing=seen.get(key);if(note&&!existing.note.split('\n').includes(note))existing.note=[existing.note,note].filter(Boolean).join('\n');if(existing.note.length>1000)throw Error('合并后的关联依据最多 1000 字');continue}
  const value={...raw,topic:raw.topic,relation:raw.relation,note};seen.set(key,value);result.push(value);
 }
 return result;
}
function itemLinkFields(links,target=null,onChange=null){
 const section=el('section','wide item-links');section.setAttribute('aria-label','知识域关联');section.append(el('h3','','知识域关联'));
 const list=el('div'),rows=[];section.append(list);
 function add(value={}){
  const row=el('div','item-link-row'),topic=el('select'),relation=el('select'),note=el('textarea');
  topic.setAttribute('aria-label','关联知识域');relation.setAttribute('aria-label','关联类型');note.setAttribute('aria-label','关联依据');note.placeholder='依据（选填）';note.maxLength=1000;note.rows=2;
  state.topics.forEach(t=>topic.add(new Option(t.title,t.id)));if(value.topic&&!state.topics.some(t=>t.id===value.topic))topic.add(new Option('已移除的知识域',value.topic));topic.value=value.topic||state.topics[0]?.id||'';
  ['补充','挑战','迁移','前置'].forEach(r=>relation.add(new Option(r,r)));relation.value=value.relation||'补充';note.value=value.note||'';
  const entry={row,topic,relation,note,value};rows.push(entry);
  append(row,topic,relation,note,btn('移除关联',()=>{rows.splice(rows.indexOf(entry),1);list.replaceChildren(...rows.map(r=>r.row));onChange?.()},'text-btn'));list.append(row);
 }
 links.forEach(add);const create=btn('＋ 添加关联',()=>{add();onChange?.()},'text-btn');create.disabled=!state.topics.length;create.dataset.uiDisabled=String(!state.topics.length);section.append(create);(target||$('#fields')).append(section);section.onchange=()=>onChange?.();
 return ()=>normalizeItemLinks(rows.map(r=>({...r.value,topic:r.topic.value,relation:r.relation.value,note:r.note.value})),state.topics);
}

function topicReader(t){
 if(!state||busy)return;openEditor(t.title,null);$('#editor').dataset.mode='read';const submit=$('#saveEditor');if(submit)submit.hidden=true;$('#cancelEditor').textContent='关闭';
 const body=el('div','wide topic-reading');body.append(btn('编辑知识域',()=>topicEditor(t,true),'text-btn'),btn('检索相关文献',()=>researchFromTopic(t),'text-btn'));if(t.field)body.append(el('p','hint',t.field));
 for(const [heading,text]of [['我的理解',t.note],['待探索的问题',t.question]])if(text){const section=block(body,heading);section.append(el('p','',text))}
 const edges=state.edges.filter(e=>e.from===t.id||e.to===t.id);if(edges.length){const section=block(body,'知识连接');edges.forEach(e=>{const other=state.topics.find(x=>x.id===(e.from===t.id?e.to:e.from));if(!other)return;section.append(btn((e.from===t.id?'→ ':'← ')+(canvasEdgeLabel(e))+' · '+other.title,()=>topicReader(other),'topic-connection text-btn'));if(e.note)section.append(el('p','hint',e.note))})}
 const linked=liveItems().filter(x=>(x.links||[]).some(l=>l.topic===t.id));for(const [heading,records]of [['研究问题',linked.filter(x=>x.type==='研究问题')],['文献与资料',linked.filter(x=>x.type!=='研究问题')]]){if(!records.length)continue;const section=block(body,heading);records.forEach(x=>{section.append(btn(x.title,()=>{$('#editor').close();view='library';collection='all';query='';tag='';selected=x.id;detailTab='reading';render()},'topic-connection text-btn'));(x.links||[]).filter(l=>l.topic===t.id).forEach(l=>section.append(el('p','hint',l.relation+(l.note?' · '+l.note:''))))})}
 $('#fields').append(body);
}
let topicQuery='';
function topicMatches(t,search){const needle=String(search||'').trim().toLocaleLowerCase();return !needle||[t.title,t.field,t.note,t.question].join(' ').toLocaleLowerCase().includes(needle)}
/* Research projects reference library objects by ID. Answers retain a source snapshot. */
// Project UI is bundled by sync-ui.mjs; shared contracts are loaded before init.
let projectPage='',draftProjectChat=null,projectTab='overview',projectModel=null;
const projectStatuses=['未开始','研究中','已有结论','仍有争议'];
const projectKinds={claim:'结论',evidence:'证据',task:'下一步任务',item:'文献',note:'笔记'};
const projectLevelLabels={metadata:'仅元数据',abstract:'摘要',fulltext_passages:'全文摘录',webpage:'网页摘录',user_note:'用户笔记',legacy:'历史来源（范围未记录）'};
function projectSelectField(name,label,options,value){const input=selectField(name,label,options,value);input.setAttribute('aria-label',label);return input}
function projectDraftId(key){const k='knowhow-project-id:'+sessionUser.id+':'+key;try{const old=sessionStorage.getItem(k);if(old)return old;const id=uid();sessionStorage.setItem(k,id);return id}catch{return uid()}}
function projectData(t){return projectModel.projectData(t)}
function projectTopics(){return state.topics.filter(t=>t.project||(!t.parentId&&(!t.canvasKind||t.canvasKind==='topic')&&!t.projectRef&&!t.canvasSourceKind&&!t.canvasNoteId&&!t.canvasText&&!isCanvasShape(t)))}
function currentProject(id){const t=projectTopics().find(t=>t.id===id);if(!t)throw Error('项目已移除');return t}
function openProject(id){if(projectPage!==id)projectTab='overview';projectPage=id;view='topics';render()}
function localProjectDay(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function recordTitle(r){if(r.kind==='item')return liveItems().find(i=>i.id===r.sourceId)?.title||r.text;if(r.kind==='note')return state.notes?.find(n=>n.id===r.sourceId)?.body?.split('\n').find(l=>l.trim())||r.text;return r.text}
function openProjectSource(r){if(r.kind==='note'){if(!state.notes?.some(n=>n.id===r.sourceId)){notify('原笔记已移除');return}view='notes';void switchNote(r.sourceId).then(()=>render());return}if(!liveItems().some(i=>i.id===r.sourceId)){notify('原资料已移除');return}view='library';collection='all';query='';tag='';selected=r.sourceId;detailTab='reading';render()}
function projectSourceView(parent,source){
 const box=el('div','project-source');box.append(el('span','pill',projectLevelLabels[source.level]||projectLevelLabels.legacy),el('span','hint',projectModel.sourceStatus(state,source)));
 if(source.quote)box.append(el('blockquote','',source.quote));if(source.locator)box.append(el('p','hint',source.locator));
 const url=safeURL(source.url);if(url){const a=el('a','text-btn',source.title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';box.append(a)}else box.append(el('span','',source.title));
 if(['item','note'].includes(source.kind)&&source.sourceId)box.append(btn('查看原资料',()=>openProjectSource({kind:source.kind,sourceId:source.sourceId}),'text-btn'));parent.append(box);
}
// A form keeps its original revision and stable request ID until success or explicit refresh.
function projectEditor(titleText,projectId,key,makeOperation,fill){
 const owner=sessionUser.id,epoch=sessionEpoch,storageKey='knowhow-project-draft:'+owner+':'+key;let expectedRevision=revision,receipt=null,saving=false,errorBox,reloadButton,retryButton;
 const current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired&&editing===submit&&$('#editor').open;
 const stash=()=>{if(!current()||saving)return;try{sessionStorage.setItem(storageKey,JSON.stringify({revision:expectedRevision,receipt,values:[...$('#fields').querySelectorAll('[name]')].map(i=>[i.name,i.value])}))}catch{}};
 const adopt=d=>{if(!d?.state||!Number.isSafeInteger(d.revision)||!workspaceResponseCanAdvance(d))throw Error('保存结果未确认');state=d.state;revision=d.revision;libraryUndoStack=[];libraryRedoStack=[]};
 const freeze=value=>{for(const i of $('#fields').querySelectorAll('input,textarea,select,button'))i.disabled=value;$('#saveEditor').disabled=value;$('#cancelEditor').disabled=value};
 const finish=()=>{try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}$('#editor').close();if(projectId)projectPage=projectId;render();notify('项目已保存')};
 async function send(payload){
  if(!current()||saving||busy)return; if(canvasGeometryStatus().pending){throw Error('请先完成画布位置保存，再保存项目')}
  saving=true;freeze(true);lock(true);errorBox.textContent='';
  try{const d=await api('/api/projects/'+encodeURIComponent(projectId),{method:'PATCH',body:JSON.stringify(payload)});if(!current())return;adopt(d);finish()}
  catch(error){if(current()){if([400,404,410,413].includes(error.status))receipt=null;errorBox.textContent=error.message;reloadButton.hidden=false;retryButton.hidden=!receipt;}}
  finally{lock(false);saving=false;if(current()){freeze(false);if(receipt)for(const i of $('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;stash()}}
 }
 async function submit(form){
  if(!current()||saving)return;if(receipt){await send(receipt);return}const operation=makeOperation(form),fingerprint=JSON.stringify(operation);
  if(receipt&&receipt.fingerprint!==fingerprint)throw Error('上次保存尚未核实，请先载入最新项目或重试原操作。草稿已保留。');
  if(!receipt)receipt={fingerprint,requestId:crypto.randomUUID(),revision:expectedRevision,operation};stash();await send(receipt);
 }
 openEditor(titleText,submit);fill();
 errorBox=el('p','wide project-form-error');errorBox.setAttribute('role','status');
 reloadButton=btn('载入最新项目，保留草稿',async()=>{
  if(!current()||saving||busy)return;saving=true;freeze(true);lock(true);
  try{const d=await api('/api/state',{cache:'no-store'});if(!current())return;adopt(d);const p=state.topics.find(t=>t.id===projectId)?.project;
   if(receipt&&p?.receipts?.some(r=>r.id===receipt.requestId)){finish();return}
   expectedRevision=revision;receipt=null;
   const live=p?{questions:p.questions,records:p.records}:null;
   errorBox.textContent='已载入最新项目。请对照下方云端内容核对草稿，再明确保存。';
   let comparison=$('#projectConflictComparison');if(!comparison){comparison=el('details','wide');comparison.id='projectConflictComparison';comparison.append(el('summary','','查看最新云端问题与记录'),el('pre'));$('#fields').append(comparison)}comparison.lastChild.textContent=JSON.stringify(live,null,2);
   retryButton.hidden=true;
  }catch(e){if(current())errorBox.textContent=e.message}finally{lock(false);saving=false;if(current()){freeze(false);if(receipt)for(const i of $('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;stash()}}
 },'outline');reloadButton.hidden=true;
 retryButton=btn('重试原操作',()=>{if(receipt)void send(receipt)},'outline');retryButton.hidden=true;
 const discard=btn('放弃此草稿',()=>{if(saving)return;if(confirm('放弃此表单的未保存内容？')){try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}$('#editor').close()}},'text-btn');
 $('#fields').append(errorBox,reloadButton,retryButton,discard);
 try{const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(saved&&Array.isArray(saved.values)){expectedRevision=saved.revision;receipt=saved.receipt;for(const [name,value]of saved.values){const i=[...$('#fields').querySelectorAll('[name]')].find(i=>i.name===name);if(i){i.value=value;i.dispatchEvent(new Event('change'))}}errorBox.textContent='已恢复本页草稿；保存时将核对云端版本。';reloadButton.hidden=false;retryButton.hidden=!receipt}}catch{}
 if(receipt)for(const i of $('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;
 $('#fields').oninput=$('#fields').onchange=stash;
}
function createProject(){const id=projectDraftId('create'),qid=id+'-core';projectEditor('新建研究项目',id,'create',f=>({type:'create',title:f.get('name').trim()||f.get('core').trim().slice(0,80),question:f.get('core').trim(),questionId:qid}),()=>{const core=field('core','核心研究问题','','textarea',true);core.required=true;core.maxLength=2000;field('name','项目简称（选填）').maxLength=300})}
function projectQuestionEditor(t,kind,existing){const id=existing?.id||projectDraftId(t.id+':question:'+kind);projectEditor(existing?'编辑问题':'新增'+(kind==='gap'?'未解决问题':'研究问题'),t.id,t.id+':question:'+(existing?.id||kind),f=>({type:'question.save',question:{id,kind,text:f.get('text').trim(),status:f.get('status')}}),()=>{const input=field('text','问题',existing?.text,'textarea',true);input.required=true;input.maxLength=2000;projectSelectField('status','状态',projectStatuses.map(s=>[s,s]),existing?.status||'未开始')})}
function projectDelete(t,operation,message,key){projectEditor('确认删除',t.id,t.id+':delete:'+key,()=>operation,()=>{$('#fields').append(el('p','wide',message))})}
function linkProjectSource(t,q){const sources=[...liveItems().map(i=>({kind:'item',id:i.id,label:i.title})),...(state.notes||[]).map(n=>({kind:'note',id:n.id,label:noteTitle(n.body)}))];if(!sources.length){notify('请先添加文献或笔记');return}const id=projectDraftId(t.id+':link:'+q.id);projectEditor('关联已有资料',t.id,t.id+':link:'+q.id,f=>{const s=sources[Number(f.get('source'))];if(!s)throw Error('请选择资料');return {type:'record.save',record:{id,questionId:q.id,kind:s.kind,sourceId:s.id,text:s.label}}},()=>projectSelectField('source','资料',sources.map((s,i)=>[String(i),projectKinds[s.kind]+' · '+s.label]),'0'))}
function projectRecordEditor(t,q,kind,existing=null,ai=null){
 const data=projectData(t),id=existing?.id||projectDraftId(t.id+':record:'+(ai?.turn.id||q.id+':'+kind)),claims=data.records.filter(r=>r.kind==='claim'&&r.questionId===q.id);
 const sources=ai?(ai.citations||[]).map(c=>({key:'citation:'+c.number,label:c.title,selection:{kind:'citation',conversationId:ai.conversationId,turnId:ai.turn.id,number:c.number},text:[c.abstract,c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].filter(Boolean).join('\n\n')})):[...liveItems().map(i=>({key:'item:'+i.id,label:i.title,selection:{kind:'item',sourceId:i.id},text:i.abstract||''})),...(state.notes||[]).map(n=>({key:'note:'+n.id,label:noteTitle(n.body),selection:{kind:'note',sourceId:n.id},text:n.body}))];
 let readLinks=()=>[],sourceSelect,quoteInput,preview;
 projectEditor(existing?'编辑'+projectKinds[kind]:'保存'+projectKinds[kind],t.id,t.id+':record:'+(existing?.id||ai?.turn.id||q.id+':'+kind),f=>{
  const record={id,questionId:q.id,kind,text:f.get('text').trim()};
  if(kind==='task'){record.status=f.get('status');record.dueDate=f.get('dueDate')}
  if(kind==='evidence')record.links=readLinks();
  const selected=sources.find(s=>s.key===f.get('source'));
  if(kind==='evidence'&&!selected&&!existing?.sources?.length)throw Error('证据必须选择来源');
  return {type:'record.save',record,...(selected?{source:{...selected.selection,quote:f.get('quote')||''}}:{})};
 },()=>{
  const input=field('text',kind==='evidence'?'这条证据支持什么具体论述？':'内容',existing?.text||ai?.turn.answer.text||'','textarea',true);input.required=true;input.maxLength=30000;
  if(kind==='task'){projectSelectField('status','任务状态',projectModel.TASK_STATUSES.map(s=>[s,s]),existing?.status||'待办');field('dueDate','截止日期（选填）',existing?.dueDate||'','date')}
  if(kind==='evidence'||ai?.citations.length){
   sourceSelect=projectSelectField('source',existing?.sources?.length?'来源（不替换则保留原快照）':'选择来源',[['',existing?.sources?.length?'保留原来源快照':'请选择来源'],...sources.map(s=>[s.key,s.label])],'');
   preview=el('pre','wide project-source-preview');preview.setAttribute('aria-label','可核对的来源文字');$('#fields').append(preview);
   quoteInput=field('quote','选择后粘贴准确摘录（最多 2000 字，可留空保存元数据）','','textarea',true);quoteInput.maxLength=2000;
   sourceSelect.onchange=()=>{const selected=sources.find(s=>s.key===sourceSelect.value);preview.textContent=selected?.text||'没有可用摘录；仅能记录元数据。';quoteInput.value='';quoteInput.disabled=!selected};sourceSelect.onchange();
   if(existing)for(const s of existing.sources||[])projectSourceView($('#fields'),s);
  }
  if(kind==='evidence'){
   const area=el('fieldset','wide project-stance-fields');area.append(el('legend','','针对结论的立场'));const selects=[];
   for(const claim of claims){const label=el('label','',claim.text),select=el('select');select.name='stance:'+claim.id;for(const value of ['不关联',...projectModel.STANCES])select.add(new Option(value,value));select.value=existing?.links?.find(l=>l.claimId===claim.id)?.stance||'不关联';label.append(select);area.append(label);selects.push([claim.id,select])}
   if(!claims.length)area.append(el('p','hint','尚无结论，证据将保留在“待分类”。建立结论后可编辑关联。'));$('#fields').append(area);readLinks=()=>selects.filter(([,s])=>s.value!=='不关联').map(([claimId,s])=>({claimId,stance:s.value}));
  }
 });
}
function projectReadingEditor(t,item){const old=projectData(t).reading.find(r=>r.itemId===item.id)?.status||'未读';projectEditor('阅读状态 · '+item.title,t.id,t.id+':read:'+item.id,f=>({type:'reading.set',itemId:item.id,status:f.get('status')}),()=>projectSelectField('status','阅读状态',projectModel.READING_STATUSES.map(s=>[s,s]),old))}
function renderProjectRecord(parent,t,q,r,{compact=false}={}){
 const row=el('article','project-record');row.dataset.recordId=r.id;row.append(el('strong','',projectKinds[r.kind]));
 if(['item','note'].includes(r.kind)){row.append(btn(recordTitle(r),()=>openProjectSource(r),'text-btn'));if(r.kind==='item'){const item=liveItems().find(i=>i.id===r.sourceId);if(item)row.append(oaControl(item),btn(projectData(t).reading.find(s=>s.itemId===item.id)?.status||'未读',()=>projectReadingEditor(t,item),'outline'));else row.append(el('span','hint','原资料不可用'))}}else row.append(el('p','project-record-text',r.text));
 if(r.kind==='task'){row.append(el('span','pill',r.status));if(r.dueDate)row.append(el('span',!['已完成','已取消'].includes(r.status)&&r.dueDate<localProjectDay()?'project-overdue':'hint','截止 '+r.dueDate))}
 if(!compact)for(const s of r.sources||[])projectSourceView(row,s);
 if(['claim','evidence'].includes(r.kind)&&r.assessment){row.append(el('p','hint',(r.kind==='claim'?'人工置信度：':'人工证据评级：')+r.assessment.rating+(r.assessment.basis!==projectModel.assessmentBasis(state,t,r)?' · 材料已变化，待复核':'')))}
 const actions=el('div','project-actions');if(['claim','evidence'].includes(r.kind))actions.append(btn('评估',()=>projectAssessmentEditor(t,r),'text-btn'));actions.append(btn('添加到画布',()=>projectPinEditor(t,q,r),'text-btn'));if(!['item','note'].includes(r.kind))actions.append(btn('编辑',()=>projectRecordEditor(t,q,r.kind,r),'text-btn'));
 actions.append(btn(['item','note'].includes(r.kind)?'解除关联':'删除',()=>projectDelete(t,{type:'record.delete',id:r.id},r.kind==='claim'?'删除此结论会解除它与证据的关联，证据和原资料仍保留。':'删除此项目记录，原始资料和其他问题的记录不受影响。',r.id),'text-btn'));row.append(actions);parent.append(row);
}
function showProjects(p){
 if(!projectModel){p.append(empty('项目组件未加载','请刷新页面后重试'));return}
 p.classList.add('project-page');const t=projectTopics().find(t=>t.id===projectPage),today=localProjectDay();
 if(!t){p.append(title('研究项目','围绕问题组织证据与行动',btn('新建研究项目',createProject,'primary')));const cards=el('div','cards');p.append(cards);for(const topic of projectTopics()){const d=projectData(topic),stats=projectModel.projectStats(state,topic,today),card=el('article','panel');card.append(btn(topic.title,()=>openProject(topic.id),'topic-title text-btn'),el('p','',d.questions.find(q=>q.kind==='question')?.text||'尚无研究问题'),el('p','hint',`${d.questions.length} 个问题 · ${stats.tasks} 项待办 · 已读 ${stats.read}/${stats.total}`));cards.append(card)}if(!cards.childNodes.length)cards.append(empty('还没有研究项目','从一个想解决的问题开始。'));return}
 p.append(btn('‹ 全部项目',()=>openProject(''),'text-btn'),title(t.title,'',btn('项目提问',()=>askProject(t),'primary')));
 const nav=el('nav','project-tabs');nav.setAttribute('aria-label','项目页面');for(const [key,label]of [['overview','总览'],['questions','研究问题'],['sources','资料'],['tasks','任务'],['analysis','证据分析'],['canvas','画布联动'],['outputs','研究成果']]){const b=btn(label,()=>{projectTab=key;render()},projectTab===key?'primary':'outline');b.setAttribute('aria-current',projectTab===key?'page':'false');nav.append(b)}p.append(nav);
 const data=projectData(t),stats=projectModel.projectStats(state,t,today);
 if(projectTab==='overview'){
  const summary=el('section','panel');summary.append(el('h2','','核心研究问题'),el('p','',data.questions.find(q=>q.kind==='question')?.text||'请添加研究问题'));p.append(summary);
  const grid=el('div','project-metrics');for(const [label,value]of [...Object.entries(stats.questions),['未解决问题',stats.gaps],['待办任务',stats.tasks],['逾期任务',stats.overdue],['已读文献',stats.read+'/'+stats.total]]){const card=el('div','panel');card.append(el('strong','',String(value)),el('span','',label));grid.append(card)}p.append(grid);
  const gaps=block(p,'待推进的问题');for(const q of data.questions.filter(q=>q.status!=='已有结论').slice(0,8))gaps.append(btn(q.text,()=>{projectTab='questions';render();document.getElementById('project-question-'+q.id)?.scrollIntoView()},'text-btn'));
  const tasks=block(p,'下一步任务');for(const r of data.records.filter(r=>r.kind==='task'&&!['已完成','已取消'].includes(r.status)).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')).slice(0,5))renderProjectRecord(tasks,t,data.questions.find(q=>q.id===r.questionId),r,{compact:true});if(!stats.tasks)tasks.append(el('p','hint','暂无待办任务。可在研究问题下添加。'));
 }else if(projectTab==='questions'){
  for(const [kind,heading]of [['question','研究问题'],['gap','未解决问题']]){
   const section=el('section','panel'),head=el('div','detailhead');head.append(el('h2','',heading),btn('添加',()=>projectQuestionEditor(t,kind),'outline'));section.append(head);p.append(section);
   for(const q of data.questions.filter(q=>q.kind===kind)){
    const card=el('section','project-question');card.id='project-question-'+q.id;section.append(card);card.append(el('h3','',q.text),el('span','pill',q.status));
    const records=data.records.filter(r=>r.questionId===q.id),actions=el('div','project-actions');actions.append(btn('编辑问题',()=>projectQuestionEditor(t,q.kind,q),'text-btn'),btn('关联资料',()=>linkProjectSource(t,q),'text-btn'),btn('围绕此问题提问',()=>askProject(t,q),'text-btn'),btn('同步问题到画布',()=>projectPinEditor(t,q),'text-btn'));
    for(const kind of ['claim','evidence','task'])actions.append(btn('添加'+projectKinds[kind],()=>projectRecordEditor(t,q,kind),'outline'));
    actions.append(btn('删除问题',()=>projectDelete(t,{type:'question.delete',id:q.id,confirmed:true},`将删除此问题及其 ${records.length} 条项目记录。原文献、笔记和其他问题不受影响。`,q.id),'text-btn'));card.append(actions);
    for(const claim of records.filter(r=>r.kind==='claim')){const area=el('section','project-claim');renderProjectRecord(area,t,q,claim);const columns=el('div','project-evidence-columns');for(const stance of projectModel.STANCES){const col=el('section','project-evidence-column');col.append(el('h4','',stance));const matches=records.filter(r=>r.kind==='evidence'&&r.links.some(l=>l.claimId===claim.id&&l.stance===stance));for(const r of matches)renderProjectRecord(col,t,q,r);if(!matches.length)col.append(el('p','hint','暂无证据'));columns.append(col)}area.append(columns);card.append(area)}
    const pending=records.filter(r=>r.kind==='evidence'&&!r.links.length);if(pending.length){const group=block(card,'待分类证据');pending.forEach(r=>renderProjectRecord(group,t,q,r))}
    const others=records.filter(r=>['task','item','note'].includes(r.kind));if(others.length){const group=block(card,'资料与行动');others.forEach(r=>renderProjectRecord(group,t,q,r))}
   }
  }
 }else if(projectTab==='sources'){
  const ids=projectModel.projectItemIds(state,t);p.append(el('p','hint',`已读 ${stats.read}/${stats.total} 篇；同一文献跨问题只统计一次。`));for(const id of ids){const item=liveItems().find(i=>i.id===id),row=el('article','panel');row.append(btn(item.title,()=>openProjectSource({kind:'item',sourceId:id}),'text-btn'),btn(data.reading.find(r=>r.itemId===id)?.status||'未读',()=>projectReadingEditor(t,item),'outline'),oaControl(item));p.append(row)}
  const notes=new Map(data.records.filter(r=>r.kind==='note').map(r=>[r.sourceId,r]));for(const r of notes.values()){const row=el('article','panel');row.append(el('strong','','笔记'),btn(recordTitle(r),()=>openProjectSource(r),'text-btn'));p.append(row)}if(!ids.length&&!notes.size)p.append(empty('暂无关联资料','在研究问题下关联文献或笔记。'));
 }else if(projectTab==='analysis'){renderProjectAnalysis(p,t)}else if(projectTab==='canvas'){renderProjectCanvas(p,t)}else if(projectTab==='outputs'){renderProjectOutputs(p,t)}else{
  for(const status of projectModel.TASK_STATUSES){const section=block(p,status),records=data.records.filter(r=>r.kind==='task'&&r.status===status).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));for(const r of records){section.append(el('p','hint',data.questions.find(q=>q.id===r.questionId)?.text||''));renderProjectRecord(section,t,data.questions.find(q=>q.id===r.questionId),r)}if(!records.length)section.append(el('p','hint','暂无任务'))}
 }
}
function askProject(t,q){if(researchNavigationBlocked())return;researchFromTopic(t);draftProjectChat={id:t.id,questionId:q?.id||''};researchQuestion=q?.text||'';researchRefresh()}
function projectRequest(){const binding=researchConversation?researchConversation.projectBinding:draftProjectChat;return binding?{projectBinding:binding}:{}}
function saveProjectAnswer(turn,citations){
 const binding=researchConversation?.projectBinding,conversationId=researchConversation?.id,projects=projectTopics(),owner=sessionUser.id;
 if(!projects.length){notify('请先创建研究项目');return}
 let projectSelect,questionSelect;
 openEditor('选择保存位置与类型',f=>{
  if(owner!==sessionUser?.id)throw Error('账号已变化');const t=currentProject(f.get('project')),q=projectData(t).questions.find(q=>q.id===f.get('question'));if(!q)throw Error('请先添加研究问题');
  const kind=f.get('kind');if(['report','outline'].includes(kind)){const references=citations.map(c=>'来源：'+c.title+' · '+(safeURL(c.url||c.landingUrl)||'')+'（以对话中实际可用的来源范围为准）').join('\n\n');projectOutputEditor(t,kind,{title:t.title+(kind==='outline'?' · AI 综述提纲':' · AI 研究成果'),content:turn.answer.text+(references?'\n\n## 对话引用来源\n\n'+references:'')});return}
  projectRecordEditor(t,q,kind,null,{turn,citations,conversationId});
 });
 projectSelect=projectSelectField('project','研究项目',projects.map(t=>[t.id,t.title]),binding?.id||projects[0].id);questionSelect=projectSelectField('question','研究问题',[],'');
 const refresh=()=>{questionSelect.replaceChildren();for(const q of projectData(currentProject(projectSelect.value)).questions)questionSelect.add(new Option(q.text,q.id));if(projectSelect.value===binding?.id&&binding.questionId)questionSelect.value=binding.questionId};projectSelect.onchange=refresh;refresh();
 const kind=projectSelectField('kind','保存为',[...Object.entries(projectKinds).slice(0,3),['report','研究成果'],['outline','综述提纲']],'claim');if(!citations.length)kind.querySelector('option[value=evidence]').disabled=true;$('#saveEditor').textContent='继续核对内容与来源';
}

function projectAssessmentEditor(t,r){
 const claim=r.kind==='claim',a=r.assessment||{};
 projectEditor(claim?'评估结论置信度':'评估证据质量',t.id,t.id+':assessment:'+r.id,f=>({type:'assessment.save',id:r.id,rating:f.get('rating'),rationale:f.get('rationale').trim(),limitations:f.get('limitations').trim(),resolution:f.get('resolution').trim()}),()=>{
  $('#fields').append(el('p','wide hint','人工评估需说明研究设计、样本、偏倚、适用范围及来源独立性。等级不是统计概率，证据数量不会自动提高等级。'));
  projectSelectField('rating',claim?'置信度':'证据质量',(claim?projectModel.CONFIDENCE:projectModel.EVIDENCE_QUALITY).map(v=>[v,v]),a.rating||'未评估');
  const rationale=field('rationale','判断依据',a.rationale||'','textarea',true);rationale.required=true;rationale.maxLength=4000;
  field('limitations','局限与适用条件',a.limitations||'','textarea',true).maxLength=4000;
  field('resolution','分歧解释与待验证事项',a.resolution||'','textarea',true).maxLength=4000;
 });
}
function projectAnalysisPrompt(t,q){
 if(researchNavigationBlocked())return;askProject(t,q);
 researchQuestion='请分析当前研究'+(q?'问题':'项目')+'的证据。逐项列出结论及记录 ID、支持与反对证据、实际来源摘录与范围；比较研究对象、方法、样本、偏倚及适用条件，区分真正结果冲突与研究条件差异。识别重复来源及缺失证据。给出证据立场、质量和结论置信度的建议及理由，但不要把数量当作可靠性或概率。没有材料就明确无法判断。最后给出需人工确认的修改建议和下一步任务，不把建议描述成已保存的结果。';researchRefresh();
}
function renderProjectAnalysis(parent,t){
 const data=projectData(t);parent.append(el('p','hint','冲突提示依据已有立场关系；它表示需要复核，不代表已经证明结论矛盾。AI 建议经核对后可保存为结论或任务，评级与立场由你确认。'),btn('AI 分析项目证据',()=>projectAnalysisPrompt(t),'primary'));
 for(const q of data.questions){const section=block(parent,q.text);section.append(btn('AI 分析此问题',()=>projectAnalysisPrompt(t,q),'outline'));const claims=data.records.filter(r=>r.questionId===q.id&&r.kind==='claim');if(!claims.length)section.append(el('p','hint','暂无结论，可先在研究问题下记录结论与证据。'));
  for(const c of claims){const a=projectModel.evidenceAnalysis(state,t,c),card=el('article','project-record');card.append(el('h3','',c.text),el('p','',`人工置信度：${c.assessment?.rating||'未评估'}${a.assessmentStale?' · 材料已变化，待复核':''}`));for(const w of a.warnings)card.append(el('p','project-warning',w));if(!a.warnings.length)card.append(el('p','hint','未发现规则可识别的缺口；仍需人工核对研究质量。'));
   if(c.assessment){for(const [label,key]of [['判断依据','rationale'],['局限','limitations'],['分歧解释','resolution']])if(c.assessment[key])card.append(el('p','',label+'：'+c.assessment[key]))}
   card.append(btn('评估结论',()=>projectAssessmentEditor(t,c),'outline'));for(const stance of projectModel.STANCES){if(!a.groups[stance].length)continue;const group=block(card,stance);for(const e of a.groups[stance])renderProjectRecord(group,t,q,e)}section.append(card);
  }
 }
}
function projectPinEditor(t,q,r){
 whiteboardPendingSource={kind:'project',projectId:t.id,...(r?{recordId:r.id}:{questionId:q.id})};view='map';canvasOpen('');
}

function openProjectReference(node){const r=projectModel.resolveProjectReference(state,node);if(!r||r.missing){notify(r?.label||'引用不可用');return}openProject(r.topic.id);projectTab='questions';render();setTimeout(()=>document.getElementById('project-question-'+r.questionId)?.scrollIntoView({block:'start'}),80)}
function projectCanvasPreview(node){const r=projectModel.resolveProjectReference(state,node),box=el('div','project-canvas-reference');box.append(el('span','pill','研究项目引用'),el('p','',r?.label||'引用不可用'));if(r&&!r.missing){box.append(el('small','hint',r.topic.title),btn('打开原研究记录',event=>{event.stopPropagation();openProjectReference(node)},'text-btn'));if(r.target.status)box.append(el('span','pill',r.target.status))}else box.append(el('small','hint','保留位置与连接，可删除此引用。'));return box}
function renderProjectCanvas(parent,t){
 const nodes=state.topics.filter(n=>n.projectRef?.projectId===t.id);parent.append(el('p','hint','在白板选择“关联研究记录”，核对摘要后加入卡片。完整内容在原记录编辑；支持／反对关系需明确确认。'));
 for(const q of projectData(t).questions){const row=el('article','panel');row.append(el('h3','',q.text),btn('同步到画布',()=>projectPinEditor(t,q),'outline'));parent.append(row)}
 const section=block(parent,'已关联节点');for(const n of nodes){const row=el('article','project-record'),ref=projectModel.resolveProjectReference(state,n);row.append(el('p','',ref.label),btn('在画布查看',()=>{view='map';canvasOpen(n.parentId||'')},'outline'));section.append(row)}if(!nodes.length)section.append(el('p','hint','暂无引用节点。'));
}
function projectOutputEditor(t,kind,existing=null){
 const key=t.id+':output:'+kind,id=projectDraftId(key),generated=existing?.content||projectModel.projectDocument(state,t,kind);
 if(generated.length>100000){notify('成果超过单版本 10 万字上限，请精简项目记录后重试',true);return}
 projectEditor('核对并保存'+(kind==='outline'?'综述提纲':'研究成果')+'新版本',t.id,key,f=>({type:'output.save',id,kind,title:f.get('title').trim(),content:f.get('content').trim(),sourceOutputId:existing?.id||''}),()=>{
  $('#fields').append(el('p','wide hint','文稿已按当前记录生成，可修改后保存。保存为独立版本；项目后续变化会提示重新核对，不会改写历史版本。'));
  const title=field('title','成果标题',existing?.title||t.title+(kind==='outline'?' · 综述提纲':' · 研究成果'));title.required=true;title.maxLength=300;
  const content=field('content','成果正文（Markdown）',generated,'textarea',true);content.required=true;content.maxLength=100000;content.rows=18;
 });
}
function renderProjectOutputs(parent,t){
 const data=projectData(t),actions=el('div','project-actions');actions.append(btn('生成研究成果',()=>projectOutputEditor(t,'report'),'primary'),btn('生成综述提纲',()=>projectOutputEditor(t,'outline'),'outline'),btn('AI 协助综述',()=>{if(researchNavigationBlocked())return;askProject(t);researchQuestion='基于当前项目的研究问题、结论和可核对来源，拟定综述提纲与论证顺序。分开呈现支持与反对证据，保留来源标题和链接，标明摘要、全文摘录与用户判断的区别。明确研究空白和待补充章节。不要编造文献、方法细节或将提纲当成已完成综述。';researchRefresh()},'outline'));parent.append(actions,el('p','hint','自动生成的初稿依据项目记录组织；AI 可进一步辅助论证。保存版本后可导出 Markdown 或含来源的 JSON。'));
 const basis=projectModel.projectBasis(state,t);for(const output of [...data.outputs].reverse()){const box=el('article','panel');box.append(el('h3','',output.title),el('p','hint',new Date(output.createdAt).toLocaleString()+' · '+(output.basis===basis?'基于当前项目记录':'项目材料已变化，旧版本供追溯')));const details=el('details');details.append(el('summary','','查看全文'),el('pre','project-output-preview',output.content));box.append(details);const actions=el('div','project-actions'),name=output.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,120)||'研究成果';actions.append(btn('导出 Markdown',()=>canvasDownload(name+'.md',output.content,'text/markdown'),'outline'),btn('导出 JSON',()=>canvasDownload(name+'.json',JSON.stringify({projectId:t.id,...output},null,2),'application/json'),'outline'),btn('复制为新版本',()=>projectOutputEditor(t,output.kind,output),'text-btn'),btn('删除版本',()=>projectDelete(t,{type:'output.delete',id:output.id,confirmed:true},'仅删除此成果版本，不影响项目记录。',output.id),'text-btn'));box.append(actions);parent.append(box)}if(!data.outputs.length)parent.append(empty('尚无成果版本','生成初稿，核对引用与结论后保存。'));
}

function projectCanvasSignature(node){const r=projectModel?.resolveProjectReference(state,node);return r?[r.label,r.topic?.title,r.target?.status,r.missing]:null}

// Browser-only React island. The host retains authentication and private originals.
let whiteboardPendingSource=null,whiteboardForceHome=false;
function whiteboardSources(){
 const result=[],add=(source,label)=>result.push({source,key:JSON.stringify(source),label});
 for(const i of liveItems())add({kind:'item',id:i.id},'文献 · '+i.title);
 for(const n of state.notes||[])add({kind:'note',id:n.id},'笔记 · '+noteTitle(n.body));
 for(const t of state.topics){if(t.project){for(const q of projectData(t).questions)add({kind:'project',projectId:t.id,questionId:q.id},t.title+' · '+q.text);for(const r of projectData(t).records)add({kind:'project',projectId:t.id,recordId:r.id},projectKinds[r.kind]+' · '+r.text)}else if(!t.projectRef)add({kind:'topic',id:t.id},'原节点 · '+t.title)}
 return result;
}
function whiteboardSourceValue(s){if(s.kind==='project'){const t=state.topics.find(t=>t.id===s.projectId);return s.recordId?t?.project?.records.find(r=>r.id===s.recordId):t?.project?.questions.find(q=>q.id===s.questionId)}return (s.kind==='note'?state.notes:s.kind==='item'?state.items:state.topics)?.find(r=>r.id===s.id)}
function whiteboardOpenSource(s){if(s.kind==='project'){openProject(s.projectId);return}if(s.kind==='note'||s.kind==='item'){openProjectSource({kind:s.kind,sourceId:s.id});return}const t=whiteboardSourceValue(s);if(!t)return notify('原记录已移除',true);openEditor('原节点内容',async f=>{const next=clone(state),n=next.topics.find(n=>n.id===s.id);if(!n)return;n.title=f.get('title');n.note=f.get('note');if(await mutate(next,'原记录已保存'))$('#editor').close()});field('title','标题',t.title);field('note','内容',t.note||t.question||'','textarea',true)}
async function whiteboardReviewRelation(elements,selected,board){
 try{const chosen=elements.filter(e=>selected[e.id]&&e.customData?.bindingId);if(chosen.length!==2)throw Error('请框选一条证据卡片和一条结论卡片，再确认关系');const bindings=await Promise.all(chosen.map(e=>api('/api/canvases/'+board+'/bindings/'+e.customData.bindingId)));const sources=bindings.map(b=>b.source);if(sources.some(s=>s?.kind!=='project')||sources[0].projectId!==sources[1].projectId)throw Error('请选择同一研究项目的证据与结论');const records=sources.map(whiteboardSourceValue),evidence=records.find(r=>r?.kind==='evidence'),claim=records.find(r=>r?.kind==='claim');if(!evidence||!claim||evidence.questionId!==claim.questionId)throw Error('请选择同一研究问题的证据与结论');const t=state.topics.find(t=>t.id===sources[0].projectId),q=projectData(t).questions.find(q=>q.id===evidence.questionId);projectRecordEditor(t,q,'evidence',evidence);notify('请在表单中核对支持／反对立场及引用来源后保存。普通画布连线不会修改研究关系。')
 }catch(e){notify(e.message,true)}
}
function map(p){
 const owner=sessionUser?.id,epoch=sessionEpoch,scope=canvasParent||'',pendingSource=whiteboardPendingSource,showList=whiteboardForceHome;whiteboardPendingSource=null;whiteboardForceHome=false;let active=true,unmount;
 const matches=()=>active&&view==='map'&&scope===(canvasParent||'')&&owner===sessionUser?.id&&epoch===sessionEpoch;
 const runtime={matches,reconcile:node=>node===p&&matches(),ready:()=>matches()&&!sessionExpired};canvasRuntime=runtime;
 canvasDispose=()=>{if(!active)return;active=false;unmount?.();if(canvasRuntime===runtime){canvasRuntime=null;canvasDispose=null}};
 p.textContent='正在载入研究白板…';
 const css='/whiteboard/editor-MOLQQMWX.css';if(!document.querySelector('link[data-whiteboard]')){const link=document.createElement('link');link.rel='stylesheet';link.href=css;link.dataset.whiteboard='true';document.head.append(link)}
 window.EXCALIDRAW_ASSET_PATH='/whiteboard/';
 import('/whiteboard/editor-JYL7B4WE.js').then(module=>{if(!matches())return;p.replaceChildren();unmount=module.mountWhiteboard(p,{owner,scope,pendingSource,showList,toggleNavigation:()=>$('#menuToggle')?.click(),scopeTitle:state.topics.find(t=>t.id===scope)?.title||'知识画布',api:async(path,options)=>{if(!matches()||sessionExpired)throw Object.assign(Error('账号或页面已变化'),{status:401});const result=await api(path,options);if(path==='/api/canvases'&&options?.method==='POST'){const current=await api('/api/state');if(matches()){state=current.state;revision=current.revision}}return result},sources:whiteboardSources,openSource:whiteboardOpenSource,renderSource:(node,source)=>{const value=whiteboardSourceValue(source);if(value?.body){node.replaceChildren(canvasMarkdownPreview(value.body));return}node.style.whiteSpace='pre-wrap';node.style.overflowWrap='anywhere';node.textContent=value?(value.body||[value.title,value.text,value.note,value.abstract,value.question,...(value.sources||[]).map(s=>[s.title,s.quote,s.url].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n')):'原记录已移除'},openScope:scope=>canvasOpen(scope),reviewRelation:whiteboardReviewRelation})}).catch(e=>{if(matches())p.textContent='白板载入失败：'+e.message});
}


function graphEdgeGeometry(e,positions,edges){
 const a=positions.get(e.from),b=positions.get(e.to);if(!a||!b)return null;
 const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1,nx=-dy/length,ny=dx/length;
 const same=edges.filter(x=>x.from===e.from&&x.to===e.to),index=Math.max(0,same.indexOf(e)),reciprocal=edges.some(x=>x.from===e.to&&x.to===e.from);
 const offset=reciprocal?36+index*28:(index-(same.length-1)/2)*36;
 const cx=(a.x+b.x)/2+nx*offset,cy=(a.y+b.y)/2+ny*offset;
 const startLength=Math.hypot(cx-a.x,cy-a.y)||1,endLength=Math.hypot(b.x-cx,b.y-cy)||1;
 const startTrim=Math.min(22,startLength*.4),endTrim=Math.min(25,endLength*.4);
 const sx=a.x+(cx-a.x)/startLength*startTrim,sy=a.y+(cy-a.y)/startLength*startTrim,tx=b.x-(b.x-cx)/endLength*endTrim,ty=b.y-(b.y-cy)/endLength*endTrim;
 return {path:`M ${sx} ${sy} Q ${cx} ${cy} ${tx} ${ty}`,x:(sx+2*cx+tx)/4+nx*9,y:(sy+2*cy+ty)/4+ny*9};
}
let networkFocus='',networkTrail=[],networkQuery='';
let networkViewport={zoom:1,x:450,y:240};
function networkNeighbors(id){return new Set(state.edges.filter(e=>e.from===id||e.to===id).flatMap(e=>[e.from,e.to]))}
function selectNetworkTopic(id,remember=true){if(id&&!state.topics.some(t=>t.id===id))return;if(remember&&id!==networkFocus)networkTrail.push(networkFocus);networkFocus=id;networkQuery='';networkViewport={zoom:1,x:450,y:240};render();(id?$('#networkFocusNode'):$('#networkOverview'))?.focus()}
function networkBack(){if(!networkTrail.length)return;selectNetworkTopic(networkTrail.pop(),false)}
function networkContext(parent,topic){
 const card=el('aside','network-context');card.setAttribute('aria-label',topic?'知识域详情':'知识域目录');parent.append(card);
 if(!topic){card.append(el('h2','','知识域'));state.topics.slice(0,80).forEach(t=>{const row=btn('',()=>selectNetworkTopic(t.id),'network-topic-row');append(row,el('span','',t.title),el('span','network-count',state.edges.filter(e=>e.from===t.id||e.to===t.id).length));card.append(row)});return}
 if(topic.field)card.append(el('p','network-eyebrow',topic.field));card.append(el('h2','network-context-title',topic.title));
 const actions=el('div','network-context-actions');append(actions,btn('阅读',()=>topicReader(topic),'outline'),btn('编辑',()=>topicEditor(topic),'text-btn'));card.append(actions);
 if(topic.note)card.append(el('p','network-summary',topic.note));if(topic.question){const question=block(card,'待探索的问题');question.append(el('p','network-question',topic.question))}
 const edges=state.edges.filter(e=>e.from===topic.id||e.to===topic.id);if(edges.length){const connections=block(card,'知识连接');edges.forEach(e=>{const other=state.topics.find(t=>t.id===(e.from===topic.id?e.to:e.from));if(!other)return;const row=btn('',()=>selectNetworkTopic(other.id),'network-neighbor');append(row,el('span','network-neighbor-title',(e.from===topic.id?'→ ':'← ')+other.title),el('span','network-neighbor-label',canvasEdgeLabel(e)));connections.append(row)})}
 const linked=liveItems().filter(x=>(x.links||[]).some(l=>l.topic===topic.id));if(linked.length){const materials=block(card,'关联资料');linked.slice(0,6).forEach(x=>{const row=btn('',()=>{view='library';collection='all';query='';tag='';selected=x.id;detailTab='reading';render()},'network-material');append(row,el('span','network-neighbor-title',x.title),el('span','network-neighbor-label',itemDisplayType(x)));materials.append(row)});if(linked.length>6)materials.append(btn('查看全部 '+linked.length+' 条',()=>topicReader(topic),'text-btn'))}
}
function legacyNetwork(p){
 if(networkFocus&&!state.topics.some(t=>t.id===networkFocus)){networkFocus='';networkTrail=[]}
 const focused=state.topics.find(t=>t.id===networkFocus),neighbors=networkFocus?networkNeighbors(networkFocus):null;
 p.append(title('记忆网络','',btn('＋ 新建关系',()=>edgeEditor(),'primary')));
 const toolbar=el('div','network-toolbar'),navigation=el('div','network-navigation');
 const back=btn('‹ 返回',networkBack,'text-btn');back.disabled=!networkTrail.length;back.dataset.uiDisabled=String(!networkTrail.length);const overview=btn('全局',()=>{networkTrail=[];selectNetworkTopic('',false)},networkFocus?'text-btn':'network-current');overview.id='networkOverview';append(navigation,back,overview,el('span','network-location',focused?.title||''));toolbar.append(navigation);
 const search=el('input');search.type='search';search.placeholder='查找知识域';search.setAttribute('aria-label','查找网络知识域');search.value=networkQuery;toolbar.append(search);p.append(toolbar);
 const searchResults=el('div','network-search-results');searchResults.setAttribute('aria-label','匹配的知识域');searchResults.setAttribute('aria-live','polite');p.append(searchResults);
 function drawSearch(){searchResults.replaceChildren();searchResults.hidden=!networkQuery.trim();if(searchResults.hidden)return;const matches=state.topics.filter(t=>topicMatches(t,networkQuery));if(!matches.length)searchResults.append(el('p','hint','没有匹配的知识域'));matches.slice(0,20).forEach(t=>{const terms=oneSearchPhrase(networkQuery),b=highlightSearch(btn('',()=>selectNetworkTopic(t.id),'outline'),t.title,terms);const hit=searchHitSnippet(hiddenSearchTerms(terms,t.title),t.field,t.note,t.question);if(hit)b.append(hitEl('span','search-hit-context',hit,terms));searchResults.append(b)})}
 search.oninput=()=>{networkQuery=search.value;drawSearch()};drawSearch();
 const workspace=el('div','network-workspace'),panel=el('section','graph-panel');workspace.append(panel);p.append(workspace);
 const top=el('div','graph-top');append(top,el('span','',focused?'局部网络':`${state.topics.length} 个知识域 · ${state.edges.length} 条关系`));panel.append(top);
 if(!state.topics.length){panel.append(btn('新建知识域',()=>topicEditor(),'primary'));return}
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('class','knowledge-graph');svg.setAttribute('role','group');svg.setAttribute('aria-label',focused?'局部知识网络：'+focused.title:'知识域关系图');svg.setAttribute('tabindex','0');
 const defs=document.createElementNS(ns,'defs'),marker=document.createElementNS(ns,'marker'),arrow=document.createElementNS(ns,'path');for(const [k,v]of Object.entries({id:'knowledge-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto-start-reverse'}))marker.setAttribute(k,v);arrow.setAttribute('d','M 0 0 L 10 5 L 0 10 z');arrow.setAttribute('class','graph-arrow');marker.append(arrow);defs.append(marker);svg.append(defs);
 const visibleTopics=(focused?[focused,...state.topics.filter(t=>t.id!==networkFocus&&neighbors.has(t.id))]:state.topics).slice(0,80),peripheral=visibleTopics.filter(t=>t.id!==networkFocus);
 const positions=new Map(peripheral.map((t,i)=>{const angle=2*Math.PI*i/peripheral.length-Math.PI/2;return[t.id,{x:450+Math.cos(angle)*300,y:240+Math.sin(angle)*165}]}));if(focused)positions.set(focused.id,{x:450,y:240});
 const visibleEdges=state.edges.filter(e=>!networkFocus||e.from===networkFocus||e.to===networkFocus);
 visibleEdges.forEach(e=>{const shape=graphEdgeGeometry(e,positions,visibleEdges);if(!shape)return;const path=document.createElementNS(ns,'path');path.setAttribute('d',shape.path);path.setAttribute('class','graph-edge');canvasEdgeMarkers(path,e,'knowledge-arrow');svg.append(path);const label=document.createElementNS(ns,'text');label.setAttribute('x',shape.x);label.setAttribute('y',shape.y);label.setAttribute('class','edge-label'+(canvasSourceEdge(e)?' canvas-source-label':''));label.setAttribute('visibility',networkFocus?'visible':'hidden');label.textContent=canvasEdgeLabel(e,true);const fullLabel=document.createElementNS(ns,'title');fullLabel.textContent=canvasEdgeLabel(e);label.append(fullLabel);svg.append(label)});
 visibleTopics.forEach(t=>{const a=positions.get(t.id);if(!a)return;const g=document.createElementNS(ns,'g');g.setAttribute('class','graph-node');g.setAttribute('data-focused',String(t.id===networkFocus));if(t.id===networkFocus)g.id='networkFocusNode';g.setAttribute('aria-pressed',String(t.id===networkFocus));g.setAttribute('role','button');g.setAttribute('tabindex','0');g.setAttribute('aria-label','查看知识域：'+t.title);g.onclick=()=>selectNetworkTopic(t.id);g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectNetworkTopic(t.id)}};const c=document.createElementNS(ns,'circle');c.setAttribute('cx',a.x);c.setAttribute('cy',a.y);c.setAttribute('r',t.id===networkFocus?18:11+Math.min(6,state.edges.filter(e=>e.from===t.id||e.to===t.id).length));const label=document.createElementNS(ns,'text');label.setAttribute('x',a.x);label.setAttribute('y',a.y+34);label.textContent=t.title.length>9?t.title.slice(0,9)+'…':t.title;const full=document.createElementNS(ns,'title');full.textContent=t.title;g.append(full,c,label);svg.append(g)});
 const updateViewport=()=>{const width=900/networkViewport.zoom,height=480/networkViewport.zoom;networkViewport.x=Math.max(width/2,Math.min(900-width/2,networkViewport.x));networkViewport.y=Math.max(height/2,Math.min(480-height/2,networkViewport.y));svg.setAttribute('viewBox',`${networkViewport.x-width/2} ${networkViewport.y-height/2} ${width} ${height}`)};
 const zoom=delta=>{networkViewport.zoom=Math.max(1,Math.min(2.5,networkViewport.zoom+delta));updateViewport()},controls=el('div','network-zoom');
 for(const [text,label,action]of [['−','缩小网络',()=>zoom(-.25)],['＋','放大网络',()=>zoom(.25)],['复位','复位网络视图',()=>{networkViewport={zoom:1,x:450,y:240};updateViewport()}]]){const button=btn(text,action,'text-btn');button.setAttribute('aria-label',label);controls.append(button)}
 let drag=null;svg.addEventListener('pointerdown',event=>{if(event.button!==0||event.target.closest?.('.graph-node'))return;drag={x:event.clientX,y:event.clientY,cx:networkViewport.x,cy:networkViewport.y};svg.setPointerCapture?.(event.pointerId)});svg.addEventListener('pointermove',event=>{if(!drag)return;const box=svg.getBoundingClientRect();networkViewport.x=drag.cx-(event.clientX-drag.x)*900/networkViewport.zoom/box.width;networkViewport.y=drag.cy-(event.clientY-drag.y)*480/networkViewport.zoom/box.height;updateViewport()});const stopDrag=()=>{drag=null};svg.addEventListener('pointerup',stopDrag);svg.addEventListener('pointercancel',stopDrag);svg.addEventListener('lostpointercapture',stopDrag);
 svg.addEventListener('keydown',event=>{if(event.target!==svg)return;if(event.key==='+'||event.key==='='){event.preventDefault();zoom(.25)}else if(event.key==='-'){event.preventDefault();zoom(-.25)}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();networkViewport.x+=event.key==='ArrowLeft'?-35:event.key==='ArrowRight'?35:0;networkViewport.y+=event.key==='ArrowUp'?-25:event.key==='ArrowDown'?25:0;updateViewport()}});
 updateViewport();panel.append(svg,controls);networkContext(workspace,focused);if(!visibleEdges.length)return;
 const list=el('section','network-index');list.append(el('h2','',focused?'相关关系':'关系索引'));visibleEdges.forEach(e=>{const row=el('div','relationship');const content=el('div','relationship-content');content.append(el('span','',`${state.topics.find(t=>t.id===e.from)?.title||e.from}　→ ${canvasEdgeLabel(e)} →　${state.topics.find(t=>t.id===e.to)?.title||e.to}`));if(e.note){const detail=el('details','relationship-note');append(detail,el('summary','','说明'),el('p','',e.note));content.append(detail)}append(row,content,btn('编辑',()=>edgeEditor(e),'text-btn'));list.append(row)});p.append(list);
}
let canvasEditing='',canvasKeyFocus=false,canvasForward=[],canvasParent='',canvasSelected='',canvasViewport={x:40,y:20,zoom:.9},canvasConnect=null,canvasSelection=new Set(),canvasDragEndedAt=0,canvasMinimapVisible=false;
let canvasDispose=null,canvasRuntime=null,canvasMemoryOwner=null,canvasViewParent='',canvasInputFocus=null,canvasTouchSelect=false;
const canvasViews=new Map(),canvasDrafts=new Map();
/*
 * Bounded JSON Canvas 1.0 append planner for KnowHow, schemaVersion 2.
 * Spec: https://jsoncanvas.org/spec/1.0/ (2024-03-11).
 * Static source review only. Runtime and interoperability are unverified.
 * No invocation, DOM, network, storage, clock, randomness, or owner/session access.
 * All objects passed to this API must be ordinary immutable JSON data, not Proxies.
 */
function createKnowHowCanvasImportPlanner() {
  const MAX_BYTES = 6 * 1024 * 1024;
  const MAX_ENVELOPE_BYTES = 7 * 1024 * 1024;
  const MAX_RECORDS = 10000, MAX_DEPTH = 64, MAX_DIAGNOSTICS = 200;
  const PALETTE = new Set(['#f7e8a4', '#cfe8ff', '#d9f2d9', '#f6d5e8', '#e5dcff']);
  const NODE_BASE_KEYS = ['id', 'type', 'x', 'y', 'width', 'height', 'color'];
  const NODE_KEYS = new Map([
    ['text', new Set([...NODE_BASE_KEYS, 'text'])],
    ['group', new Set([...NODE_BASE_KEYS, 'label', 'background', 'backgroundStyle'])],
    ['file', new Set([...NODE_BASE_KEYS, 'file', 'subpath'])],
    ['link', new Set([...NODE_BASE_KEYS, 'url'])],
  ]);
  const EDGE_KEYS = new Set(['id', 'fromNode', 'toNode', 'fromSide', 'toSide', 'fromEnd', 'toEnd', 'color', 'label']);
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const boundedText = (value, max) => typeof value === 'string' && value.length <= max;
  const identity = value => boundedText(value, 200) && value.trim().length > 0;
  const bytes = value => new TextEncoder().encode(value).byteLength;
  const pathKey = (path, key) => path + '[' + JSON.stringify(key.slice(0, 100)) + ']';

  function report() {
    return {
      stage: 'json-canvas-append-plan', ok: false, status: 'blocked',
      verification: 'static-source-review-only; runtime-and-interoperability-unverified',
      mutationPermission: 'not-evaluated',
      blockerCount: 0, noticeCount: 0, blockers: [], notices: [],
      blockersTruncated: false, noticesTruncated: false,
      counts: {
        source: {nodes: 0, text: 0, group: 0, file: 0, link: 0, other: 0, edges: 0},
        existing: null, added: null, resulting: null,
      },
      sourceByteLength: null, baseStateByteLength: null,
      candidateByteLength: null, envelopeByteLength: null,
      candidate: null, added: null, allocatedIds: null, idMap: null,
      hasAdditions: false, parentId: null, expectedRevision: null,
      allocation: null,
    };
  }
  function diagnostic(result, severity, code, path, message) {
    const countKey = severity === 'blocker' ? 'blockerCount' : 'noticeCount';
    const listKey = severity === 'blocker' ? 'blockers' : 'notices';
    result[countKey]++;
    if (result[listKey].length < MAX_DIAGNOSTICS) result[listKey].push({code, path, message});
    else result[listKey + 'Truncated'] = true;
  }
  const block = (result, code, path, message) => diagnostic(result, 'blocker', code, path, message);
  const notice = (result, code, path, message) => diagnostic(result, 'notice', code, path, message);

  function unknownKeys(value, allowed, path, result) {
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) block(result, 'unsupported_property', pathKey(path, key),
        'This property has no supported destination. The entire file is blocked; it will not be discarded.');
    }
  }

  // Every numeric field in the supported source subset is integer geometry.
  // Check the decimal token itself: JSON.parse can otherwise turn a fraction
  // into an integer through rounding or underflow. This permits exact integral
  // forms such as decimal/exponent spellings without a huge BigInt allocation.
  // null means invalid number grammar; the full JSON parser reports syntax.
  function exactIntegerToken(token) {
    const match = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?)([0-9]+))?$/.exec(token);
    if (!match) return null;
    const fraction = match[3] || '', digits = match[2] + fraction;
    let first = 0, end = digits.length;
    while (first < end && digits[first] === '0') first++;
    if (first === end) return true;
    while (end > first && digits[end - 1] === '0') end--;
    const exponentDigits = (match[5] || '0').replace(/^0+/, '') || '0';
    // At most MAX_BYTES coefficient digits can offset an exponent. A larger
    // magnitude cannot yield a nonzero safe integer within this input bound.
    if (exponentDigits.length > 7) return false;
    const magnitude = Number(exponentDigits);
    if (magnitude > MAX_BYTES + 16) return false;
    const exponent = match[4] === '-' ? -magnitude : magnitude;
    const scale = exponent - fraction.length + digits.length - end;
    const integerLength = end - first + scale;
    if (scale < 0 || integerLength > 16) return false;
    const integerDigits = digits.slice(first, end) + '0'.repeat(scale);
    return integerLength < 16 || integerDigits <= '9007199254740991';
  }

  function parseSource(source, result) {
    if (typeof source !== 'string' || source.length > MAX_BYTES) {
      block(result, 'input_size', '$', 'Expected a JSON string of at most 6 MiB UTF-8.');
      return null;
    }
    result.sourceByteLength = bytes(source);
    if (result.sourceByteLength > MAX_BYTES) {
      block(result, 'input_size', '$', 'The source exceeds 6 MiB UTF-8.');
      return null;
    }
    // Scan nesting, decoded object keys, and exact numeric values before the
    // full parse. JSON.parse still determines syntax. Nothing is repaired.
    const stack = [];
    try {
      for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (char === '"') {
          const start = i;
          for (i++; i < source.length; i++) {
            if (source[i] === '\\') i++;
            else if (source[i] === '"') break;
          }
          const frame = stack[stack.length - 1];
          if (frame && frame.keys && frame.keyExpected) {
            const key = JSON.parse(source.slice(start, i + 1));
            if (frame.keys.has(key)) {
              block(result, 'duplicate_property', '$', 'A JSON object repeats a decoded property name near character ' + start + '.');
              return null;
            }
            frame.keys.add(key);
            frame.keyExpected = false;
          }
        } else if (char === '-' || (char >= '0' && char <= '9')) {
          const start = i;
          while (i + 1 < source.length && '0123456789.eE+-'.includes(source[i + 1])) i++;
          if (exactIntegerToken(source.slice(start, i + 1)) === false) {
            block(result, 'numeric_precision', '$', 'A numeric token near character ' + start + ' is not an exact safe integer. Fractional, rounded, overflowed, or underflowed geometry is not imported.');
            return null;
          }
        } else if (char === '{' || char === '[') {
          stack.push(char === '{' ? {keys: new Set(), keyExpected: true} : {});
          if (stack.length > MAX_DEPTH) {
            block(result, 'json_depth', '$', 'JSON nesting exceeds 64 container levels.');
            return null;
          }
        } else if (char === '}' || char === ']') stack.pop();
        else if (char === ',' && stack.length && stack[stack.length - 1].keys) {
          stack[stack.length - 1].keyExpected = true;
        }
      }
      const value = JSON.parse(source);
      if (!record(value)) {
        block(result, 'root_object', '$', 'JSON Canvas requires an object root.');
        return null;
      }
      return value;
    } catch {
      block(result, 'invalid_json', '$', 'The source is not valid JSON.');
      return null;
    }
  }

  // Establish a bounded, side-effect-free JSON-data contract before stringify.
  // This is not backend schema validation. It rejects accessors, custom objects,
  // sparse arrays and cycles instead of invoking getters/toJSON or losing data.
  // Count the compact serialized size while walking, stopping at the byte cap.
  function measurePlainJSON(value, result, path) {
    const ancestors = new Set();
    let total = 0;
    function add(length) {
      total += length;
      if (total > MAX_BYTES) throw {code: 'state_size', path, message: 'The state exceeds 6 MiB UTF-8.'};
    }
    function fail(at, message) { throw {code: 'state_json_data', path: at, message}; }
    function stringSize(text, at) {
      if (text.length > MAX_BYTES) fail(at, 'A state string exceeds the bounded JSON-data limit.');
      add(bytes(JSON.stringify(text)));
    }
    function visit(item, at, depth) {
      if (item === null) { add(4); return; }
      if (typeof item === 'string') { stringSize(item, at); return; }
      if (typeof item === 'boolean') { add(item ? 4 : 5); return; }
      if (typeof item === 'number') {
        if (!Number.isFinite(item)) fail(at, 'State numbers must be finite JSON numbers.');
        add(JSON.stringify(item).length); return;
      }
      if (typeof item !== 'object') fail(at, 'State must contain only JSON data, without undefined, functions, symbols, or BigInt.');
      if (depth >= MAX_DEPTH) fail(at, 'State JSON nesting exceeds 64 container levels.');
      if (ancestors.has(item)) fail(at, 'State must not contain a cyclic reference.');
      const isArray = Array.isArray(item), proto = Object.getPrototypeOf(item);
      if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
        fail(at, 'State must contain only plain objects and arrays.');
      }
      const descriptors = Object.getOwnPropertyDescriptors(item);
      const keys = Reflect.ownKeys(descriptors);
      for (const key of keys) {
        const descriptor = descriptors[key];
        if (typeof key !== 'string' || !own(descriptor, 'value')) fail(at, 'State symbols and accessors are not supported.');
        if (isArray && key === 'length') continue;
        if (!descriptor.enumerable) fail(at, 'Non-enumerable state data is not supported.');
      }
      ancestors.add(item);
      add(2);
      if (isArray) {
        if (item.length > MAX_BYTES || keys.length !== item.length + 1) fail(at, 'State arrays must be dense and have no custom properties.');
        for (let index = 0; index < item.length; index++) {
          if (!own(descriptors, String(index))) fail(at, 'State arrays must not have holes or custom properties.');
          if (index) add(1);
          visit(descriptors[index].value, at + '[' + index + ']', depth + 1);
        }
      } else {
        let index = 0;
        for (const key of keys) {
          if (index++) add(1);
          stringSize(key, at); add(1);
          visit(descriptors[key].value, pathKey(at, key), depth + 1);
        }
      }
      ancestors.delete(item);
    }
    try { visit(value, path, 0); return total; }
    catch (error) {
      block(result, error && error.code || 'state_json_data', error && error.path || path,
        error && error.message || 'The state is not a bounded plain JSON snapshot.');
      return null;
    }
  }

  function inspectState(state, parentId, result) {
    if (!record(state)) {
      block(result, 'state_object', '$state', 'Expected an immutable backend-validated schemaVersion 2 state object.');
      return null;
    }
    result.baseStateByteLength = measurePlainJSON(state, result, '$state');
    if (result.baseStateByteLength === null) return null;
    if (state.schemaVersion !== 2 || !Array.isArray(state.topics) || !Array.isArray(state.edges)) {
      block(result, 'state_shape', '$state', 'Expected schemaVersion 2 with topics and edges arrays.');
      return null;
    }
    const groups = state.canvasGroups == null ? [] : state.canvasGroups;
    if (!Array.isArray(groups)) {
      block(result, 'state_groups', '$state.canvasGroups', 'Existing canvasGroups must be an array, absent, or null.');
      return null;
    }
    if (state.topics.length > MAX_RECORDS || state.edges.length > MAX_RECORDS) {
      block(result, 'state_capacity', '$state', 'Existing topics or edges already exceed 10,000 records.');
    }
    const used = new Set(), topics = new Map(), edgeIds = new Set();
    for (let i = 0; i < state.topics.length; i++) {
      const topic = state.topics[i];
      if (!record(topic) || !identity(topic.id) || topics.has(topic.id)) {
        block(result, 'state_topic_id', '$state.topics[' + i + ']', 'An existing topic ID is invalid or duplicated.');
      } else { topics.set(topic.id, topic); used.add(topic.id); }
    }
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      // Keep valid legacy group IDs, including duplicates or whitespace-only
      // IDs, reserved. Do not newly invalidate the old group identity rules.
      if (!record(group) || !boundedText(group.id, 200) || !group.id) {
        block(result, 'state_group_id', '$state.canvasGroups[' + i + ']', 'An existing group ID is invalid.');
      } else used.add(group.id);
    }
    for (let i = 0; i < state.edges.length; i++) {
      const edge = state.edges[i];
      if (!record(edge) || !identity(edge.id) || edgeIds.has(edge.id)) {
        block(result, 'state_edge_id', '$state.edges[' + i + ']', 'An existing edge ID is invalid or duplicated.');
      } else { edgeIds.add(edge.id); used.add(edge.id); }
    }
    if (typeof parentId !== 'string' || (parentId !== '' && (!identity(parentId) || !topics.has(parentId)))) {
      block(result, 'missing_parent', '$parentId', 'Choose the root canvas (empty string) or an existing topic as the parent.');
    }
    result.counts.existing = {topics: state.topics.length, groups: groups.length, edges: state.edges.length};
    return {topics: state.topics, groups, edges: state.edges, used};
  }

  function geometry(node, kind, path, result) {
    const bounds = kind === 'group' ? {width: [120, 8000], height: [100, 8000]} : {width: [180, 640], height: [80, 8000]};
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = node[key];
      if (!Number.isSafeInteger(value)) {
        block(result, 'integer_geometry', path + '.' + key, 'Geometry must use safe integer pixel values. No rounding is performed.');
      } else if (key === 'x' || key === 'y') {
        if (Math.abs(value) > 1000000) block(result, 'coordinate_limit', path + '.' + key, 'Coordinates must be within ±1,000,000 pixels.');
      } else if (value < bounds[key][0] || value > bounds[key][1]) {
        block(result, 'dimension_limit', path + '.' + key, 'Supported ' + key + ' is ' + bounds[key][0] + '–' + bounds[key][1] + ' pixels. No resize is performed.');
      }
    }
  }
  function inspectColor(node, path, result) {
    if (!own(node, 'color')) return;
    if (typeof node.color !== 'string' || !PALETTE.has(node.color.toLowerCase())) {
      block(result, typeof node.color === 'string' && /^[1-6]$/.test(node.color) ? 'preset_color' : 'unsupported_color', path + '.color',
        'Only an omitted color or one of the five exact local palette hex values is supported. Preset RGB values are undefined by the standard.');
    } else if (node.color !== node.color.toLowerCase()) {
      notice(result, 'hex_case_normalized', path + '.color', 'Hexadecimal letter case is normalized without changing the RGB value.');
    }
  }
  function inspectLabel(object, max, path, result) {
    if (own(object, 'label') && (!boundedText(object.label, max) || /[\r\n]/.test(object.label))) {
      block(result, 'label_value', path + '.label', 'An optional label must be a string of at most ' + max + ' UTF-16 code units without CR or LF. Empty and absent labels are distinct and supported.');
    }
  }

  function inspectSource(document, result) {
    unknownKeys(document, new Set(['nodes', 'edges']), '$', result);
    const nodes = own(document, 'nodes') ? document.nodes : [];
    const edges = own(document, 'edges') ? document.edges : [];
    for (const [key, value] of [['nodes', nodes], ['edges', edges]]) {
      if (!Array.isArray(value) || value.length > MAX_RECORDS) {
        block(result, 'source_record_limit', '$.' + key, 'Expected an array containing at most 10,000 records.');
      }
    }
    if (!Array.isArray(nodes) || !Array.isArray(edges) || nodes.length > MAX_RECORDS || edges.length > MAX_RECORDS) return null;
    result.counts.source.nodes = nodes.length;
    result.counts.source.edges = edges.length;
    const nodeById = new Map(), edgeIds = new Set();
    let sawNonGroup = false, previousGroupArea = Infinity;
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index], path = '$.nodes[' + index + ']';
      if (!record(node)) {
        result.counts.source.other++;
        block(result, 'node_object', path, 'A node must be an object.');
        sawNonGroup = true; continue;
      }
      const kind = NODE_KEYS.has(node.type) ? node.type : 'other';
      result.counts.source[kind]++;
      if (!identity(node.id)) block(result, 'node_id', path + '.id', 'A node ID must be nonblank and at most 200 UTF-16 code units.');
      else if (nodeById.has(node.id)) block(result, 'duplicate_node_id', path + '.id', 'Source node IDs must be unique; ambiguous references cannot be remapped.');
      else nodeById.set(node.id, node);
      unknownKeys(node, NODE_KEYS.get(kind) || new Set(NODE_BASE_KEYS), path, result);
      inspectColor(node, path, result);
      if (kind !== 'other') geometry(node, kind, path, result);
      if (kind === 'group') {
        inspectLabel(node, 300, path, result);
        if (own(node, 'background') || own(node, 'backgroundStyle')) {
          block(result, 'group_background', path, 'Group backgrounds and background styles have no supported persistence/rendering contract.');
        }
        const area = Number.isSafeInteger(node.width) && Number.isSafeInteger(node.height) ? node.width * node.height : NaN;
        if (sawNonGroup || (Number.isFinite(area) && area > previousGroupArea)) {
          block(result, 'stacking_order', path, 'All groups must precede all text nodes and already be in descending area order. Equal-area source order is preserved.');
        }
        if (Number.isFinite(area)) previousGroupArea = area;
      } else {
        sawNonGroup = true;
        if (kind === 'text') {
          if (!boundedText(node.text, 100000)) block(result, 'text_value', path + '.text', 'Text must be a string of at most 100,000 UTF-16 code units. Empty text is supported.');
        } else if (kind === 'file' || kind === 'link') {
          const key = kind === 'file' ? 'file' : 'url';
          if (!boundedText(node[key], 8192) || !node[key].trim() || /[\u0000-\u001f\u007f]/.test(node[key])) block(result, 'reference_value', path + '.' + key, 'Reference must be a nonblank string of at most 8192 characters without control characters.');
          if (kind === 'file' && own(node, 'subpath') && (!boundedText(node.subpath, 8192) || !node.subpath.startsWith('#') || /[\u0000-\u001f\u007f]/.test(node.subpath))) block(result, 'subpath_value', path + '.subpath', 'File subpath must start with # and contain no control characters.');
          if (kind === 'file') notice(result, 'file_reference_only', path, 'File path preserved as a reference; importing does not read or upload the referenced file.');
        } else block(result, 'node_type', path + '.type', 'Only JSON Canvas text, file, link and group nodes can be imported.');
      }
    }
    for (let index = 0; index < edges.length; index++) {
      const edge = edges[index], path = '$.edges[' + index + ']';
      if (!record(edge)) { block(result, 'edge_object', path, 'An edge must be an object.'); continue; }
      unknownKeys(edge, EDGE_KEYS, path, result);
      if (!identity(edge.id)) block(result, 'edge_id', path + '.id', 'An edge ID must be nonblank and at most 200 UTF-16 code units.');
      else if (edgeIds.has(edge.id)) block(result, 'duplicate_edge_id', path + '.id', 'Source edge IDs must be unique within the edge list.');
      else edgeIds.add(edge.id);
      for (const key of ['fromNode', 'toNode']) {
        if (!identity(edge[key]) || !nodeById.has(edge[key])) block(result, 'missing_endpoint', path + '.' + key, 'The endpoint does not identify a source node.');
        else if (!['text', 'file', 'link'].includes(nodeById.get(edge[key]).type)) block(result, 'nontext_endpoint', path + '.' + key, 'Group endpoints are not supported.');
      }
      if (edge.fromNode === edge.toNode) block(result, 'self_edge', path, 'Self-edges are not supported.');
      for (const key of ['fromSide', 'toSide']) {
        if (own(edge, key) && !['top', 'right', 'bottom', 'left'].includes(edge[key])) block(result, 'edge_port', path + '.' + key, 'Edge sides must be top, right, bottom, or left.');
      }
      for (const key of ['fromEnd', 'toEnd']) {
        if (own(edge, key) && !['none', 'arrow'].includes(edge[key])) block(result, 'edge_end', path + '.' + key, 'Edge endpoint shapes must be none or arrow.');
      }
      if (own(edge, 'color')) block(result, 'edge_color', path + '.color', 'Per-edge color is not supported.');
      inspectLabel(edge, 80, path, result);
    }
    return {nodes, edges};
  }

  function inspectOptions(options, result) {
    if (!record(options) || (Object.getPrototypeOf(options) !== Object.prototype && Object.getPrototypeOf(options) !== null)) {
      block(result, 'options', '$options', 'Provide plain options with allocationPrefix, allocationSeed, and expectedRevision.');
      return false;
    }
    const descriptors = Object.getOwnPropertyDescriptors(options);
    if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !own(descriptors[key], 'value') || !descriptors[key].enumerable)) {
      block(result, 'options', '$options', 'Options must contain only enumerable JSON data properties.');
      return false;
    }
    unknownKeys(options, new Set(['allocationPrefix', 'allocationSeed', 'expectedRevision', 'additionalReservedIds']), '$options', result);
    for (const key of ['allocationPrefix', 'allocationSeed']) {
      if (typeof options[key] !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(options[key])) {
        block(result, 'allocation_input', '$options.' + key, 'Use a fixed 1–64 character ASCII letter/digit/underscore/hyphen token for this import attempt.');
      }
    }
    if (!Number.isSafeInteger(options.expectedRevision) || options.expectedRevision < 0) {
      block(result, 'revision', '$options.expectedRevision', 'The exact save-envelope revision must be a nonnegative safe integer.');
    }
    if (own(options, 'additionalReservedIds')) {
      const ids = options.additionalReservedIds;
      if (!Array.isArray(ids) || Object.getPrototypeOf(ids) !== Array.prototype || ids.length > MAX_RECORDS) {
        block(result, 'additional_reservations', '$options.additionalReservedIds', 'Additional ID reservations must be an array of at most 10,000 IDs.');
      } else {
        const fields = Object.getOwnPropertyDescriptors(ids), keys = Reflect.ownKeys(fields);
        let valid = keys.length === ids.length + 1;
        for (const key of keys) {
          const field = fields[key];
          if (typeof key !== 'string' || !own(field, 'value') || (key !== 'length' && !field.enumerable)) valid = false;
        }
        for (let index = 0; index < ids.length; index++) {
          if (!own(fields, String(index)) || !identity(fields[index].value)) valid = false;
        }
        if (!valid) block(result, 'additional_reservations', '$options.additionalReservedIds', 'Additional reservations must be a dense array of nonblank IDs, at most 200 UTF-16 code units each, without accessors or extra properties.');
      }
    }
    return result.blockerCount === 0;
  }

  function localTitle(source, fallback) {
    const lines = source.split(/\r\n|[\r\n\u2028\u2029]/);
    let title = '';
    for (const line of lines) {
      if (line.trim()) { title = line.trim().replace(/^#{1,6}[ \t]+/, '').trim(); break; }
    }
    if (!title) return fallback;
    // Truncate only a separately derived local title, never source text/label.
    // Do not split a surrogate pair at the 300-code-unit title limit.
    if (title.length > 300) {
      title = title.slice(0, 300);
      const last = title.charCodeAt(title.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) title = title.slice(0, -1);
    }
    return title.trim() || fallback;
  }

  function makeAllocator(existingIds, nodes, edges, options) {
    const used = new Set(existingIds), reserved = new Set(existingIds);
    for (const id of options.additionalReservedIds || []) { used.add(id); reserved.add(id); }
    for (const source of nodes) reserved.add(source.id);
    for (const source of edges) reserved.add(source.id);
    const maxAttempts = reserved.size + nodes.length + edges.length + 1;
    let serial = 0;
    return function allocate(preferred, kind) {
      if (!used.has(preferred)) { used.add(preferred); return preferred; }
      let id;
      do {
        if (++serial > maxAttempts) return null;
        id = options.allocationPrefix + '-' + options.allocationSeed + '-' + kind + '-' + serial.toString(36);
      } while (reserved.has(id) || used.has(id));
      used.add(id);
      return id;
    };
  }

  function planImport(sourceJSON, currentState, parentId, options) {
    const result = report();
    const optionsOK = inspectOptions(options, result);
    const document = parseSource(sourceJSON, result);
    const source = document ? inspectSource(document, result) : null;
    const existing = inspectState(currentState, parentId, result);
    if (!optionsOK || !source || !existing || result.blockerCount) return result;

    const addCount = {topics: result.counts.source.text + result.counts.source.file + result.counts.source.link, groups: result.counts.source.group, edges: source.edges.length};
    const total = {topics: existing.topics.length + addCount.topics, groups: existing.groups.length + addCount.groups, edges: existing.edges.length + addCount.edges};
    if (total.topics > MAX_RECORDS || total.edges > MAX_RECORDS) {
      block(result, 'result_capacity', '$state', 'The complete append would exceed 10,000 topics or 10,000 edges.');
    }
    if (total.groups > Math.max(existing.groups.length, MAX_RECORDS)) {
      block(result, 'group_capacity', '$state.canvasGroups', 'The append would exceed 10,000 groups or add to a legacy workspace already above that count. An import adding zero groups remains allowed.');
    }
    if (result.blockerCount) return result;

    const added = {topics: [], canvasGroups: [], edges: []};
    const allocatedIds = {topics: [], groups: [], edges: []};
    const idMap = {nodes: [], edges: []};
    const nodeTargets = new Map();
    const allocate = makeAllocator(existing.used, source.nodes, source.edges, options);
    for (let index = 0; index < source.nodes.length; index++) {
      const node = source.nodes[index], kind = node.type === 'group' ? 'group' : 'topic';
      const id = allocate(node.id, kind);
      if (id === null) { block(result, 'allocation_exhausted', '$', 'The bounded deterministic allocator could not produce a collision-free ID.'); return result; }
      nodeTargets.set(node.id, id);
      idMap.nodes.push({sourceIndex: index, sourceId: node.id, sourceType: node.type, targetId: id});
      if (id !== node.id) notice(result, 'id_remapped', '$.nodes[' + index + '].id', 'A preferred ID was already reserved in the destination shared namespace. The mapping records its deterministic replacement.');
      if (node.type !== 'group') {
        const topic = {
          id, title: localTitle(node.type === 'text' ? node.text : node.type === 'file' ? node.file : node.url, 'Canvas 节点 ' + (added.topics.length + 1)),
          field: '', note: node.type === 'text' ? node.text : '', question: '', level: 0,
          parentId: parentId === '' ? null : parentId,
          canvasKind: node.type === 'text' ? 'note' : node.type, canvasSourceKind: 'json-canvas-' + node.type,
          canvasX: node.x, canvasY: node.y, canvasW: node.width, canvasH: node.height,
        };
        if (node.type === 'file') { topic.canvasFile = node.file; if (own(node, 'subpath')) topic.canvasSubpath = node.subpath; }
        if (node.type === 'link') topic.canvasUrl = node.url;
        if (own(node, 'color')) topic.canvasColor = node.color.toLowerCase();
        added.topics.push(topic); allocatedIds.topics.push(id);
      } else {
        const group = {
          id, title: localTitle(own(node, 'label') ? node.label : '', 'Canvas 分组 ' + (added.canvasGroups.length + 1)),
          parentId, x: node.x, y: node.y, w: node.width, h: node.height,
          canvasSourceKind: 'json-canvas-group',
        };
        if (own(node, 'label')) group.canvasLabel = node.label;
        if (own(node, 'color')) group.color = node.color.toLowerCase();
        added.canvasGroups.push(group); allocatedIds.groups.push(id);
      }
    }
    for (let index = 0; index < source.edges.length; index++) {
      const sourceEdge = source.edges[index], id = allocate(sourceEdge.id, 'edge');
      if (id === null) { block(result, 'allocation_exhausted', '$', 'The bounded deterministic allocator could not produce a collision-free ID.'); return result; }
      const edge = {id, from: nodeTargets.get(sourceEdge.fromNode), to: nodeTargets.get(sourceEdge.toNode), canvasSourceKind: 'json-canvas-edge'};
      if (own(sourceEdge, 'label')) edge.canvasLabel = sourceEdge.label;
      for (const key of ['fromSide', 'toSide', 'fromEnd', 'toEnd']) {
        if (own(sourceEdge, key)) edge['canvas' + key[0].toUpperCase() + key.slice(1)] = sourceEdge[key];
      }
      added.edges.push(edge); allocatedIds.edges.push(id);
      idMap.edges.push({sourceIndex: index, sourceId: sourceEdge.id, targetId: id});
      if (id !== sourceEdge.id) notice(result, 'id_remapped', '$.edges[' + index + '].id', 'The source edge ID collides in the destination shared namespace. Node and edge source namespaces remain independent.');
    }

    // Append only. Existing record objects and unrelated root properties are
    // retained. In particular, null/absent legacy groups stay so when none add.
    const candidate = {...currentState, topics: existing.topics.concat(added.topics), edges: existing.edges.concat(added.edges)};
    if (added.canvasGroups.length) candidate.canvasGroups = existing.groups.concat(added.canvasGroups);
    let encoded, envelope;
    try {
      encoded = JSON.stringify(candidate);
      result.candidateByteLength = bytes(encoded);
      envelope = JSON.stringify({state: candidate, revision: options.expectedRevision});
      result.envelopeByteLength = bytes(envelope);
    } catch {
      block(result, 'candidate_serialization', '$state', 'The complete candidate or exact mutation envelope cannot be serialized.');
      return result;
    }
    if (result.candidateByteLength > MAX_BYTES) block(result, 'result_size', '$state', 'The complete candidate state exceeds 6 MiB UTF-8.');
    if (result.envelopeByteLength > MAX_ENVELOPE_BYTES) block(result, 'envelope_size', '$envelope', 'The exact {state, revision} request envelope exceeds 7 MiB UTF-8.');
    if (result.blockerCount) return result;

    if (added.topics.length) notice(result, 'local_titles_derived', '$.nodes', 'The full source Markdown, including empty text, is retained unchanged in note. Separate bounded local titles are derived or use Canvas 文本 N.');
    if (added.canvasGroups.length) notice(result, 'geometric_groups', '$.nodes', 'Group label absence, empty text, and exact strings are retained in canvasLabel; local titles are separate. No memberIds or containment-based hierarchy is inferred.');
    if (added.edges.length) notice(result, 'ordinary_edges', '$.edges', 'Edges retain explicit sides and endpoint shapes, including absent default fields, and exact optional labels. No native relation type or fallback native label is invented.');
    notice(result, 'rendering_contract', '$', 'Positions, dimensions, and source stacking within the supported subset are retained. Markdown rendering, overflow, and automatic edge routing can differ between applications; interoperability is unverified.');
    if (!source.nodes.length && !source.edges.length) notice(result, 'empty_import', '$', 'The valid source contains no records. This plan makes no additions and should not be saved as an import.');
    result.counts.added = addCount; result.counts.resulting = total;
    result.candidate = candidate; result.added = added; result.allocatedIds = allocatedIds; result.idMap = idMap;
    result.hasAdditions = Boolean(source.nodes.length || source.edges.length);
    result.parentId = parentId; result.expectedRevision = options.expectedRevision;
    result.allocation = {prefix: options.allocationPrefix, seed: options.allocationSeed,
      additionalReservedIds: (options.additionalReservedIds || []).slice()};
    result.ok = true; result.status = 'planned';
    return result;
  }

  return {planImport};
}

// Session-only import state. No receipt is persisted across reloads.
let canvasImportModal=null,canvasImportAttempt=null,canvasImportOwner=null,canvasImportEpoch=-1,canvasImportCapability=null;
const canvasImportMaxBytes=6*1024*1024;
function canvasImportContext(value){return Boolean(value)&&!sessionExpired&&value.owner===sessionUser?.id&&value.epoch===sessionEpoch}
function canvasImportRememberCapabilities(result,epoch,owner){if(sessionRequestCurrent(epoch,owner)&&owner===sessionUser?.id)canvasImportCapability={owner,epoch,supported:result?.capabilities?.canvasSource==='json-canvas-source-v3'}}
function canvasImportSupported(){return canvasImportContext(canvasImportCapability)&&canvasImportCapability.supported}
function canvasImportVisible(modal){return canvasImportModal===modal&&canvasImportContext(modal)&&modal.dialog.open&&modal.dialog.dataset.surface==='canvas-import'&&view==='map'&&canvasParent===modal.parentId}
function canvasImportAttemptCurrent(attempt){return canvasImportAttempt===attempt&&canvasImportContext(attempt)}
function canvasImportPaintAttempt(attempt){if(canvasImportAttemptCurrent(attempt)&&canvasImportVisible(canvasImportModal))canvasImportPaint(canvasImportModal)}
function canvasImportReady(modal=null){return Boolean(state)&&view==='map'&&!busy&&!sessionExpired&&!canvasEditing&&![...canvasDrafts.values()].some(draft=>draft.saving)&&Boolean(canvasRuntime?.importReady?.(modal?.dialog||null))}
function canvasImportSame(left,right){
 const work=[[left,right]];
 while(work.length){const [a,b]=work.pop();if(a===b)continue;if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const keys=Object.keys(a);if(keys.length!==Object.keys(b).length)return false;for(const key of keys){if(!Object.hasOwn(b,key))return false;work.push([a[key],b[key]])}}
 return true
}
function canvasImportStopRead(modal){const reader=modal?.reader;if(!reader)return;modal.reader=null;reader.onload=reader.onerror=reader.onabort=null;if(reader.readyState===1)reader.abort()}
function canvasImportDismiss(closeDialog=true){
 const modal=canvasImportModal;if(!modal)return;
 canvasImportModal=null;canvasImportStopRead(modal);if(modal.source&&modal.source!==canvasImportAttempt?.source)modal.source.text=null;modal.source=null;modal.preview=null;modal.base=null;modal.sourceToken=null;modal.destination='';modal.input.onchange=null;modal.input.value='';modal.body.replaceChildren();modal.actions.replaceChildren();
 modal.dialog.removeEventListener('close',modal.onclose);
 if(closeDialog&&modal.dialog.open&&modal.dialog.dataset.surface==='canvas-import')modal.dialog.close();
 if(canvasImportAttempt?.status==='present')canvasImportAttempt=null;
}
function canvasImportSyncMemory(){
 const owner=sessionUser?.id||'',epoch=sessionEpoch;
 if(!canvasImportContext(canvasImportCapability))canvasImportCapability=null;
 if(canvasImportOwner!==owner||canvasImportEpoch!==epoch||sessionExpired){const attempt=canvasImportAttempt;canvasImportDismiss();if(attempt){if(attempt.source)attempt.source.text=null;attempt.source=null;attempt.sourceToken=null;attempt.base=null;attempt.plan=null;attempt.summary=null;attempt.filename='';attempt.destination='';attempt.ids=[];attempt.checkToken=null}canvasImportAttempt=null;canvasImportOwner=owner;canvasImportEpoch=epoch;return}
 const modal=canvasImportModal;if(!modal)return;
 if(!canvasImportVisible(modal)){canvasImportDismiss();return}
 if(canvasImportAttempt?.status==='retry'&&(revision!==canvasImportAttempt.expectedRevision||!canvasImportSame(state,canvasImportAttempt.base))){canvasImportAttempt.status='uncertain';canvasImportAttempt.error='资料已变化，请再次只读核实。'}
 if(modal.preview&&modal.preview.expectedRevision!==revision){modal.status='stale';modal.error='资料版本已变化，请重新预览。'}
 if(modal.reader&&modal.readRevision!==revision){canvasImportStopRead(modal);modal.sourceToken=null;modal.status='error';modal.error='读取期间资料已变化，请重新选择文件。'}
 canvasImportPaint(modal)
}
function canvasImportButton(text,action,disabled=false,primary=false){const button=btn(text,action,primary?'primary':'outline');button.disabled=disabled||busy;button.dataset.uiDisabled=String(disabled);return button}
function canvasImportBlocker(diagnostic){
 const names={
  input_size:'文件须为 UTF-8 JSON，且不超过 6 MiB。',invalid_json:'JSON 无效，请修复后重新导出。',numeric_precision:'数字无法精确保留，请改为支持范围内的整数。',duplicate_property:'存在重复属性，请修复 JSON。',json_depth:'JSON 层级超过 64 层，请简化文件。',root_object:'顶层须为 JSON 对象。',source_record_limit:'nodes 和 edges 须为数组，各不超过 10,000 条。',
  node_object:'节点须为对象。',edge_object:'连线须为对象。',node_id:'节点 ID 须非空且不超过 200 字符。',edge_id:'连线 ID 须非空且不超过 200 字符。',duplicate_node_id:'节点 ID 重复，请修复后重试。',duplicate_edge_id:'连线 ID 重复，请修复后重试。',node_type:'仅支持 text、file、link 和 group 节点。',text_value:'文本须为字符串且不超过 100,000 字符。',
  unsupported_property:'此属性无法保留，请先在副本中明确处理。',unresolved_file_node:'暂不支持文件节点，请另存受支持的副本。',unsupported_link_node:'暂不支持链接节点，请另存受支持的副本。',integer_geometry:'位置和尺寸须为整数，不会自动取整。',coordinate_limit:'坐标须在 ±1,000,000 像素内。',dimension_limit:'文本、文件及链接宽 180–640、高 80–8,000；分组宽 120–8,000、高 100–8,000 像素。',
  preset_color:'预设色无法精确保留，请移除或改为受支持的十六进制色。',unsupported_color:'颜色不在本应用的五色调色板中，请在副本中处理。',group_background:'暂不支持分组背景，请在副本中处理。',stacking_order:'堆叠顺序无法保留，请先整理源文件的分组顺序。',label_value:'标签须为单行文本；分组最多 300、连线最多 80 字符。',edge_color:'暂不支持连线颜色，请在副本中处理。',edge_port:'连线端口须为 top、right、bottom 或 left。',edge_end:'连线端点须为 none 或 arrow。',missing_endpoint:'连线端点不存在，请修复源文件。',nontext_endpoint:'连线两端须为文本、文件或链接节点；暂不支持分组端点。',self_edge:'暂不支持自连接，请在副本中处理。',
  reference_value:'文件路径或链接地址必须非空、不含控制字符且不超过 8192 字符。',subpath_value:'文件子路径必须以 # 开头。',missing_parent:'目标画布已不存在，请返回后重新预览。',result_capacity:'导入后节点或连线将超过 10,000 条，请缩小文件。',group_capacity:'目标分组数量已达上限，请缩小文件。',result_size:'合并后的资料超过 6 MiB，请缩小文件。',envelope_size:'保存请求超过 7 MiB，请缩小文件。',allocation_exhausted:'无法安全分配 ID，请关闭后重新预览。',additional_reservations:'草稿 ID 无法安全预留，请检查草稿后重试。'
 };
 return names[diagnostic.code]||(diagnostic.code.startsWith('state_')?'当前资料结构不符合导入要求，请先核查云端资料。':'无法安全生成导入计划，请检查文件或重新预览。')
}
function canvasImportSummary(modal,plan){
 const counts=plan?.counts?.source;if(!counts)return;
 const remapped=plan.idMap?[...plan.idMap.nodes,...plan.idMap.edges].filter(row=>row.sourceId!==row.targetId).length:0;
 modal.body.append(el('p','canvas-import-counts',`文本 ${counts.text} · 文件 ${counts.file} · 链接 ${counts.link} · 分组 ${counts.group} · 连线 ${counts.edges}`));
 if(counts.file)modal.body.append(el('p','hint','文件节点仅保存路径引用，不会读取或上传本地文件。'));
 if(counts.link)modal.body.append(el('p','hint','链接按原文保存，不自动加载网页；仅 HTTP/HTTPS 地址提供打开入口。'));
 if(plan.ok)modal.body.append(el('p','hint',`ID 重映射 ${remapped} 项`));
 if(plan.blockerCount){modal.body.append(el('p','canvas-import-error',`整份文件未导入：${plan.blockerCount} 项需要处理`));const list=el('ul','canvas-import-blockers');for(const diagnostic of plan.blockers.slice(0,12))list.append(el('li','',diagnostic.path+'：'+canvasImportBlocker(diagnostic)));if(plan.blockerCount>12)list.append(el('li','',`另有 ${plan.blockerCount-12} 项，请修正后重新预览。`));modal.body.append(list)}
}
function canvasImportPaint(modal){
 if(!canvasImportVisible(modal))return;
 const attempt=canvasImportAttempt,plan=attempt?.plan||modal.preview,working=attempt&&['saving','checking'].includes(attempt.status),ready=canvasImportReady(modal),supported=canvasImportSupported();
 modal.body.replaceChildren();modal.actions.replaceChildren();modal.input.disabled=Boolean(attempt)||working||busy||!supported;modal.input.dataset.uiDisabled=String(Boolean(attempt)||working||!supported);
 const destination=attempt?.destination||modal.destination;
 modal.body.append(el('p','canvas-import-destination','目标：'+destination));
 if(attempt?.filename||modal.source?.name)modal.body.append(el('p','canvas-import-filename',attempt?.filename||modal.source.name));
 canvasImportSummary(modal,plan||attempt?.summary);
 const add=(text,fn,disabled=false,primary=false)=>modal.actions.append(canvasImportButton(text,fn,disabled,primary));
 if(attempt){
  const messages={saving:'正在保存并核实…',checking:'正在只读核实…',uncertain:'保存结果未确认。请先读取云端，勿重复导入。',retry:'当前未见本批记录，版本仍未变化。可重新确认同一计划。',advanced:'当前未见本批记录，但版本已变化。请核查后决定是否重新预览。',review:'发现部分记录或内容冲突。请核查画布，不会再次提交此计划。',present:'已确认导入。'};
  modal.body.append(el('p',attempt.status==='present'?'canvas-import-status':'canvas-import-error',attempt.error||messages[attempt.status]));
  if(attempt.status==='present'){
   add('定位导入内容',()=>canvasImportLocate(modal,attempt),!ready);add('选择其他文件',()=>canvasImportReset(modal,attempt),!ready||!supported);
  }else if(!working){
   add('只读核实',()=>void canvasImportRecover(modal,attempt),!ready,true);
   if(attempt.status==='retry')add('确认同一计划',()=>canvasImportReconsider(modal,attempt),!ready||!supported||canvasParent!==attempt.parentId);
   if(attempt.status==='advanced')add('核查后重新预览',()=>canvasImportReview(modal,attempt,true),!ready||!supported||canvasParent!==attempt.parentId);
   if(attempt.status==='review'||attempt.status==='uncertain'&&attempt.checked)add('人工核查后结束',()=>canvasImportReview(modal,attempt,false),!ready);
   if(canvasParent!==attempt.parentId&&(!attempt.parentId||state.topics.some(topic=>topic.id===attempt.parentId)))add('返回目标画布',()=>{if(!canvasImportVisible(modal)||!canvasImportAttemptCurrent(attempt)||!canvasImportReady(modal))return;canvasImportDismiss();canvasOpen(attempt.parentId);canvasOpenImport()});
  }
  if(attempt.status!=='present')modal.body.append(el('p','hint','刷新会清除本批核实记录。'));
 }else{
  if(modal.status==='reading')modal.body.append(el('p','canvas-import-status','正在读取文件…'));
  else if(modal.error)modal.body.append(el('p','canvas-import-error',modal.error));
  else if(plan?.ok&&!plan.hasAdditions)modal.body.append(el('p','hint','文件为空，无需保存。'));
  else if(!plan)modal.body.append(el('p','hint','文本、分组与普通连线 · 最多 6 MiB'));
  if(modal.status==='stale'&&modal.source)add('重新预览',()=>canvasImportPreview(modal,modal.source),!ready||!supported,true);
  else if(plan?.ok&&plan.hasAdditions)add('导入当前画布',()=>void canvasImportApply(modal),!ready||!supported||modal.status!=='preview',true);
 }
 if(!supported)modal.body.append(el('p','canvas-import-error','云端未确认支持导入；请重新连接后再试。'));
 if(!ready&&!busy)modal.body.append(el('p','hint','请先结束画布手势、连接或编辑，再继续。'));
}
function canvasOpenImport(){
 canvasImportSyncMemory();if(canvasImportModal){canvasImportModal.dialog.focus();return}
 if(!canvasImportAttempt&&!canvasImportSupported()){notify('云端未确认支持 Canvas 导入，请重新连接后再试',true);return}
 if(!canvasImportReady()){notify('请先结束画布手势、连接或编辑，并关闭其他窗口',true);return}
 const dialog=$('#editor'),modal={dialog,owner:sessionUser.id,epoch:sessionEpoch,parentId:canvasParent,destination:canvasAncestors(canvasParent).map(topic=>topic.title).join(' / ')||'根画布',source:null,sourceToken:null,preview:null,status:'choose',reader:null,error:''};
 openEditor('导入 Canvas',null);dialog.dataset.surface='canvas-import';$('#saveEditor').hidden=true;$('#cancelEditor').textContent='关闭';
 modal.input=el('input');modal.input.type='file';modal.input.accept='.canvas';modal.input.setAttribute('aria-label','选择 Canvas 文件');
 const label=el('label','wide canvas-import-picker','文件');label.append(modal.input);modal.body=el('div','wide canvas-import-body');modal.body.setAttribute('aria-live','polite');modal.actions=el('div','wide canvas-import-actions');$('#fields').append(label,modal.body,modal.actions);
 modal.input.onchange=()=>{const file=modal.input.files?.[0];modal.input.value='';if(file)canvasImportRead(modal,file)};
 modal.onclose=()=>{if(canvasImportModal===modal&&!dialog.open)canvasImportDismiss(false)};dialog.addEventListener('close',modal.onclose);canvasImportModal=modal;canvasImportPaint(modal);modal.input.focus()
}
function canvasImportRead(modal,file){
 if(!canvasImportVisible(modal)||canvasImportAttempt||!canvasImportReady(modal)||!canvasImportSupported())return;
 canvasImportStopRead(modal);if(modal.source)modal.source.text=null;modal.source=null;modal.preview=null;modal.base=null;modal.error='';
 if(!/\.canvas$/i.test(file.name)||file.size>canvasImportMaxBytes){modal.status='error';modal.error='请选择不超过 6 MiB 的 .canvas 文件。';canvasImportPaint(modal);return}
 const token={},source={name:file.name,size:file.size,lastModified:file.lastModified,text:null,token},reader=new FileReader();modal.sourceToken=token;modal.readRevision=revision;modal.reader=reader;modal.status='reading';canvasImportPaint(modal);
 const current=()=>canvasImportVisible(modal)&&modal.reader===reader&&modal.sourceToken===token&&!canvasImportAttempt;
 reader.onload=()=>{if(!current())return;modal.reader=null;if(revision!==modal.readRevision){modal.status='error';modal.error='资料已变化，请重新选择文件。';canvasImportPaint(modal);return}try{if(!(reader.result instanceof ArrayBuffer)||reader.result.byteLength>canvasImportMaxBytes)throw Error();source.text=new TextDecoder('utf-8',{fatal:true}).decode(reader.result);modal.source=source;canvasImportPreview(modal,source)}catch{modal.status='error';modal.error='无法读取 UTF-8 JSON，请检查文件后重新选择。';canvasImportPaint(modal)}};
 reader.onerror=()=>{if(!current())return;modal.reader=null;modal.status='error';modal.error='文件读取失败，请重新选择。';canvasImportPaint(modal)};
 reader.onabort=()=>{if(!current())return;modal.reader=null;modal.status='choose';canvasImportPaint(modal)};
 try{reader.readAsArrayBuffer(file)}catch{if(current()){modal.reader=null;modal.status='error';modal.error='无法读取文件，请重新选择。';canvasImportPaint(modal)}}
}
function canvasImportPreview(modal,source){
 if(!canvasImportVisible(modal)||canvasImportAttempt||modal.source!==source||modal.sourceToken!==source.token)return;
 if(!canvasImportReady(modal)||!canvasImportSupported()){modal.status='stale';modal.error='画布或服务状态正在变化，请稍后重新预览。';canvasImportPaint(modal);return}
 modal.preview=null;modal.error='';
 try{
  const base=clone(state),expectedRevision=revision,plan=createKnowHowCanvasImportPlanner().planImport(source.text,base,modal.parentId,{allocationPrefix:'canvas-import',allocationSeed:uid(),expectedRevision,additionalReservedIds:[...canvasDrafts.keys()]});
  if(!canvasImportVisible(modal)||modal.source!==source||revision!==expectedRevision)return;
  modal.base=base;modal.preview=plan;modal.status=plan.ok?'preview':'blocked';canvasImportPaint(modal)
 }catch{modal.status='error';modal.error='无法生成安全的导入计划，请检查文件后重新选择。';canvasImportPaint(modal)}
}
function canvasImportPlanCurrent(modal,plan,base){
 if(!canvasImportVisible(modal)||!canvasImportReady(modal)||!canvasImportSupported()||!plan?.ok||!plan.hasAdditions||canvasParent!==plan.parentId||revision!==plan.expectedRevision||!canvasImportSame(state,base))return false;
 return !canvasImportDraftCollision(plan)
}
function canvasImportDraftCollision(plan){const ids=new Set([...plan.allocatedIds.topics,...plan.allocatedIds.groups,...plan.allocatedIds.edges]);return [...canvasDrafts.keys()].some(id=>ids.has(id))}
async function canvasImportApply(modal){
 if(canvasImportAttempt||!modal.source||modal.sourceToken!==modal.source.token||modal.status!=='preview')return;
 const plan=modal.preview;if(!canvasImportPlanCurrent(modal,plan,modal.base)){if(canvasImportVisible(modal)){modal.status='stale';modal.error='画布、版本或草稿已变化，请重新预览。';canvasImportPaint(modal)}return}
 const attempt={owner:modal.owner,epoch:modal.epoch,parentId:modal.parentId,destination:modal.destination,expectedRevision:plan.expectedRevision,source:modal.source,sourceToken:modal.source.token,filename:modal.source.name,plan,base:modal.base,status:'saving',error:'',ids:[...plan.allocatedIds.topics,...plan.allocatedIds.groups],summary:{ok:true,counts:plan.counts,idMap:plan.idMap}};
 canvasImportAttempt=attempt;await canvasImportSubmit(modal,attempt)
}
async function canvasImportSubmit(modal,attempt){
 if(!canvasImportAttemptCurrent(attempt))return;
 if(!canvasImportPlanCurrent(modal,attempt.plan,attempt.base)||attempt.sourceToken!==attempt.source?.token){attempt.status='uncertain';attempt.error='上下文已变化，请先只读核实。';canvasImportPaintAttempt(attempt);return}
 attempt.status='saving';attempt.error='';canvasImportPaint(modal);
 // Exactly one CAS/Undo operation per explicit confirmation. false may mean
 // the PUT committed but its readback failed; never remap or retry here.
 let ok=false;try{ok=await mutate(attempt.plan.candidate,'Canvas 已导入')}catch{/* The outcome remains uncertain, including unexpected save/readback errors. */}
 if(!canvasImportAttemptCurrent(attempt))return;
 if(ok)canvasImportPresent(attempt);else{attempt.status='uncertain';attempt.error='';}
 canvasImportPaintAttempt(attempt)
}
function canvasImportPresent(attempt){attempt.status='present';attempt.error='';attempt.source=null;attempt.sourceToken=null;attempt.base=null;attempt.plan=null;const modal=canvasImportModal;if(modal){modal.source=null;modal.sourceToken=null;modal.preview=null;modal.base=null}}
function canvasImportPresence(attempt,workspace){
 const byId=new Map();for(const key of ['topics','canvasGroups','edges'])for(const record of workspace[key]||[]){if(!byId.has(record.id))byId.set(record.id,[]);byId.get(record.id).push({key,record})}
 let matching=0,present=0,total=0;
 for(const key of ['topics','canvasGroups','edges'])for(const record of attempt.plan.added[key]){total++;const found=byId.get(record.id)||[];if(found.length)present++;if(found.length===1&&found[0].key===key&&canvasImportSame(record,found[0].record))matching++}
 return {total,matching,present}
}
async function canvasImportRecover(modal,attempt){
 if(!canvasImportVisible(modal)||!canvasImportAttemptCurrent(attempt)||!attempt.plan||!canvasImportReady(modal)||['saving','checking'].includes(attempt.status))return;
 const token={},runtime=canvasRuntime,navigation=canvasNoteNavigation;attempt.checkToken=token;attempt.checked=true;attempt.status='checking';attempt.error='';canvasImportPaint(modal);
 const current=()=>canvasImportVisible(modal)&&canvasImportAttemptCurrent(attempt)&&attempt.checkToken===token&&canvasRuntime===runtime&&canvasNoteNavigation===navigation;
 try{
  const latest=await api('/api/state',{method:'GET',cache:'no-store'});if(!current()){if(canvasImportAttemptCurrent(attempt)&&attempt.checkToken===token)attempt.status='uncertain';return}
  if(!canvasImportReady(modal))throw Error('画布正在变化，请稍后再次只读核实。');
  if(!workspaceResponseCanAdvance(latest))throw Error('资料已再次变化，请重新读取核实。');
  const presence=canvasImportPresence(attempt,latest.state);
  // Install only this fresh GET; never install the attempted candidate here.
  state=latest.state;revision=latest.revision;
  if(presence.matching===presence.total)canvasImportPresent(attempt);
  else if(presence.present){attempt.status='review';attempt.error=`发现 ${presence.present}/${presence.total} 项记录，部分缺失或内容不符。请核查画布。`}
  else if(latest.revision===attempt.expectedRevision&&canvasImportSame(latest.state,attempt.base)){attempt.status=canvasImportDraftCollision(attempt.plan)?'review':'retry';attempt.error=attempt.status==='review'?'本批 ID 已被本地草稿占用。请核查草稿后结束此批核实。':''}
  else if(latest.revision>attempt.expectedRevision){attempt.status='advanced';attempt.error=''}
  else{attempt.status='review';attempt.error='云端版本与原计划不一致，请人工核查。'}
  render()
 }catch(error){if(current()){attempt.status='uncertain';attempt.error=error.message||'核实失败，请稍后再次读取。'}}
 finally{if(canvasImportAttemptCurrent(attempt)&&attempt.checkToken===token){attempt.checkToken=null;if(attempt.status==='checking')attempt.status='uncertain';canvasImportPaintAttempt(attempt)}}
}
function canvasImportReconsider(modal,attempt){
 if(!canvasImportAttemptCurrent(attempt)||attempt.status!=='retry')return;
 if(!canvasImportPlanCurrent(modal,attempt.plan,attempt.base)){attempt.status='uncertain';attempt.error='资料或草稿已变化，请先再次只读核实。';canvasImportPaintAttempt(attempt);return}
 if(!confirm('以原 ID 和原计划再次提交？若期间资料变化，保存会被拒绝。'))return;
 if(!canvasImportAttemptCurrent(attempt)||attempt.status!=='retry'||!canvasImportPlanCurrent(modal,attempt.plan,attempt.base))return;
 void canvasImportSubmit(modal,attempt)
}
function canvasImportReview(modal,attempt,repreview){
 if(!canvasImportVisible(modal)||!canvasImportAttemptCurrent(attempt)||!canvasImportReady(modal)||(repreview?!canvasImportSupported()||attempt.status!=='advanced':attempt.status!=='review'&&!(attempt.status==='uncertain'&&attempt.checked)))return;
 if(!confirm(repreview?'此前保存仍无法确认。确认已核查画布，并重新预览？新计划可能造成重复。':'确认已人工核查并结束此批核实？此前保存仍无法确认，刷新后也没有防重复记录。'))return;
 if(!canvasImportVisible(modal)||!canvasImportAttemptCurrent(attempt)||!canvasImportReady(modal))return;
 const source=attempt.source;canvasImportAttempt=null;modal.source=null;modal.sourceToken=null;modal.preview=null;modal.base=null;modal.status='choose';modal.error='';
 if(repreview&&source&&canvasParent===attempt.parentId){modal.source=source;modal.sourceToken=source.token;canvasImportPreview(modal,source)}else canvasImportPaint(modal)
}
function canvasImportReset(modal,attempt){if(!canvasImportVisible(modal)||!canvasImportAttemptCurrent(attempt)||attempt.status!=='present'||!canvasImportReady(modal)||!canvasImportSupported())return;canvasImportAttempt=null;modal.status='choose';modal.error='';canvasImportPaint(modal);modal.input.focus()}
function canvasImportLocate(modal,attempt){
 if(!canvasImportVisible(modal)||!canvasImportAttemptCurrent(attempt)||attempt.status!=='present'||!canvasImportReady(modal))return;
 const ids=attempt.ids,parentId=attempt.parentId;canvasImportDismiss();if(canvasParent!==parentId)canvasOpen(parentId);if(!canvasRuntime?.locateImported?.(ids))notify('导入内容当前不可定位，请在目标画布查看',true)
}

// Standalone Markdown remains in state.notes. Canvas records contain only its ID.
const canvasNoteLinkAttempts=new Map();
let canvasInsertNoteDialog=null,canvasNoteDialog=null,canvasNoteReturn=null,canvasNoteNavigation=0,canvasNoteNavigationKey='',canvasNoteRequest=0;
function canvasNoteContextCurrent(context){return Boolean(context)&&!sessionExpired&&context.owner===sessionUser?.id&&context.epoch===sessionEpoch}
function canvasNoteTrackNavigation(){
 if(canvasInsertNoteDialog&&!canvasInsertNoteDialog.current())canvasInsertNoteDialog.close();
 const key=JSON.stringify([view,canvasParent,activeNoteId]);if(key!==canvasNoteNavigationKey){canvasNoteNavigationKey=key;canvasNoteNavigation++}
 for(const [id,attempt]of canvasNoteLinkAttempts)if(!canvasNoteContextCurrent(attempt))canvasNoteLinkAttempts.delete(id);
 if(canvasNoteReturn&&!canvasNoteContextCurrent(canvasNoteReturn))canvasNoteReturn=null;
 if(canvasNoteDialog&&(!canvasNoteContextCurrent(canvasNoteDialog.attempt)||view!=='map'||canvasParent!==canvasNoteDialog.parentId))canvasCloseNoteDialog();
}
function canvasNoteReference(topic){return topic&&!topic.canvasSourceKind&&typeof topic.canvasNoteId==='string'?topic.canvasNoteId:''}
function canvasLinkedNote(topic){const id=canvasNoteReference(topic);return id?(state?.notes||[]).find(note=>note.id===id):null}
function canvasNoteExcerpt(note){return String(note?.body||'').split('\n').map(notePlain).filter(Boolean).join(' ').slice(0,140)}
function canvasNoteReturnCurrent(){return canvasNoteContextCurrent(canvasNoteReturn)}
function workspaceResponseCanAdvance(result){return Boolean(result?.state&&['items','topics','edges','collections','subscriptions','runs'].every(key=>Array.isArray(result.state[key]))&&(result.state.notes===undefined||Array.isArray(result.state.notes))&&(result.state.canvasGroups==null||Array.isArray(result.state.canvasGroups))&&Number.isSafeInteger(result.revision)&&result.revision>=0&&Number.isSafeInteger(revision)&&result.revision>=revision&&(result.revision!==revision||JSON.stringify(result.state)===JSON.stringify(state)))}
function canvasNoteStateResponse(result){return workspaceResponseCanAdvance(result)}
async function canvasOpenLinkedNote(topic){
 if(!canvasActionReady()||[...canvasDrafts.values()].some(draft=>draft.saving)){notify('请等当前保存结束后再打开笔记',true);return}
 const live=state.topics.find(item=>item.id===topic.id),noteId=canvasNoteReference(live);if(!noteId||!canvasLinkedNote(live)){notify('笔记已删除或不可用，请重新关联',true);return}
 const context={owner:sessionUser?.id,epoch:sessionEpoch,parentId:canvasParent,navigation:canvasNoteNavigation,runtime:canvasRuntime,request:++canvasNoteRequest};
 const current=()=>canvasNoteContextCurrent(context)&&context.request===canvasNoteRequest&&context.navigation===canvasNoteNavigation&&view==='map'&&canvasParent===context.parentId&&canvasRuntime===context.runtime;
 if(!await flushNote()||!current())return;
 if(busy||[...canvasDrafts.values()].some(draft=>draft.saving))return;
 lock(true);
 try{
  const fresh=await api('/api/state',{method:'GET',cache:'no-store'});if(!current())return;if(!canvasNoteStateResponse(fresh))throw Error('无法核对笔记，请重试');
  state=fresh.state;revision=fresh.revision;
  const target=state.topics.find(item=>item.id===topic.id),note=(state.notes||[]).find(item=>item.id===noteId);
  if(!target||canvasNoteReference(target)!==noteId||(target.parentId||'')!==context.parentId||!note){render();notify('节点关联已变化或笔记已删除，请重新选择',true);return}
  if(noteDraft?.dirty||noteDraft?.error||noteSaving){notify('当前笔记仍有未保存内容，请先处理',true);return}
  canvasNoteReturn={owner:context.owner,epoch:context.epoch,parentId:context.parentId,viewport:{...canvasViewport},selection:[...canvasSelection],selected:canvasSelected,forward:[...canvasForward],focus:canvasInputFocus?{...canvasInputFocus}:null};
  // Navigation never saves/discards a canvas draft. Its explicit-save UI owns it.
  canvasEditing='';canvasConnect=null;openNoteDraft(note);noteSource=false;view='notes';render();
 }catch(error){if(current())notify(error.message||'无法打开笔记',true)}finally{lock(false)}
}
async function canvasReturnFromNote(){
 const destination=canvasNoteReturn;if(!canvasNoteReturnCurrent()||view!=='notes'||busy)return;
 const navigation=canvasNoteNavigation,request=++canvasNoteRequest,draft=noteDraft;
 if(!await flushNote())return;
 if(!canvasNoteContextCurrent(destination)||canvasNoteReturn!==destination||request!==canvasNoteRequest||navigation!==canvasNoteNavigation||view!=='notes'||noteDraft!==draft)return;
 const validParent=!destination.parentId||state.topics.some(topic=>topic.id===destination.parentId),parentId=validParent?destination.parentId:'';
 const ids=new Set(state.topics.filter(topic=>(topic.parentId||'')===parentId).map(topic=>topic.id));
 canvasParent=parentId;canvasViewParent=parentId;canvasViewport=validParent?{...destination.viewport}:{x:40,y:20,zoom:.9};canvasViews.set(parentId,{...canvasViewport});
 canvasSelection=new Set(validParent?destination.selection.filter(id=>ids.has(id)):[]);canvasSelected=canvasSelection.has(destination.selected)?destination.selected:[...canvasSelection][0]||'';
 canvasForward=validParent?destination.forward.filter(id=>state.topics.some(topic=>topic.id===id)):[];canvasInputFocus=validParent?destination.focus:null;canvasEditing='';canvasConnect=null;canvasNoteReturn=null;view='map';render();
 if(!validParent)notify('原画布已移除，已返回全部节点',true);
}
function canvasCloseNoteDialog(){const modal=canvasNoteDialog;canvasNoteDialog=null;if(!modal)return;modal.dialog.close();modal.dialog.remove();if(modal.origin?.isConnected)modal.origin.focus?.({preventScroll:true})}
function canvasNoteDialogCurrent(modal){return canvasNoteDialog===modal&&modal.dialog.open&&canvasNoteContextCurrent(modal.attempt)&&view==='map'&&canvasParent===modal.parentId}
function canvasManageNote(topic,unlink=false){
 if(!canvasActionReady()||document.querySelector('dialog[open]'))return;
 const live=state.topics.find(item=>item.id===topic.id);if(!live||live.canvasSourceKind||(live.parentId||'')!==canvasParent)return;
 let attempt=canvasNoteLinkAttempts.get(live.id);
 if(!canvasNoteContextCurrent(attempt)||attempt.phase==='done'){attempt={owner:sessionUser?.id,epoch:sessionEpoch,topicId:live.id,parentId:canvasParent,baseId:canvasNoteReference(live),targetId:unlink?'':canvasNoteReference(live),phase:'choose',error:''};canvasNoteLinkAttempts.set(live.id,attempt)}
 else if(attempt.phase==='choose'&&unlink)attempt.targetId='';
 canvasCloseNoteDialog();const dialog=el('dialog','canvas-note-dialog');dialog.setAttribute('aria-label','关联 Markdown 笔记');
 const modal={dialog,attempt,parentId:canvasParent,origin:document.activeElement,query:''};canvasNoteDialog=modal;
 dialog.addEventListener('cancel',event=>{event.preventDefault();if(!['saving','checking'].includes(attempt.phase))canvasCloseNoteDialog()});document.body.append(dialog);dialog.showModal();canvasPaintNoteDialog(modal);
}
function canvasPaintNoteDialog(modal){
 if(!canvasNoteDialogCurrent(modal))return;
 const {attempt,dialog}=modal,working=['saving','checking'].includes(attempt.phase),choosing=attempt.phase==='choose',topic=state.topics.find(item=>item.id===attempt.topicId);
 const restoreFocus=dialog.contains(document.activeElement)||document.activeElement===document.body;
 dialog.replaceChildren();const head=el('div','modal-head');head.append(el('h2','','关联 Markdown 笔记'));const close=btn('×',canvasCloseNoteDialog,'icon-button');close.setAttribute('aria-label','关闭笔记关联');close.disabled=working;close.dataset.uiDisabled=String(working);head.append(close);dialog.append(head);
 dialog.append(el('p','canvas-note-destination',topic?.title||'节点已移除'));
 if(choosing){
  const search=el('input','canvas-note-search');search.type='search';search.placeholder='搜索笔记';search.setAttribute('aria-label','搜索 Markdown 笔记');search.value=modal.query;
  const list=el('select','canvas-note-picker'),preview=el('p','canvas-note-excerpt');list.size=8;list.setAttribute('aria-label','选择已保存的 Markdown 笔记');
  const draw=()=>{list.replaceChildren();list.add(new Option('不关联笔记',''));const terms=searchTerms(modal.query);for(const note of [...(state.notes||[])].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))))if(note.id===attempt.targetId||matchesSearchTerms(terms,noteTitle(note.body),note.body))list.add(new Option(noteTitle(note.body)+' · '+String(note.updatedAt).slice(0,10),note.id));const target=(state.notes||[]).find(note=>note.id===attempt.targetId);if(attempt.targetId&&!target){const missing=new Option('笔记已删除或不可用',attempt.targetId);missing.disabled=true;list.add(missing)}list.value=attempt.targetId;highlightSearch(preview,searchHitSnippet(terms,target?.body)||canvasNoteExcerpt(target),terms);preview.hidden=!preview.textContent;submit.disabled=Boolean(attempt.targetId&&!target);submit.dataset.uiDisabled=String(submit.disabled)};
  search.oninput=()=>{modal.query=search.value;draw()};list.onchange=()=>{attempt.targetId=list.value;attempt.error='';draw()};dialog.append(search,list,preview);
  const submit=btn('保存关联',()=>void canvasSubmitNoteLink(modal),'primary');dialog.append(submit);draw();
  if(!(state.notes||[]).length)dialog.append(el('p','hint','请先在笔记页面创建并保存一篇笔记。'));
 }else{
  const target=(state.notes||[]).find(note=>note.id===attempt.targetId);dialog.append(el('p','canvas-note-intent',attempt.targetId?'关联到：'+(target?noteTitle(target.body):'笔记已不可用'):'解除笔记关联'));
  const text={saving:'正在保存关联…',checking:'正在核对云端…',uncertain:'保存结果待核实',retry:'当前关联未改变，可重试',conflict:'关联已有变化，请重新选择',done:attempt.targetId?'笔记已关联':'已解除关联'}[attempt.phase],status=el('p','canvas-note-status',attempt.error||text);status.setAttribute('role','status');dialog.append(status);
  const actions=el('div','canvas-note-actions');
  if(attempt.phase==='uncertain')actions.append(btn('核对云端',()=>void canvasVerifyNoteLink(modal),'primary'));
  if(attempt.phase==='retry')actions.append(btn('重试同一关联',()=>void canvasSubmitNoteLink(modal),'primary'));
  if(['retry','conflict'].includes(attempt.phase)&&topic&&!topic.canvasSourceKind&&(topic.parentId||'')===canvasParent)actions.append(btn('重新选择',()=>{if(!canvasNoteDialogCurrent(modal)||busy)return;attempt.baseId=canvasNoteReference(topic);attempt.parentId=canvasParent;attempt.phase='choose';attempt.error='';canvasPaintNoteDialog(modal)},'outline'));
  if(attempt.phase==='done')actions.append(btn('完成',canvasCloseNoteDialog,'primary'));
  dialog.append(actions);
 }
 if(choosing&&attempt.error){const error=el('p','canvas-note-status',attempt.error);error.setAttribute('role','alert');dialog.append(error)}
 if(restoreFocus)(dialog.querySelector('input[type=search],.canvas-note-actions button:not(:disabled),button:not(:disabled)')||dialog).focus?.({preventScroll:true});
}
async function canvasSubmitNoteLink(modal){
 if(!canvasNoteDialogCurrent(modal)||busy||!['choose','retry'].includes(modal.attempt.phase))return;
 const attempt=modal.attempt,topic=state.topics.find(item=>item.id===attempt.topicId);
 if(!topic||topic.canvasSourceKind||(topic.parentId||'')!==attempt.parentId){attempt.phase='conflict';attempt.error='节点已变化，请重新打开';canvasPaintNoteDialog(modal);return}
 if(canvasNoteReference(topic)!==attempt.baseId){attempt.phase='conflict';attempt.error='关联已有更新，请核对后重新选择';canvasPaintNoteDialog(modal);return}
 if(attempt.targetId&&!(state.notes||[]).some(note=>note.id===attempt.targetId)){attempt.error='笔记已删除，请重新选择';canvasPaintNoteDialog(modal);return}
 if(canvasNoteReference(topic)===attempt.targetId){attempt.phase='done';attempt.error='';canvasPaintNoteDialog(modal);return}
 const next=clone(state),saved=next.topics.find(item=>item.id===attempt.topicId);if(attempt.targetId)saved.canvasNoteId=attempt.targetId;else delete saved.canvasNoteId;
 attempt.phase='saving';attempt.error='';canvasPaintNoteDialog(modal);
 let ok=false;try{ok=await mutate(next,attempt.targetId?'笔记已关联':'已解除关联',{renderResult:false})}catch{/* Preserve the same intent until its result is read back. */}
 if(!canvasNoteContextCurrent(attempt)||canvasNoteLinkAttempts.get(attempt.topicId)!==attempt)return;
 attempt.phase=ok?'done':'uncertain';attempt.error='';if(canvasNoteDialogCurrent(modal)){render();canvasPaintNoteDialog(modal)}
}
async function canvasVerifyNoteLink(modal){
 if(!canvasNoteDialogCurrent(modal)||busy||modal.attempt.phase!=='uncertain')return;
 const attempt=modal.attempt,navigation=canvasNoteNavigation,runtime=canvasRuntime;attempt.phase='checking';attempt.error='';canvasPaintNoteDialog(modal);lock(true);
 try{
  const fresh=await api('/api/state',{method:'GET',cache:'no-store'});if(!canvasNoteContextCurrent(attempt)||canvasNoteLinkAttempts.get(attempt.topicId)!==attempt)return;
  if(!canvasNoteDialogCurrent(modal)||navigation!==canvasNoteNavigation||runtime!==canvasRuntime){attempt.phase='uncertain';return}
  if(!canvasNoteStateResponse(fresh))throw Error('无法核对云端，请重试');state=fresh.state;revision=fresh.revision;
  const topic=state.topics.find(item=>item.id===attempt.topicId);
  if(!topic||topic.canvasSourceKind||(topic.parentId||'')!==attempt.parentId){attempt.phase='conflict';attempt.error='节点已移除或移出当前画布'}
  else if(canvasNoteReference(topic)===attempt.targetId){attempt.phase='done';attempt.error=attempt.targetId&&!canvasLinkedNote(topic)?'关联已保存，但笔记已删除':''}
  else if(canvasNoteReference(topic)===attempt.baseId&&(!attempt.targetId||(state.notes||[]).some(note=>note.id===attempt.targetId))){attempt.phase='retry';attempt.error=''}
  else{attempt.phase='conflict';attempt.error='云端关联或目标笔记已变化'}
  render();
 }catch(error){if(canvasNoteContextCurrent(attempt)){attempt.phase='uncertain';attempt.error=error.message||'无法核对云端，请重试'}}finally{lock(false);canvasPaintNoteDialog(modal)}
}
function canvasAppendNoteMenu(menu,topic){
 if(topic.canvasSourceKind)return;
 const linked=canvasNoteReference(topic),pending=canvasNoteLinkAttempts.get(topic.id);
 menu.append(el('div','canvas-menu-sep'));
 if(linked)menu.append(canvasMenuItem('打开 Markdown 笔记',()=>void canvasOpenLinkedNote(topic),'','▤'));
 menu.append(canvasMenuItem(pending&&['uncertain','retry','conflict'].includes(pending.phase)?'处理笔记关联…':linked?'更换关联笔记…':'关联 Markdown 笔记…',()=>canvasManageNote(topic),'','↗'));
 if(linked)menu.append(canvasMenuItem('解除笔记关联…',()=>canvasManageNote(topic,true),'','−'));
}
function canvasMarkdownPreview(body){
 const box=el('div','canvas-markdown-preview');box.tabIndex=0;box.setAttribute('aria-label','Markdown 内容');
 for(const block of noteBlocks(String(body||'')))box.append(noteBlockView(block,-1));
 for(const input of box.querySelectorAll('input,button,select,textarea')){input.disabled=true;input.tabIndex=-1;input.onclick=input.onchange=input.oninput=null}
 box.onpointerdown=event=>event.stopPropagation();box.onkeydown=event=>event.stopPropagation();
 return box
}
function canvasInsertExistingNote(coords=null){
 if(!canvasActionReady())return;canvasInsertNoteDialog?.close();const owner=sessionUser?.id,epoch=sessionEpoch,parentId=canvasParent,navigation=canvasNoteNavigation,runtime=canvasRuntime;
 const current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired&&view==='map'&&canvasParent===parentId&&canvasNoteNavigation===navigation&&canvasRuntime===runtime;
 const dialog=el('dialog','canvas-note-dialog'),title=el('h3','','插入已有笔记'),search=el('input','canvas-note-search'),list=el('select','canvas-note-picker'),preview=el('p','canvas-note-excerpt'),actions=el('div','canvas-note-actions');search.type='search';search.placeholder='搜索笔记';search.setAttribute('aria-label','搜索笔记');list.size=8;list.setAttribute('aria-label','选择已有笔记');
 const close=()=>{if(canvasInsertNoteDialog?.dialog===dialog)canvasInsertNoteDialog=null;dialog.close();dialog.remove()};canvasInsertNoteDialog={dialog,current,close};dialog.addEventListener('cancel',event=>{event.preventDefault();close()});
 const insert=btn('插入',()=>{if(!current()||busy)return;const note=(state.notes||[]).find(item=>item.id===list.value);if(!note)return;const point=coords&&Number.isFinite(coords.x)&&Number.isFinite(coords.y)?coords:null;close();canvasCreateDraft('note',point,parentId,{preserveViewport:true,noteId:note.id})},'primary');
 const updatePreview=()=>{const note=(state.notes||[]).find(item=>item.id===list.value),terms=searchTerms(search.value),hit=searchHitSnippet(terms,note?.body);highlightSearch(preview,hit,terms);preview.hidden=!hit};
 const draw=()=>{const chosen=list.value;list.replaceChildren();const terms=searchTerms(search.value);for(const note of state.notes||[])if(matchesSearchTerms(terms,noteTitle(note.body),note.body))list.add(new Option(noteTitle(note.body),note.id));if([...list.options].some(option=>option.value===chosen))list.value=chosen;insert.disabled=!list.value;insert.dataset.uiDisabled=String(insert.disabled);updatePreview()};search.oninput=draw;list.onchange=()=>{insert.disabled=!list.value};draw();actions.append(btn('取消',close,'outline'),insert);dialog.append(title,search,list,preview,actions);document.body.append(dialog);dialog.showModal();search.focus()
}
function canvasNotePreview(topic){
 const note=canvasLinkedNote(topic),box=el('section','canvas-note-reference');box.setAttribute('aria-label','关联的 Markdown 笔记');
 box.append(el('span','canvas-note-name',note?noteTitle(note.body):'笔记已删除或不可用'));
 if(note)box.append(canvasMarkdownPreview(note.body));
 const open=btn(note?'打开笔记':'重新关联',event=>{event.stopPropagation();if(note)void canvasOpenLinkedNote(topic);else canvasManageNote(topic)},'text-btn canvas-note-open');open.tabIndex=-1;box.append(open);return box;
}
function canvasConfirmExport(topics,{parentIds=[canvasParent],format='canvas'}={}){
 const ids=new Set(topics.map(topic=>topic.id)),parents=new Set(parentIds);
 const drafts=canvasPendingDrafts().filter(([id,draft])=>ids.has(id)||draft.isNew&&parents.has(draft.parentId||'')),omitted=[];
 if(drafts.length)omitted.push(drafts.length+' 份草稿中的修改');
 if(topics.some(topic=>canvasNoteReference(topic)))omitted.push('关联笔记正文');
 if(format==='canvas'&&topics.some(topic=>canvasSourceReference(topic)&&(topic.note||topic.question||topic.field)))omitted.push('文件和链接节点的本地备注');
 if(format==='canvas'&&topics.some(topic=>!canvasSourceText(topic)&&['rectangle','ellipse','diamond'].includes(topic.canvasShape)))omitted.push('图形外观与组合关系');
 return !omitted.length||confirm('本次导出不包含'+omitted.join('、')+'。继续？')
}
function canvasActionReady(){return Boolean(state)&&!busy&&!sessionExpired&&(!canvasRuntime||canvasRuntime.ready())}
function canvasSourceReference(topic){return ['json-canvas-file','json-canvas-link'].includes(topic?.canvasSourceKind)}
function canvasSourceText(topic){return topic?.canvasSourceKind==='json-canvas-text'}
function canvasSourceGroup(group){return group?.canvasSourceKind==='json-canvas-group'}
function canvasSourceEdge(edge){return edge?.canvasSourceKind==='json-canvas-edge'}
function canvasHasLabel(record){return Object.prototype.hasOwnProperty.call(record,'canvasLabel')}
function canvasRawLabel(record){return canvasHasLabel(record)?record.canvasLabel:''}
function canvasEdgeLabel(edge,relationOnly=false){return canvasSourceEdge(edge)?canvasRawLabel(edge):relationOnly?edge.relation:(edge.label||edge.relation||'')}
function canvasGroupLabel(group){return canvasSourceGroup(group)?canvasRawLabel(group):group.title+(canvasHasMembers(group)?' · '+group.memberIds.length:'')}
function canvasExportNodeContent(topic){
 if(topic.canvasSourceKind==='json-canvas-file')return {type:'file',file:topic.canvasFile,...(Object.hasOwn(topic,'canvasSubpath')?{subpath:topic.canvasSubpath}:{})};
 if(topic.canvasSourceKind==='json-canvas-link')return {type:'link',url:topic.canvasUrl};
 return {type:'text',text:canvasSourceText(topic)||topic.canvasText===true?topic.note:[topic.title,topic.field,topic.note].filter(Boolean).join('\n\n')};
}
function canvasReferencePreview(topic){
 const box=el('div','canvas-node-file-preview'),isFile=topic.canvasSourceKind==='json-canvas-file',value=isFile?topic.canvasFile+(topic.canvasSubpath||''):topic.canvasUrl;
 box.append(el('span','canvas-file-mark',isFile?'▤':'↗'),el('span','',value));
 if(isFile)box.append(el('small','','文件引用'));
 else {try{const url=new URL(topic.canvasUrl);if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password){const link=el('a','text-btn','打开链接');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';link.onpointerdown=link.onclick=event=>event.stopPropagation();box.append(link)}}catch{}}
 return box;
}
function canvasExportEdgePorts(edge){
 if(!canvasSourceEdge(edge))return {};
 const fields={};for(const key of ['fromSide','toSide','fromEnd','toEnd']){const field='canvas'+key[0].toUpperCase()+key.slice(1);if(Object.hasOwn(edge,field))fields[key]=edge[field]}return fields
}
function canvasEdgeMarkers(path,edge,markerId){
 const source=canvasSourceEdge(edge),start=source&&edge.canvasFromEnd==='arrow',end=!source||edge.canvasToEnd!=='none';
 if(start)path.setAttribute('marker-start',`url(#${markerId})`);else path.removeAttribute('marker-start');
 if(end)path.setAttribute('marker-end',`url(#${markerId})`);else path.removeAttribute('marker-end');
}
function canvasExportLabel(record,nativeLabel){return canvasSourceGroup(record)||canvasSourceEdge(record)?canvasHasLabel(record)?{label:record.canvasLabel}:{}:{label:nativeLabel}}
function canvasFixedHeight(topic){return Number.isInteger(topic?.canvasH)&&topic.canvasH>=(isCanvasShape(topic)?40:80)&&topic.canvasH<=8000?topic.canvasH:null}
// A present empty label and an absent label remain distinct in storage/export.
function canvasLabelField(record,maxLength){
 const wrapper=el('div','wide canvas-label-field'),toggle=el('label','canvas-label-toggle'),enabled=el('input'),input=el('input');
 enabled.type='checkbox';enabled.name='canvasLabelEnabled';enabled.checked=canvasHasLabel(record);input.name='canvasLabel';input.type='text';input.value=canvasRawLabel(record);input.maxLength=maxLength;input.setAttribute('aria-label','原始标签');
 const sync=()=>{input.disabled=!enabled.checked};enabled.onchange=sync;toggle.append(enabled,el('span','','设置标签'));wrapper.append(toggle,input);$('#fields').append(wrapper);sync();return {enabled,input}
}
const canvasEditFields=['title','note'];
const canvasKindOptions=[['topic','知识节点'],['note','笔记节点'],['canvas','画布节点'],['drawing','绘图节点'],['link','链接节点']];
function canvasTopicValues(topic){return {title:topic.title||'',note:topic.note||''}}
function canvasDraftContentChanged(draft){return Object.values(draft.reapply||{}).some(Boolean)||canvasEditFields.some(key=>draft[key]!==draft.base[key])}
function canvasDraftChanged(draft){return draft.saving||draft.needsRefresh||canvasDraftContentChanged(draft)}
function canvasDraftStatus(draft){return draft.checking?'核实中…':draft.saving?'保存中…':draft.needsRefresh?'待核实':draft.isNew?'新草稿':canvasDraftContentChanged(draft)?'未保存':'未修改'}
function canvasPendingDrafts(){return canvasMemoryOwner===(sessionUser?.id||'')?[...canvasDrafts].filter(([,draft])=>draft.isNew||canvasDraftChanged(draft)):[]}
// Edge labels use account-bound session drafts, never a second persistence path.
const canvasEdgeDrafts=new Map();let canvasEdgeDraftOwner='',canvasEdgeDraftEpoch=-1;
function canvasEdgeDraftContext(draft){return !sessionExpired&&draft?.owner===sessionUser?.id&&draft?.epoch===sessionEpoch&&canvasEdgeDrafts.get(draft.id)===draft}
function canvasEdgeIdentity(edge){return JSON.stringify([edge.id,edge.from,edge.to,Object.hasOwn(edge,'canvasSourceKind'),edge.canvasSourceKind,Object.hasOwn(edge,'relation'),edge.relation])}
function canvasEdgeLabelValue(edge){const key=canvasSourceEdge(edge)?'canvasLabel':'label';return {present:Object.hasOwn(edge,key),value:edge[key]}}
function canvasEdgeLabelSame(a,b){return a.present===b.present&&(!a.present||a.value===b.value)}
function canvasEdgeDraftValue(draft){if(draft.source&&!draft.present)return {present:false,value:undefined};return draft.value===draft.baseDisplayed&&draft.present===draft.base.present?{...draft.base}:{present:draft.source?draft.present:true,value:draft.value}}
function canvasEdgeDraftDirty(draft){return ['saving','checking','uncertain','conflict'].includes(draft.phase)||!canvasEdgeLabelSame(canvasEdgeDraftValue(draft),draft.base)}
function canvasEdgeDraftFor(edge){
 let draft=canvasEdgeDrafts.get(edge.id);if(canvasEdgeDraftContext(draft))return draft;
 const base=canvasEdgeLabelValue(edge),display=String(base.value??'').replace(/[\r\n]+/g,' ');
 draft={id:edge.id,owner:sessionUser?.id,epoch:sessionEpoch,identity:canvasEdgeIdentity(edge),source:canvasSourceEdge(edge),base,baseDisplayed:display,value:display,present:base.present,presenceTouched:false,phase:'edit',error:'',generation:0};canvasEdgeDrafts.set(edge.id,draft);return draft
}
function canvasSyncEdgeDraftMemory(){const owner=sessionUser?.id||'';if(canvasEdgeDraftOwner!==owner||canvasEdgeDraftEpoch!==sessionEpoch){canvasEdgeDrafts.clear();canvasReconnectDrafts.clear();canvasEdgeDraftOwner=owner;canvasEdgeDraftEpoch=sessionEpoch}}
const canvasReconnectDrafts=new Map();
function canvasReconnectContext(draft){return Boolean(draft&&!sessionExpired&&draft.owner===sessionUser?.id&&draft.epoch===sessionEpoch&&canvasReconnectDrafts.get(draft.id)===draft)}
function canvasReconnectPending(id){const draft=canvasReconnectDrafts.get(id);return canvasReconnectContext(draft)?draft:null}
function canvasHasUnsavedDrafts(){return canvasGeometryCurrent()&&Boolean(canvasGeometryFlight||canvasGeometryActive.length||canvasGeometryQueue.length)||[...canvasReconnectDrafts.values()].some(canvasReconnectContext)||[...canvasEdgeDrafts.values()].some(draft=>canvasEdgeDraftContext(draft)&&canvasEdgeDraftDirty(draft))||canvasMemoryOwner===(sessionUser?.id||'')&&[...canvasDrafts.values()].some(draft=>draft.isNew||canvasDraftChanged(draft))}
function canvasDraftFor(topic){let draft=canvasDrafts.get(topic.id);if(!draft||!draft.isNew&&!canvasDraftChanged(draft)){const values=canvasTopicValues(state?.topics.find(item=>item.id===topic.id)||topic);draft={...values,base:{...values},error:'',saving:false};canvasDrafts.set(topic.id,draft)}return draft}
async function canvasRefreshDraft(id,draft,current){
 const latest=await api('/api/state',{method:'GET',cache:'no-store'});if(!current())return false;
 if(!workspaceResponseCanAdvance(latest))throw Error('无法读取节点');
 state=latest.state;revision=latest.revision;draft.needsRefresh=false;const recovered=state.topics.find(item=>item.id===id);
 if(recovered&&draft.isNew&&draft.attemptedNode&&(recovered.canvasSourceKind!==undefined||recovered.canvasShape!==undefined||Boolean(recovered.canvasText)!==Boolean(draft.canvasText))){draft.needsRefresh=true;throw Error('节点身份与本次保存不同')}
 if(recovered&&draft.isNew&&draft.attemptedNode&&Object.entries(draft.attemptedNode).some(([key,value])=>recovered[key]!==value)){draft.needsRefresh=true;throw Error('节点身份与本次保存不同')}
 if(recovered&&draft.isNew&&draft.attemptedShape&&Object.entries(draft.attemptedShape).some(([key,value])=>recovered[key]!==value)){draft.needsRefresh=true;throw Error('图形 ID 的云端内容与本次保存不同，请保留草稿并核实')}
 for(const key of canvasEditFields)if(draft.attemptedInput&&draft[key]!==draft.attemptedInput[key]){draft.reapply??={};draft.reapply[key]=true}
 if(recovered){const values=canvasTopicValues(recovered);if(draft.isNew){draft.isNew=false;draft.base={...draft.attemptedValues};for(const key of canvasEditFields)if(values[key]!==draft.attemptedValues?.[key]){draft.reapply??={};draft.reapply[key]=true}}else for(const key of canvasEditFields){if(values[key]===draft.attemptedValues?.[key]){const untouched=draft.attemptedInput&&draft[key]===draft.attemptedInput[key]&&draft.attemptedInput[key]===draft.base[key];draft.base[key]=values[key];if(untouched)draft[key]=values[key]}}}
 return true
}
// Checking an uncertain result is deliberately GET-only. A later explicit Save
// may write again, reusing the same ID and the existing field-conflict checks.
async function canvasVerifyDraft(id,draft){
 const owner=sessionUser?.id,epoch=sessionEpoch,parentId=canvasParent,navigation=canvasNoteNavigation,runtime=canvasRuntime,contextCurrent=()=>owner===sessionUser?.id&&epoch===sessionEpoch,current=()=>contextCurrent()&&canvasDrafts.get(id)===draft&&view==='map'&&canvasParent===parentId&&canvasNoteNavigation===navigation&&canvasRuntime===runtime;
 if(!current()||draft.saving||busy||!draft.needsRefresh)return false;
 if(sessionExpired){draft.error='登录已失效';if(view==='map')render();return false}
 draft.saving=true;draft.checking=true;draft.error='';lock(true);if(view==='map')render();
 try{return await canvasRefreshDraft(id,draft,current)}
 catch(error){if(current())draft.error=error.message||'无法确认保存状态';return false}
 finally{draft.saving=false;draft.checking=false;lock(false);if(contextCurrent()&&view==='map')render()}
}
async function canvasDiscardDraft(id,draft){
 const owner=sessionUser?.id,epoch=sessionEpoch,current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&canvasDrafts.get(id)===draft;
 if(!current()||draft.saving||busy)return false;
 if(canvasDraftContentChanged(draft)&&!confirm('放弃这个节点的未保存修改？'))return false;
 if(!current())return false;
 if(draft.needsRefresh&&!await canvasVerifyDraft(id,draft))return false;
 if(!current()||draft.saving||busy)return false;
 canvasDrafts.delete(id);if(canvasEditing===id)canvasEditing='';if(view==='map')render();return true
}
function canvasEditTopic(topic){if(topic.projectRef){if(canvasActionReady())openProjectReference(topic);return}if(canvasSourceReference(topic)){if(canvasActionReady())canvasSourceTopicEditor(topic);return}if(isCanvasShape(topic)&&!canvasRequireShapes())return;if(!canvasActionReady()||!state.topics.some(item=>item.id===topic.id))return;canvasDraftFor(topic);canvasEditing=topic.id;canvasConnect=null;if(topic.id!==canvasParent){canvasSelected=topic.id;canvasSelection=new Set([topic.id])}render()}
function canvasSyncMemory(){
 canvasSyncEdgeDraftMemory();
 const owner=sessionUser?.id||'';
 if(canvasMemoryOwner!==owner){canvasViews.clear();canvasDrafts.clear();canvasMemoryOwner=owner;canvasParent=view==='map'?canvasKnownFileScope(canvasFromHash(globalThis.location?.hash)):'';canvasViewParent='';canvasForward=[];canvasEditing='';canvasSelected='';canvasSelection=new Set();canvasConnect=null;canvasViewport={x:40,y:20,zoom:.9};canvasKeyFocus=false;canvasMinimapVisible=false;canvasInputFocus=null;canvasTouchSelect=false}
 if(canvasViewParent!==canvasParent){canvasViewParent=canvasParent;canvasViewport={...(canvasViews.get(canvasParent)||{x:40,y:20,zoom:.9})}}
 canvasImportSyncMemory();
 canvasGeometryRecover();
}
// Pending coordinates are an overlay, never restored into the canonical workspace until the server confirms them.
let canvasGeometryQueue=[],canvasGeometryActive=[],canvasGeometryOwner='',canvasGeometryEpoch=-1,canvasGeometryTimer=null,canvasGeometryFlight=null,canvasGeometryFailures=0,canvasGeometryError='',canvasGeometryConflict=false;
function canvasGeometrySupported(){return Boolean(canvasGeometryModel&&canvasGeometryCapability?.supported&&!sessionExpired&&canvasGeometryCapability.owner===sessionUser?.id&&canvasGeometryCapability.epoch===sessionEpoch)}
function canvasGeometryCurrent(){return Boolean(canvasGeometryOwner&&canvasGeometryOwner===sessionUser?.id&&canvasGeometryEpoch===sessionEpoch&&!sessionExpired)}
function canvasGeometryJournal(){
 if(!canvasGeometryCurrent())return;
 try{
  const key='zhiyu-canvas-geometry-v1:'+canvasGeometryOwner;
  if(canvasGeometryActive.length||canvasGeometryQueue.length)globalThis.sessionStorage?.setItem(key,JSON.stringify({active:canvasGeometryActive,pending:canvasGeometryQueue,error:canvasGeometryError,conflict:canvasGeometryConflict}));
  else globalThis.sessionStorage?.removeItem(key);
 }catch{}
}
function canvasGeometryRecover(){
 if(!canvasGeometrySupported()||canvasGeometryCurrent()||!state)return;
 clearTimeout(canvasGeometryTimer);canvasGeometryQueue=[];canvasGeometryActive=[];canvasGeometryFlight=null;canvasGeometryFailures=0;canvasGeometryError='';canvasGeometryConflict=false;
 canvasGeometryOwner=sessionUser.id;canvasGeometryEpoch=sessionEpoch;
 try{
  const stored=JSON.parse(globalThis.sessionStorage?.getItem('zhiyu-canvas-geometry-v1:'+canvasGeometryOwner)||'null');
  if(!stored||!Array.isArray(stored.active)||!Array.isArray(stored.pending))return;
  const effective=stored.active.length?canvasGeometryModel.applyGeometry(state,stored.active,{preview:true}).state:state;
  if(stored.pending.length)canvasGeometryModel.applyGeometry(effective,stored.pending,{preview:true});
  canvasGeometryActive=stored.active;canvasGeometryQueue=stored.pending;canvasGeometryError=typeof stored.error==='string'?stored.error:'';canvasGeometryConflict=stored.conflict===true;
  scheduleCanvasGeometry(50);
 }catch{
  canvasGeometryQueue=[];canvasGeometryActive=[];canvasGeometryFailures=0;canvasGeometryError='';canvasGeometryConflict=false;canvasGeometryJournal()
 }
}
function canvasGeometryView(base){
 if(!canvasGeometryCurrent()||!canvasGeometryActive.length&&!canvasGeometryQueue.length)return base;
 let effective=base;
 if(canvasGeometryActive.length)effective=canvasGeometryModel.applyGeometry(effective,canvasGeometryActive,{preview:true}).state;
 if(canvasGeometryQueue.length)effective=canvasGeometryModel.applyGeometry(effective,canvasGeometryQueue,{preview:true}).state;
 return effective;
}
function canvasGeometryStatus(){
 const active=canvasGeometryCurrent(),pending=active&&(canvasGeometryActive.length||canvasGeometryQueue.length);
 return {pending:Boolean(pending),error:active?canvasGeometryError:'',conflict:active&&canvasGeometryConflict};
}
function scheduleCanvasGeometry(delay=360){
 clearTimeout(canvasGeometryTimer);
 if(!canvasGeometryCurrent()||!canvasGeometryQueue.length&&!canvasGeometryActive.length||canvasGeometryFlight||canvasGeometryError)return;
 canvasGeometryTimer=setTimeout(()=>void flushCanvasGeometry(),delay);
}
function stageCanvasGeometry(next){
 if(!canvasGeometrySupported())return false;
 canvasGeometryRecover();
 if(canvasGeometryError)throw Error('请先处理画布保存失败或位置冲突，再移动节点。');
 if(!canvasGeometryCurrent()){
  clearTimeout(canvasGeometryTimer);canvasGeometryQueue=[];canvasGeometryActive=[];canvasGeometryFlight=null;canvasGeometryFailures=0;canvasGeometryError='';canvasGeometryConflict=false;
  canvasGeometryOwner=sessionUser.id;canvasGeometryEpoch=sessionEpoch;
 }
 const base=canvasGeometryView(state),edits=canvasGeometryModel.geometryDiff(base,next);
 if(!edits.length)return true;
 const merged=canvasGeometryModel.combineGeometry(canvasGeometryQueue,edits);
 canvasGeometryModel.applyGeometry(base,edits,{preview:true});
 if(merged.length>canvasGeometryModel.GEOMETRY_LIMIT)throw Error('画布待保存的改动过多，请先重试同步。');
 canvasGeometryQueue=merged;canvasGeometryJournal();canvasRuntime?.refreshGeometrySnapshot?.();canvasRuntime?.refreshHistory?.();scheduleCanvasGeometry();
 return true;
}
async function resolveCanvasGeometry(choice){
 if(!canvasGeometryCurrent()||!canvasGeometryError||canvasGeometryFlight||busy)return;
 const owner=canvasGeometryOwner,epoch=canvasGeometryEpoch;
 const current=()=>canvasGeometryCurrent()&&owner===canvasGeometryOwner&&epoch===canvasGeometryEpoch;
 if(!['local','cloud','retry'].includes(choice))return;
 if(choice==='local'&&!confirm('将本页待保存的位置应用到最新画布？这会覆盖这些节点在其他页面的位置修改。'))return;
 if(choice==='retry'){canvasGeometryError='';canvasGeometryConflict=false;canvasGeometryJournal();canvasRuntime?.refreshHistory?.();scheduleCanvasGeometry(0);return;}
 lock(true);
 try{
  const latest=await api('/api/state',{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!current()||!workspaceResponseCanAdvance(latest))throw Error('无法确认最新画布，请重试。');
  const pending=canvasGeometryModel.combineGeometry(canvasGeometryActive,canvasGeometryQueue);
  const rebased=choice==='local'?canvasGeometryModel.rebaseGeometry(latest.state,pending):[];
  // Deleted or reparented records cannot be resurrected by a position choice.
  if(choice==='local'&&pending.some(edit=>!latest.state[edit.table]?.some(row=>row.id===edit.id&&(row.parentId||'')===edit.parentId)))throw Error('部分节点已删除或移出画布，请采用云端位置后重新操作。');
  canvasGeometryActive=rebased.slice(0,canvasGeometryModel.GEOMETRY_LIMIT);canvasGeometryQueue=rebased.slice(canvasGeometryModel.GEOMETRY_LIMIT);
  canvasGeometryError='';canvasGeometryConflict=false;canvasGeometryFailures=0;
  libraryUndoStack=[];libraryRedoStack=[];state=latest.state;revision=latest.revision;
  canvasGeometryJournal();canvasRuntime?.refreshGeometrySnapshot?.(true);
 }catch(error){if(current()){canvasGeometryError=error.message;canvasGeometryJournal();notify(error.message,true)}}
 finally{lock(false);if(current()){canvasRuntime?.refreshHistory?.();scheduleCanvasGeometry(0)}}
}
async function flushCanvasGeometry(){
 if(!canvasGeometryCurrent()||!canvasGeometryQueue.length&&!canvasGeometryActive.length||canvasGeometryFlight||canvasGeometryError)return;
 if(busy){scheduleCanvasGeometry(160);return;}
 const owner=canvasGeometryOwner,epoch=canvasGeometryEpoch,before=state,oldRevision=revision;
 const current=()=>canvasGeometryCurrent()&&owner===canvasGeometryOwner&&epoch===canvasGeometryEpoch;
 const edits=canvasGeometryActive.length?canvasGeometryActive:canvasGeometryQueue;
 if(edits===canvasGeometryQueue)canvasGeometryQueue=[];
 canvasGeometryActive=edits;canvasGeometryJournal();
 let work;
 work=(async()=>{
  try{
   const result=await api('/api/canvas/geometry',{method:'PATCH',body:JSON.stringify({edits}),signal:AbortSignal.timeout(8000)});
   if(!current())return;
   if(!result?.state||!Number.isSafeInteger(result.revision)||!Number.isSafeInteger(result.previousRevision)||typeof result.changed!=='boolean')throw Error('保存结果尚未确认');
   const replay=canvasGeometryModel.applyGeometry(result.state,edits);
   if(replay.changed)throw Error('保存结果尚未确认');
   const older=result.revision<revision;
   if(!older&&!workspaceResponseCanAdvance(result))throw Error('保存结果尚未确认');
   canvasGeometryActive=[];canvasGeometryFailures=0;canvasGeometryError='';canvasGeometryConflict=false;
   if(!older){
    const ownWrite=result.changed&&result.previousRevision===oldRevision&&revision===oldRevision&&state===before;
    state=result.state;revision=result.revision;
    if(ownWrite){
     const last=libraryUndoStack.at(-1);
     if(last&&(last.afterRevision!==oldRevision||last.owner!==owner))libraryUndoStack=[];
     libraryUndoStack.push({state:clone(before),owner,revision:oldRevision,afterRevision:revision});
     if(libraryUndoStack.length>30)libraryUndoStack.shift();
     libraryRedoStack=[];
    }else if(result.revision!==oldRevision){libraryUndoStack=[];libraryRedoStack=[]}
   }
   // On ordinary acknowledgement the effective graph is unchanged. Do not tear down an active gesture.
   canvasRuntime?.refreshGeometrySnapshot?.(true);canvasRuntime?.refreshHistory?.();
  }catch(error){
   if(!current())return;
   canvasGeometryFailures++;
   canvasGeometryConflict=error.status===409||error.code==='canvas_geometry_conflict';
   canvasGeometryError=canvasGeometryConflict?'位置与云端冲突，尚未保存。请选择保留本页位置或采用云端位置。':'位置保存未确认，请重试；本页改动已保留。';
   notify(canvasGeometryError,true);
   // Pause on failure. Retry preserves original before-values, including after a timeout.

  }finally{
   if(current()&&canvasGeometryFlight===work){canvasGeometryFlight=null;canvasGeometryJournal();canvasRuntime?.refreshHistory?.();scheduleCanvasGeometry(canvasGeometryFailures?Math.min(30000,500*2**Math.min(canvasGeometryFailures-1,6)):100);}
  }
 })();
 canvasGeometryFlight=work;
 return work;
}
function canvasChildren(parentId){return state.topics.filter(topic=>(topic.parentId||'')===(parentId||''))}
function canvasGroups(parentId,workspace=state){return (workspace.canvasGroups||[]).filter(group=>(group.parentId||'')===(parentId||''))}
function canvasPosition(topic,index){return {x:Number.isFinite(topic.canvasX)?topic.canvasX:80+(index%4)*300,y:Number.isFinite(topic.canvasY)?topic.canvasY:80+Math.floor(index/4)*300}}
function canvasHasMembers(group){return Object.prototype.hasOwnProperty.call(group,'memberIds')}
// Restore intent is derived only by Undo from a verified local snapshot. It is
// compatibility metadata, not historical proof or an authorization token.
function canvasHistoryRestoreGroupIndexes(current,target){
 const before=new Map(),after=new Map(),restored=new Set(),topicIds=new Set(current.topics.map(topic=>topic.id));
 for(const group of current.canvasGroups||[]){if(!before.has(group.id))before.set(group.id,[]);before.get(group.id).push(group)}
 for(const group of target.canvasGroups||[]){if(!after.has(group.id))after.set(group.id,[]);after.get(group.id).push(group)}
 for(const [id,groups]of after){const previous=before.get(id)||[];if(groups.every(group=>!canvasHasMembers(group))&&(groups.length>previous.length||previous.some(canvasHasMembers)))restored.add(id)}
 for(const topic of target.topics)if(!topicIds.has(topic.id)&&after.has(topic.id)&&after.get(topic.id).every(group=>!canvasHasMembers(group)))restored.add(topic.id);
 return (target.canvasGroups||[]).flatMap((group,index)=>restored.has(group.id)?[index]:[])
}
function canvasRecordId(){let id;do{id=uid()}while(canvasDrafts.has(id)||state.topics.some(topic=>topic.id===id)||state.edges.some(edge=>edge.id===id)||(state.canvasGroups||[]).some(group=>group.id===id));return id}
function canvasUniqueGroup(id,workspace=state){const matches=(workspace.canvasGroups||[]).filter(group=>group.id===id);if(matches.length!==1){notify('分组 ID 不唯一或已移除，无法确定操作对象',true);return null}return matches[0]}
function canvasScopeGroup(id,workspace=state){const group=canvasUniqueGroup(id,workspace);if(group&&(group.parentId||'')!==canvasParent){notify('画布已变化，请重新选择分组',true);return null}return group}
function canvasChosenIds(){return state.topics.filter(topic=>(topic.parentId||'')===canvasParent&&canvasSelection.has(topic.id)).map(topic=>topic.id)}
function canvasMemberOwner(id,workspace=state){return (workspace.canvasGroups||[]).find(group=>canvasHasMembers(group)&&group.memberIds.includes(id))}
function canvasCleanupTopicChanges(previous,candidate){
 const topics=new Map(candidate.topics.map(topic=>[topic.id,topic])),deleted=new Set(),reparented=new Set();
 for(const topic of previous.topics){const next=topics.get(topic.id);if(!next)deleted.add(topic.id);else if((topic.parentId||'')!==(next.parentId||''))reparented.add(topic.id)}
 if(!deleted.size&&!reparented.size)return candidate;
 let changed=false;const groups=[];
 for(const group of candidate.canvasGroups||[]){
  if(deleted.has(group.parentId||'')){changed=true;continue}
  if(!canvasHasMembers(group)){groups.push(group);continue}
  const memberIds=group.memberIds.filter(id=>!deleted.has(id)&&!(reparented.has(id)&&(topics.get(id).parentId||'')!==(group.parentId||'')));
  if(memberIds.length===group.memberIds.length)groups.push(group);else{changed=true;groups.push({...group,memberIds})}
 }
 return changed?{...candidate,canvasGroups:groups}:candidate
}
function canvasAssignMembers(next,target,ids){
 const chosen=new Set(ids);
 for(const group of next.canvasGroups||[])if(group!==target&&canvasHasMembers(group))group.memberIds=group.memberIds.filter(id=>!chosen.has(id));
 target.memberIds=[...new Set([...(canvasHasMembers(target)?target.memberIds:[]),...ids])]
}
function canvasChangeGroupMembers(id,mode,chosen=canvasChosenIds()){
 if(!canvasActionReady())return;const group=canvasScopeGroup(id);if(!group)return;if(isCanvasShapeSet(group)){notify('请先解组，再修改组合成员',true);return}
 const ids=[...new Set(chosen)];if(ids.some(id=>isCanvasShapeSet(canvasMemberOwner(id)))){notify('请先解组，再移入知识分组',true);return}const topics=new Map(state.topics.map(topic=>[topic.id,topic]));
 if(ids.some(id=>!topics.has(id)||(topics.get(id).parentId||'')!==canvasParent)){notify('所选节点已离开当前画布，请重新选择',true);return}
 if(mode==='adopt'){
  if(canvasHasMembers(group))return;
  if(!group.id.trim()||topics.has(group.id)){notify('分组 ID 无效或与知识节点冲突，无法设置成员',true);return}
  const transfer=ids.some(id=>canvasMemberOwner(id));
  if(!confirm('将「'+group.title+'」设为成员分组，仅包含所选 '+ids.length+' 个节点？'+(transfer?'这些节点会从原分组移出。':'')+'框内未选择的节点不会加入。'))return;
 }else if(!canvasHasMembers(group)||!ids.length)return;
 const next=clone(state),target=canvasScopeGroup(id,next);if(!target)return;
 if(mode==='remove'){const chosen=new Set(ids),remaining=target.memberIds.filter(id=>!chosen.has(id));if(remaining.length===target.memberIds.length)return;target.memberIds=remaining}
 else{if(mode==='add'&&ids.every(id=>target.memberIds.includes(id)))return;canvasAssignMembers(next,target,ids)}
 void mutate(next,mode==='adopt'?'成员分组已设置':mode==='remove'?'所选节点已移出分组':'所选节点已移入分组')
}
function canvasSelectGroupMembers(id){if(!canvasActionReady())return;const group=canvasScopeGroup(id);if(!group||!canvasHasMembers(group))return;canvasRuntime?.selectMembers?.(group.memberIds)}

function canvasAddGroup(){
 if(!canvasActionReady())return;
 const chosen=canvasChosenIds();if(chosen.length>=2&&chosen.every(id=>isCanvasShape(state.topics.find(topic=>topic.id===id)))){canvasCreateShapeSet(chosen);return}
 const bounds=canvasRuntime?.groupBounds?.()||{x:60,y:60,w:520,h:360};
 if(bounds.w>8000||bounds.h>8000){notify('所选范围超过分组尺寸上限，请缩小选择范围',true);return}
 const title=(prompt('分组名称','新分组')||'').trim();if(!title)return;
 const ids=canvasChosenIds();if(ids.some(id=>isCanvasShapeSet(canvasMemberOwner(id)))){notify('请先解组，再移入知识分组',true);return}if(ids.some(id=>canvasMemberOwner(id))&&!confirm('所选节点将移入新分组，并从原分组移出。继续？'))return;
 const group={id:canvasRecordId(),title,parentId:canvasParent||'',...bounds,color:'#cfe8ff',memberIds:[]},next=clone(state);
 next.canvasGroups=[...(next.canvasGroups||[]),group];canvasAssignMembers(next,group,ids);void mutate(next,'成员分组已创建')
}
function canvasGroupTitle(group){if(!canvasActionReady()||isCanvasShapeSet(group)&&!canvasRequireShapes())return;const current=canvasScopeGroup(group.id);if(!current)return;if(canvasSourceGroup(current)){canvasGroupLabelEditor(current);return}const title=prompt('分组名称',current.title);if(!title?.trim())return;const next=clone(state),saved=canvasScopeGroup(group.id,next);if(!saved)return;saved.title=title.trim();void mutate(next,'分组已重命名')}
function canvasGroupLabelEditor(group){
 const owner=sessionUser?.id,epoch=sessionEpoch,parentId=canvasParent,signature=JSON.stringify(group);
 openEditor('编辑分组标签',async form=>{
  if(owner!==sessionUser?.id||epoch!==sessionEpoch||parentId!==canvasParent||!canvasActionReady())throw Error('画布或账号已变化，请重新打开分组');
  const next=clone(state),saved=canvasScopeGroup(group.id,next);if(!saved)throw Error('分组已移除');if(JSON.stringify(saved)!==signature)throw Error('分组已有更新，请重新打开');
  if(form.has('canvasLabelEnabled')){const label=form.get('canvasLabel');if(typeof label!=='string'||label.length>300||/[\r\n]/.test(label))throw Error('标签最多 300 字，不能包含换行');saved.canvasLabel=label}else delete saved.canvasLabel;
  if(JSON.stringify(saved)===signature){$('#editor').close();return}if(await mutate(next,'分组标签已保存'))$('#editor').close()
 });canvasLabelField(group,300)
}
function canvasGroupColor(group,color){if(!canvasActionReady())return;const next=clone(state),saved=canvasScopeGroup(group.id,next);if(!saved||(saved.color||'')===color)return;saved.color=color;void mutate(next,'分组颜色已更新')}
function canvasActivate(topic){if(!canvasActionReady())return;if(topic.projectRef){openProjectReference(topic);return}if(canvasNoteReference(topic)&&!topic.note&&canvasLinkedNote(topic)){void canvasOpenLinkedNote(topic);return}if(isCanvasShape(topic)){canvasEditTopic(topic);return}const kind=topic.canvasKind||'topic';if(kind==='canvas'||kind==='drawing'||canvasChildren(topic.id).length){canvasOpen(topic.id);return}canvasEditTopic(topic)}
function canvasInlineEditor(topic){
 const owner=sessionUser?.id,epoch=sessionEpoch,parentId=canvasParent,draft=canvasDraftFor(topic),shapeEditing=isCanvasShape(topic)||Boolean(draft.shapeMetadata),textEditing=topic.canvasText===true||draft.canvasText===true;
 const form=el('div','canvas-inline-editor'),title=el('input','canvas-inline-title'),note=el('textarea','canvas-inline-note'),status=el('span','canvas-inline-status');
 title.value=draft.title;title.maxLength=300;title.placeholder='标题';title.setAttribute('aria-label','节点标题');note.value=draft.note;note.placeholder='输入内容…';note.setAttribute('aria-label','节点内容');status.setAttribute('role','status');
 title.hidden=textEditing;form.classList.toggle('canvas-text-editor',textEditing);note.maxLength=100000;
 const inputs={title,note},controlValues={title:title.value,note:note.value},controlDraftValues=canvasTopicValues(draft);
 if(shapeEditing){title.placeholder='图形标签';title.setAttribute('aria-label','图形标签');note.placeholder='备注…';note.setAttribute('aria-label','图形备注')}
 if(canvasSourceText(topic)){title.placeholder='导航标题';title.setAttribute('aria-label','本地导航标题');note.setAttribute('aria-label','Markdown 原文')}
 const current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&canvasDrafts.get(topic.id)===draft;
 const visible=()=>current()&&view==='map'&&canvasParent===parentId&&canvasEditing===topic.id;
 const update=()=>{
  for(const input of Object.values(inputs))if(input.readOnly!==draft.saving)input.readOnly=draft.saving;
  const message=canvasDraftStatus(draft)+(draft.error?' · '+draft.error:'');if(status.textContent!==message)status.textContent=message;status.dataset.state=draft.needsRefresh?'uncertain':draft.error?'error':canvasDraftContentChanged(draft)?'dirty':'clean';
  saveButton.textContent=draft.needsRefresh?'核实保存':'保存';saveButton.title=saveButton.textContent+' · Ctrl/Cmd+S';
  const actionable=draft.isNew||draft.needsRefresh||canvasDraftContentChanged(draft);
  discardButton.hidden=!actionable;
  for(const button of [saveButton,collapseButton,discardButton]){
   const disabled=draft.saving||draft.checking||(button===saveButton&&!actionable);
   button.disabled=busy||Boolean(disabled);button.dataset.uiDisabled=String(Boolean(disabled));
  }
 };
 // Compare against DOM display values, not raw draft strings: textarea.value
 // normalizes CRLF on assignment even when the user has made no edit.
 const remember=key=>{if(!current()||draft.saving)return;for(const field of key?[key]:canvasEditFields){const value=inputs[field].value;if(value===controlValues[field])continue;if(draft.attemptedInput&&value!==draft[field]){draft.reapply??={};draft.reapply[field]=true}draft[field]=value;controlValues[field]=value;controlDraftValues[field]=value}draft.error='';update();canvasRuntime?.refreshDraftStatus?.(topic.id)};
 const finish=async(save,discard=false)=>{
  if(!current()||draft.saving)return;
  remember();
  if(!save){if(discard){await canvasDiscardDraft(topic.id,draft);return}const show=visible();if(!draft.isNew&&!canvasDraftChanged(draft))canvasDrafts.delete(topic.id);if(canvasEditing===topic.id)canvasEditing='';if(show)render();return}
  // One click or shortcut performs either a read-only check or a write, never both.
  if(draft.needsRefresh){await canvasVerifyDraft(topic.id,draft);return}
  if(textEditing&&draft.isNew&&!draft.title){draft.title=Array.from(String(draft.note).split(/\r?\n/).map(notePlain).find(line=>line.trim())||'未命名文本').slice(0,150).join('');title.value=draft.title;controlValues.title=title.value;controlDraftValues.title=draft.title}
  const values={...canvasTopicValues(draft),title:draft.title.trim()};
  if(!values.title){draft.error='请输入标题';update();return}
  if(busy||sessionExpired){draft.error=sessionExpired?'登录已失效':'请稍后重试';update();return}
  const savedTopic=state?.topics.find(item=>item.id===topic.id),creating=Boolean(draft.isNew);
  if((draft.shapeMetadata||isCanvasShape(savedTopic))&&!canvasShapesSupported()){draft.error='当前服务尚未启用图形操作';update();return}
  if(creating&&draft.canvasText&&!canvasTextSupported()){draft.error='请刷新后新建文本';update();return}
  if(creating&&draft.canvasNoteId&&!(state.notes||[]).some(item=>item.id===draft.canvasNoteId)){draft.error='笔记已删除或不可用';update();return}
  if(!creating&&!savedTopic){draft.error='节点已移除';update();return}
  if(creating&&draft.parentId&&!state.topics.some(item=>item.id===draft.parentId)){draft.error='上级节点已移除';update();return}
  const base=creating?draft.base:canvasTopicValues(savedTopic),changed=canvasEditFields.filter(key=>values[key]!==draft.base[key]||draft.reapply?.[key]),conflicts=creating?[]:changed.filter(key=>base[key]!==draft.base[key]&&base[key]!==values[key]);
  if(conflicts.length&&!confirm('覆盖云端更新的节点内容？')){draft.error='存在冲突';update();return}
  if(!current()||busy||sessionExpired)return;
  const next=clone(state);
  if(creating){if(draft.shapeMetadata){try{const shape=canvasShapeDraftMetadata(draft);Object.assign(next,canvasShapeModel.createCanvasShape(next,{id:topic.id,kind:shape.canvasShape,title:values.title,note:values.note,parentId:draft.parentId||'',x:draft.x,y:draft.y,width:shape.canvasW,height:shape.canvasH}))}catch(error){draft.error=error.message;update();return}}else next.topics.push({id:topic.id,...values,field:'',level:0,question:'',canvasKind:draft.canvasKind,...(draft.canvasText?{canvasText:true}:{}),...(draft.canvasNoteId?{canvasNoteId:draft.canvasNoteId}:{}),canvasH:240,parentId:draft.parentId||null,canvasX:draft.x,canvasY:draft.y})}
  else{const saved=next.topics.find(item=>item.id===topic.id);for(const key of changed)saved[key]=values[key];if(!changed.some(key=>base[key]!==values[key])){canvasDrafts.delete(topic.id);if(canvasEditing===topic.id)canvasEditing='';if(view==='map'&&canvasParent===parentId)render();return}}
  if(creating&&!draft.shapeMetadata)draft.attemptedNode={canvasKind:draft.canvasKind,...(draft.canvasText?{canvasText:true}:{}),...(draft.canvasNoteId?{canvasNoteId:draft.canvasNoteId}:{}),parentId:draft.parentId||null,canvasX:draft.x,canvasY:draft.y};
  if(creating&&draft.shapeMetadata)draft.attemptedShape={...canvasShapeDraftMetadata(draft),canvasKind:draft.canvasKind,parentId:draft.parentId||null,canvasX:draft.x,canvasY:draft.y};
  draft.attemptedValues=canvasTopicValues(next.topics.find(item=>item.id===topic.id));draft.attemptedInput=canvasTopicValues(draft);draft.reapply={};draft.needsRefresh=true;draft.saving=true;draft.error='';update();canvasRuntime?.refreshDraftStatus?.(topic.id);
  const ok=await mutate(next,creating?'节点已创建':'节点已保存',{renderResult:false});draft.saving=false;if(!current())return;
  if(ok){canvasDrafts.delete(topic.id);if(canvasEditing===topic.id)canvasEditing='';if(view==='map'&&canvasParent===parentId&&creating&&draft.openAfterCreate){canvasOpen(topic.id);return}if(view==='map'&&canvasParent===parentId&&creating){canvasSelected=topic.id;canvasSelection=new Set([topic.id])}render()}
  else{draft.error='';if(visible()&&!form.isConnected)render();else if(form.isConnected){update();canvasRuntime?.refreshDraftStatus?.(topic.id)}}
 };
 const saveButton=btn('保存',()=>void finish(true),'primary canvas-inline-save'),collapseButton=btn('收起',()=>void finish(false),'text-btn'),discardButton=btn('放弃修改',()=>void finish(false,true),'text-btn'),actions=el('div','canvas-inline-actions');saveButton.title='保存 · Ctrl/Cmd+S';saveButton.setAttribute('aria-keyshortcuts','Control+s Meta+s Control+Enter Meta+Enter');const header=el('div','canvas-inline-heading');collapseButton.classList.add('canvas-inline-collapse');collapseButton.title='收起编辑器 · Esc';discardButton.classList.add('canvas-inline-discard');header.append(title,collapseButton);actions.append(status,discardButton,saveButton);
 const key=event=>{event.stopPropagation();if(event.isComposing)return;if(event.key==='Escape'){event.preventDefault();void finish(false)}else if((event.ctrlKey||event.metaKey)&&(event.key==='Enter'||event.key.toLowerCase()==='s')){event.preventDefault();if(!event.repeat)void finish(true)}else if(event.key==='Enter'&&event.target===title){event.preventDefault();note.focus()}};
 for(const [key,input]of Object.entries(inputs)){input.oninput=input.onchange=()=>remember(key)}form.onkeydown=key;
 // Dismissal keeps the draft; only an explicit discard removes it. Only Save writes.
 form.onpointerdown=event=>event.stopPropagation();form.onclick=event=>event.stopPropagation();form.ondblclick=event=>event.stopPropagation();
 form.canvasDraft=draft;form.saveCanvasDraft=()=>finish(true);form.refreshCanvasDraft=()=>{
  // A read-only check may recover an untouched field. Preserve raw CRLF and the
  // current selection; incoming graph renders alone never replace draft inputs.
  for(const field of canvasEditFields){const input=inputs[field];if(controlDraftValues[field]===draft[field]||input.value!==controlValues[field])continue;const focused=document.activeElement===input,start=input.selectionStart,end=input.selectionEnd,direction=input.selectionDirection;input.value=draft[field];controlValues[field]=input.value;controlDraftValues[field]=draft[field];if(focused&&start!==null&&end!==null)input.setSelectionRange?.(Math.min(start,input.value.length),Math.min(end,input.value.length),direction)}
  update()
 };append(form,header,note,actions);update();setTimeout(()=>{if(form.isConnected&&visible()&&!draft.saving){const input=!textEditing&&(draft.isNew||shapeEditing)?title:note;input.focus({preventScroll:Boolean(draft.preserveViewport)});input.setSelectionRange?.(input.value.length,input.value.length)}},0);return form
}
function canvasCreateDraft(kind='topic',coords=null,parentId=canvasParent,{preserveViewport=false,shape=null,noteId='',openAfterCreate=false}={}){
 if(!canvasActionReady())return;
 if(parentId&&!state.topics.some(topic=>topic.id===parentId))return;
 const text=!shape&&!noteId&&kind==='note';if(text&&!canvasTextSupported()){notify('请刷新后新建文本',true);return}const linked=noteId&&(state.notes||[]).find(item=>item.id===noteId);if(noteId&&!linked)return;
 if(parentId!==canvasParent)canvasOpen(parentId);
 const position=coords||canvasRuntime?.newPosition?.()||{x:80,y:80},id=canvasRecordId(),values=canvasTopicValues(shape?{title:canvasShapeNames[shape]}:linked?{title:noteTitle(linked.body)}:{});
 if(!preserveViewport&&(canvasViewport.zoom<.65||canvasViewport.zoom>1.25)){const centre=canvasCentre();canvasViewport={zoom:1,x:centre.x-position.x-150,y:centre.y-position.y-120}}
 canvasDrafts.set(id,{...values,base:{...values},isNew:true,canvasKind:kind,...(text?{canvasText:true}:{}),...(noteId?{canvasNoteId:noteId}:{}),...(shape?{shapeMetadata:{canvasShape:shape,canvasW:240,canvasH:140}}:{}),parentId:parentId||'',x:position.x,y:position.y,preserveViewport,openAfterCreate,error:'',saving:false});canvasEditing=id;canvasConnect=null;canvasSelected='';canvasSelection=new Set();render();return id
}
function canvasNewDraftCard(id,draft){
 const owner=sessionUser?.id,epoch=sessionEpoch,card=el('article','canvas-new-draft'),head=el('div','canvas-draft-head'),active=canvasEditing===id;
 card.style.left=draft.x+'px';card.style.top=draft.y+'px';card.dataset.draft=id;card.setAttribute('role','group');card.setAttribute('aria-label','未保存节点');card.classList.toggle('editing',active);
 const current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&canvasDrafts.get(id)===draft;
 const resume=()=>{if(!current()||!canvasActionReady()||draft.saving)return;canvasEditing=id;canvasConnect=null;canvasSelected='';canvasSelection=new Set();render()};
 head.append(el('span','',draft.shapeMetadata?canvasShapeNames[draft.shapeMetadata.canvasShape]+'草稿':canvasKindOptions.find(([value])=>value===draft.canvasKind)?.[1]||'节点'),el('span','canvas-draft-badge',canvasDraftStatus(draft)));card.append(head);
 if(draft.shapeMetadata){const preview=el('div','canvas-draft-shape-preview');canvasPaintShape(preview,{canvasKind:'topic',...draft.shapeMetadata});card.append(preview)}
 if(active)card.append(canvasInlineEditor({id,...canvasTopicValues(draft)}));else{card.append(el('strong','canvas-draft-title',draft.title||'未命名'));if(draft.note)card.append(el('p','canvas-node-note',draft.note.slice(0,130)));if(draft.error)card.append(el('span','canvas-inline-status',draft.error));const actions=el('div','canvas-inline-actions');actions.append(btn('放弃',()=>{if(!current()||draft.saving)return;void canvasDiscardDraft(id,draft)},'text-btn'),btn('继续编辑',resume,'text-btn'));card.append(actions)}
 card.onpointerdown=event=>event.stopPropagation();card.onclick=event=>event.stopPropagation();card.ondblclick=event=>{event.stopPropagation();if(!event.target.closest?.('input,textarea,select,button'))resume()};card.onkeydown=event=>event.stopPropagation();return card
}
function canvasResumeDraft(id,draft){
 if(canvasMemoryOwner!==(sessionUser?.id||'')||canvasDrafts.get(id)!==draft||!canvasActionReady()||draft.saving)return;
 const topic=state.topics.find(item=>item.id===id),parentId=draft.isNew?draft.parentId||'':topic?.parentId||'';
 if(!draft.isNew&&!topic||parentId&&!state.topics.some(item=>item.id===parentId))return;
 if(canvasParent!==parentId)canvasOpen(parentId);
 canvasEditing=id;canvasConnect=null;canvasSelected=draft.isNew?'':id;canvasSelection=new Set(canvasSelected?[id]:[]);render();canvasRuntime?.focusDraft?.(id)
}
function canvasDraftTray(){
 const owner=sessionUser?.id,epoch=sessionEpoch,drafts=canvasPendingDrafts();if(!drafts.length)return null;
 const panel=el('details','canvas-orphan-drafts canvas-draft-tray'),summary=el('summary','','草稿 · '+drafts.length);panel.append(summary);panel.setAttribute('aria-label','当前账号的画布草稿');
 const entries=new Map();let topicRecords=null,topicLookup=new Map(),locations=new Map();
 const locationFor=parentId=>{if(locations.has(parentId))return locations.get(parentId);const titles=[],seen=new Set();let id=parentId;while(id&&topicLookup.has(id)&&!seen.has(id)){seen.add(id);const topic=topicLookup.get(id);titles.unshift(topic.title||'未命名');id=topic.parentId||''}const label=['全部节点',...titles].join(' / ');locations.set(parentId,label);return label};
 panel.refreshCanvasDrafts=()=>{
  if(owner!==sessionUser?.id||epoch!==sessionEpoch)return;
  if(topicRecords!==state.topics){topicRecords=state.topics;topicLookup=new Map(state.topics.map(topic=>[topic.id,topic]));locations.clear()}
  const pending=canvasPendingDrafts(),ids=new Set(pending.map(([id])=>id)),heading='草稿 · '+pending.length;if(summary.textContent!==heading)summary.textContent=heading;
  for(const [id,entry]of entries)if(!ids.has(id)){entry.box.remove();entries.delete(id)}
  for(const [id,draft]of pending){
   let entry=entries.get(id);
   if(entry&&entry.draft!==draft){entry.box.remove();entries.delete(id);entry=null}
   if(!entry){
    const current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&canvasDrafts.get(id)===draft;
    const box=el('details','canvas-orphan-draft'),label=el('summary'),location=el('div','canvas-draft-location'),status=el('span','canvas-inline-status'),title=el('input','canvas-inline-title'),note=el('textarea','canvas-inline-note'),actions=el('div','canvas-inline-actions');title.readOnly=note.readOnly=true;title.setAttribute('aria-label','草稿标题');note.setAttribute('aria-label','草稿内容');status.setAttribute('role','status');
    const copy=btn('复制',()=>{if(!current())return;Promise.resolve().then(()=>navigator.clipboard.writeText([draft.title,draft.note].filter(Boolean).join('\n\n'))).then(()=>notify('已复制'),()=>notify('无法复制',true))},'text-btn');
    const discard=btn('放弃',()=>{if(current())void canvasDiscardDraft(id,draft)},'text-btn'),resume=btn('继续编辑',()=>{if(!current())return;panel.open=false;canvasResumeDraft(id,draft)},'text-btn'),verify=btn('核实保存',()=>{if(current())void canvasVerifyDraft(id,draft)},'text-btn');
    const move=btn('移至此画布',()=>{if(!current()||!canvasActionReady()||draft.saving)return;draft.parentId=canvasParent;Object.assign(draft,canvasRuntime?.newPosition?.()||{x:80,y:80});panel.open=false;canvasResumeDraft(id,draft)},'text-btn');
    actions.append(copy,discard,verify,move,resume);box.append(label,location,status,title,note,actions);panel.append(box);entry={box,label,location,status,title,note,copy,discard,resume,verify,move,draft};entries.set(id,entry)
   }
   const topic=topicLookup.get(id),parentId=draft.isNew?draft.parentId||'':topic?.parentId||'',missingTopic=!draft.isNew&&!topic,missingParent=Boolean(parentId&&!topicLookup.has(parentId));
   const label=draft.title||'未命名',location=missingTopic?'原节点已移除':missingParent?'原画布已移除':locationFor(parentId),status=canvasDraftStatus(draft)+(draft.error?' · '+draft.error:'');if(entry.label.textContent!==label)entry.label.textContent=label;if(entry.location.textContent!==location){entry.location.textContent=location;entry.location.title=location}if(entry.status.textContent!==status)entry.status.textContent=status;entry.status.dataset.state=draft.needsRefresh?'uncertain':draft.error?'error':'clean';
   // Read-only previews do not rewrite an active selection on every editor update.
   if(entry.rawTitle!==draft.title){entry.title.value=draft.title;entry.rawTitle=draft.title}if(entry.rawNote!==draft.note){entry.note.value=draft.note;entry.rawNote=draft.note}
   entry.verify.hidden=!draft.needsRefresh;entry.move.hidden=!(draft.isNew&&missingParent);entry.resume.hidden=missingTopic||missingParent;
   for(const button of [entry.copy,entry.discard,entry.resume,entry.verify,entry.move]){button.disabled=busy||draft.saving;button.dataset.uiDisabled=String(draft.saving)}
  }
 };
 panel.refreshCanvasDrafts();return panel
}
function canvasDeleteGroup(group){if(isCanvasShapeSet(group)){canvasShapeDeleteSet(group);return}if(!canvasActionReady())return;const current=canvasScopeGroup(group.id);if(!current)return;if(!confirm('删除分组「'+current.title+'」？节点和位置都会保留。'))return;const next=clone(state);next.canvasGroups=next.canvasGroups.filter(item=>item.id!==current.id);void mutate(next,'分组已删除')}
function canvasWidth(topic){const width=Number(topic?.canvasW);return Number.isFinite(width)?Math.max(isCanvasShape(topic)?40:180,Math.min(isCanvasShape(topic)?8000:640,width)):260}
function canvasAncestors(parentId){const chain=[];let current=state.topics.find(topic=>topic.id===parentId);const seen=new Set();while(current&&!seen.has(current.id)){seen.add(current.id);chain.unshift(current);current=state.topics.find(topic=>topic.id===current.parentId)}return chain}
function canvasOpen(parentId,history=false){canvasDispose?.();canvasEditing='';if(!history)canvasForward=[];canvasParent=parentId||'';canvasSelected='';canvasSelection=new Set();canvasConnect=null;render(true)}
function canvasSelectTopic(topic,event){if(event?.shiftKey||event?.ctrlKey||event?.metaKey){if(canvasSelection.has(topic.id))canvasSelection.delete(topic.id);else canvasSelection.add(topic.id);canvasSelected=canvasSelection.has(topic.id)?topic.id:''}else{canvasSelection=new Set([topic.id]);canvasSelected=topic.id}render()}
function canvasRemoveTopics(ids,message){const doomed=new Set(ids);let changed=true;while(changed){changed=false;for(const topic of state.topics)if(topic.parentId&&doomed.has(topic.parentId)&&!doomed.has(topic.id)){doomed.add(topic.id);changed=true}}const next=clone(state);next.topics=next.topics.filter(topic=>!doomed.has(topic.id));next.edges=next.edges.filter(edge=>!doomed.has(edge.from)&&!doomed.has(edge.to));next.canvasGroups=(next.canvasGroups||[]).filter(group=>!doomed.has(group.parentId)&&!(isCanvasShapeSet(group)&&group.memberIds.length>0&&group.memberIds.every(id=>doomed.has(id))));for(const item of next.items)item.links=(item.links||[]).filter(link=>!doomed.has(link.topic));selected=doomed.has(selected)?null:selected;canvasSelection=new Set();canvasSelected='';return {next,doomed}}
function canvasDeleteSelection(){if(!canvasActionReady())return;const raw=canvasSelection.size?[...canvasSelection]:[canvasSelected].filter(Boolean),ids=canvasShapeModel?canvasShapeModel.expandCanvasShapeSelection(state,raw,canvasParent):raw;if(!ids.length)return;const topics=state.topics.filter(topic=>ids.includes(topic.id));if(!topics.length)return;if(topics.some(isCanvasShape)&&!canvasRequireShapes())return;if(!confirm('删除选中的 '+topics.length+' 个节点及其子节点？关联资料不会被删除。'))return;const {next,doomed}=canvasRemoveTopics(topics.map(topic=>topic.id));if(doomed.has(canvasParent))canvasParent='';void mutate(next,'选中的知识域已删除')}

const canvasShapeNames={rectangle:'矩形',ellipse:'椭圆',diamond:'菱形'};
function canvasShapeSetFor(id,workspace=state){return (workspace?.canvasGroups||[]).find(group=>isCanvasShapeSet(group)&&group.memberIds.includes(id))||null}
function canvasShapeChosenIds(fallback=''){const chosen=canvasSelection.has(fallback)?canvasChosenIds():fallback?[fallback]:canvasChosenIds();return canvasShapeModel.expandCanvasShapeSelection(state,chosen,canvasParent).filter(id=>isCanvasShape(state.topics.find(topic=>topic.id===id)))}
function canvasShapeDraftMetadata(draft){const value=draft.shapeMetadata;if(!value||!Object.hasOwn(canvasShapeNames,value.canvasShape))throw Error('图形类型无效');return {canvasShape:value.canvasShape,canvasW:Math.max(40,Math.min(8000,Math.round(value.canvasW))),canvasH:Math.max(40,Math.min(8000,Math.round(value.canvasH)))}}
function canvasInsertShape(kind,coords=null){
 if(!Object.hasOwn(canvasShapeNames,kind)||!canvasRequireShapes())return;
 const id=canvasCreateDraft('topic',coords,canvasParent,{preserveViewport:true,shape:kind});
 if(!id)return;
 // Shape insertion is itself the explicit save action. Use the existing editor's
 // revision checks and durable read-back, keeping the same draft and ID on error.
 const editor=document.querySelector('.canvas-new-draft[data-draft="'+id+'"] .canvas-inline-editor');
 if(editor?.isConnected&&canvasEditing===id)void editor.saveCanvasDraft?.()
}
function openCanvasShapeInsert(event){if(!canvasActionReady()||!canvasRequireShapes())return;event.preventDefault?.();event.stopPropagation?.();const coords=canvasRuntime?.newPosition?.()||{x:80,y:80},menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','插入图形');for(const [kind,label]of Object.entries(canvasShapeNames))menu.append(canvasMenuItem(label,()=>canvasInsertShape(kind,coords),'',kind==='ellipse'?'○':kind==='diamond'?'◇':'□'));showCanvasMenu(menu,event,'above')}
function canvasShapeMutation(action,message){if(!canvasActionReady()||!canvasRequireShapes())return;try{const next=action();if(next!==state)void mutate(next,message)}catch(error){notify(error.message,true)}}
function canvasCreateShapeSet(ids=canvasShapeChosenIds()){canvasShapeMutation(()=>canvasShapeModel.createCanvasShapeSet(state,{id:canvasRecordId(),memberIds:ids,parentId:canvasParent}),'图形已组合')}
function canvasUngroupShapeSet(group){canvasShapeMutation(()=>canvasShapeModel.ungroupCanvasShapeSet(state,group.id,canvasParent),'图形已解组')}
function canvasShapeOrder(ids,command){canvasShapeMutation(()=>canvasShapeModel.reorderCanvasShapes(state,ids,command,canvasParent),'图形层级已保存')}
function canvasShapeDeleteSet(group){if(!canvasActionReady()||!canvasRequireShapes())return;canvasSelection=new Set(group.memberIds);canvasSelected=group.memberIds[0]||'';canvasDeleteSelection()}
// Native shape geometry is SVG, never a rotated or clipped substitute for data.
function canvasPaintShape(host,topic){
 const ns='http://www.w3.org/2000/svg';let svg=host.querySelector(':scope > .canvas-shape-graphic');
 if(!svg){svg=document.createElementNS(ns,'svg');svg.setAttribute('class','canvas-shape-graphic');svg.setAttribute('aria-hidden','true');host.prepend(svg)}
 const width=canvasWidth(topic),height=canvasFixedHeight(topic)||140,style=canvasShapeModel.canvasShapeStyle(topic),tag=topic.canvasShape==='ellipse'?'ellipse':topic.canvasShape==='diamond'?'polygon':'rect';
 svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('preserveAspectRatio','none');
 let defs=svg.querySelector('defs'),clip=defs?.firstElementChild;
 if(!clip){defs=document.createElementNS(ns,'defs');clip=document.createElementNS(ns,'clipPath');clip.id='canvasShapeClip-'+uid();clip.setAttribute('clipPathUnits','userSpaceOnUse');defs.append(clip);svg.prepend(defs)}
 let contour=svg.querySelector(':scope > .canvas-shape-contour'),outline=clip.firstElementChild;
 if(!contour||contour.tagName!==tag){contour?.remove();contour=document.createElementNS(ns,tag);contour.setAttribute('class','canvas-shape-contour');svg.append(contour)}
 if(!outline||outline.tagName!==tag){outline=document.createElementNS(ns,tag);clip.replaceChildren(outline)}
 for(const node of [contour,outline]){
  if(tag==='ellipse'){node.setAttribute('cx',width/2);node.setAttribute('cy',height/2);node.setAttribute('rx',width/2);node.setAttribute('ry',height/2)}
  else if(tag==='polygon')node.setAttribute('points',`${width/2},0 ${width},${height/2} ${width/2},${height} 0,${height/2}`);
  else{node.setAttribute('x',0);node.setAttribute('y',0);node.setAttribute('width',width);node.setAttribute('height',height)}
 }
 // Clip a double-width centered stroke to the same full-box contour used by hits
 // and anchors. Miter joins can never paint outside the logical shape bounds.
 contour.setAttribute('clip-path',`url(#${clip.id})`);contour.setAttribute('fill',style.fill);contour.setAttribute('stroke',style.stroke);contour.setAttribute('stroke-width',style.strokeWidth*2);contour.setAttribute('stroke-dasharray',style.strokeStyle==='dashed'?`${Math.max(2,style.strokeWidth*4)} ${Math.max(2,style.strokeWidth*3)}`:'none');contour.setAttribute('pointer-events','all');
 host.dataset.shape=topic.canvasShape;
 const rgb=/^#[0-9a-f]{6}$/i.test(style.fill)?[1,3,5].map(index=>parseInt(style.fill.slice(index,index+2),16)/255):null,luminance=rgb?.map(value=>value<=.04045?value/12.92:Math.pow((value+.055)/1.055,2.4));host.style.setProperty('--canvas-shape-ink',luminance?(luminance[0]*.2126+luminance[1]*.7152+luminance[2]*.0722>.179?'#000000':'#FFFFFF'):'var(--text)');
}
function canvasShapeProperties(ids,{editContent=false,returnToReading=false}={}){
 if(!canvasActionReady()||!canvasRequireShapes())return;const first=state.topics.find(topic=>topic.id===ids[0]);if(!isCanvasShape(first))return;
 const parentId=first.parentId||'',expanded=canvasShapeModel.expandCanvasShapeSelection(state,ids,parentId),records=expanded.map(id=>state.topics.find(topic=>topic.id===id));if(records.some(topic=>!isCanvasShape(topic)||(topic.parentId||'')!==parentId))return;
 const owner=sessionUser?.id,epoch=sessionEpoch,navigation=canvasNoteNavigation,signatures=new Map(records.map(topic=>[topic.id,JSON.stringify(topic)])),inputs={},displayed={},style=canvasShapeModel.canvasShapeStyle(first),single=records.length===1&&!canvasShapeSetFor(first.id);
 const currentModal=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired&&navigation===canvasNoteNavigation&&editing===submit&&$('#editor').open;
 const submit=async()=>{
  if(!currentModal()||!canvasActionReady()||!canvasShapesSupported())throw Error('画布或账号已变化，请重新打开图形');
  const liveExpanded=canvasShapeModel.expandCanvasShapeSelection(state,ids,parentId);if(liveExpanded.length!==expanded.length||liveExpanded.some(id=>!signatures.has(id)))throw Error('图形组合已有变化，请重新打开');
  for(const [id,signature]of signatures){const live=state.topics.find(topic=>topic.id===id);if(!live||JSON.stringify(live)!==signature)throw Error('图形已有更新，请重新打开')}
  const patch={};for(const key of ['canvasFill','canvasStroke','canvasStrokeWidth','canvasStrokeStyle'])if(inputs[key].value!==displayed[key])patch[key]=key==='canvasStrokeWidth'?Number(inputs[key].value):inputs[key].value.trim();
  let next=Object.keys(patch).length?canvasShapeModel.styleCanvasShapes(state,expanded,patch,parentId):state;
  if(single&&(inputs.canvasW.value!==displayed.canvasW||inputs.canvasH.value!==displayed.canvasH))next=canvasShapeModel.resizeCanvasShape(next,first.id,Number(inputs.canvasW.value),Number(inputs.canvasH.value),parentId);
  if(editContent){const changed=['title','note'].filter(key=>inputs[key].value!==displayed[key]);if(changed.length){next=clone(next);const saved=next.topics.find(topic=>topic.id===first.id);for(const key of changed)saved[key]=key==='title'?inputs[key].value.trim():inputs[key].value;if(!saved.title)throw Error('请输入图形标签')}}
  const form=$('#editForm'),fieldLocks=[...form.querySelectorAll('input,textarea,select')].map(input=>{const property=input.tagName==='SELECT'||input.type==='color'?'disabled':'readOnly';return {input,property,previous:input[property]}});
  for(const {input,property}of fieldLocks)input[property]=true;
  let saved=false;
  try{saved=next===state||await mutate(next,'图形已保存')}
  finally{if(owner===sessionUser?.id&&epoch===sessionEpoch&&editing===submit&&$('#editForm')===form)for(const {input,property,previous}of fieldLocks)if(input.isConnected&&input.form===form)input[property]=previous}
  if(saved&&currentModal()){if(returnToReading)topicReader(state.topics.find(topic=>topic.id===first.id));else $('#editor').close()}
 };
 openEditor(editContent?'编辑图形':'图形样式',submit);
 if(editContent){inputs.title=field('title','图形标签',first.title,'text',true);inputs.title.required=true;inputs.title.maxLength=300;inputs.note=field('note','备注',first.note,'textarea',true)}
 inputs.canvasFill=field('canvasFill','填充',style.fill);inputs.canvasStroke=field('canvasStroke','描边',style.stroke);
 for(const key of ['canvasFill','canvasStroke']){const input=inputs[key],wrapper=el('span','canvas-shape-paint-input'),picker=el('input'),clear=btn('无',()=>{input.value='none'},'outline');input.maxLength=7;input.pattern='none|#[0-9a-fA-F]{6}';input.required=true;input.setAttribute('aria-label',key==='canvasFill'?'填充颜色（#RRGGBB 或 none）':'描边颜色（#RRGGBB 或 none）');picker.type='color';picker.value=/^#[0-9a-f]{6}$/i.test(input.value)?input.value:'#ffffff';picker.setAttribute('aria-label',key==='canvasFill'?'选择填充颜色':'选择描边颜色');picker.oninput=()=>{input.value=picker.value};input.oninput=()=>{if(/^#[0-9a-f]{6}$/i.test(input.value))picker.value=input.value};input.parentNode.append(wrapper);wrapper.append(picker,input,clear)}
 inputs.canvasStrokeWidth=field('canvasStrokeWidth','描边粗细',style.strokeWidth,'number');inputs.canvasStrokeWidth.min='0';inputs.canvasStrokeWidth.max='16';inputs.canvasStrokeWidth.step='.5';inputs.canvasStrokeWidth.required=true;
 inputs.canvasStrokeStyle=selectField('canvasStrokeStyle','线型',[['solid','实线'],['dashed','虚线']],style.strokeStyle);
 if(single)for(const [key,label,value]of [['canvasW','宽度',first.canvasW],['canvasH','高度',first.canvasH]]){inputs[key]=field(key,label,value,'number');inputs[key].min='40';inputs[key].max='8000';inputs[key].step='1';inputs[key].required=true}
 for(const [key,input]of Object.entries(inputs))displayed[key]=input.value;
 if(returnToReading)editorReturn=()=>topicReader(state.topics.find(topic=>topic.id===first.id)||first)
}
function appendCanvasShapeOrder(menu,ids){menu.append(el('div','canvas-menu-sep'));for(const [command,label]of [['front','置于图形顶层'],['forward','上移一层图形'],['backward','下移一层图形'],['back','置于图形底层']])menu.append(canvasMenuItem(label,()=>canvasShapeOrder(ids,command)))}
function openCanvasShapeMenu(event,topic){
 if(!canvasActionReady())return;event.preventDefault();event.stopPropagation();const ids=canvasShapeChosenIds(topic.id),set=canvasShapeSetFor(topic.id),menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','图形操作');
 menu.append(canvasMenuItem('编辑标签',()=>canvasEditTopic(topic),'','✎'),canvasMenuItem('图形样式',()=>canvasShapeProperties(ids),'','◐'),canvasMenuItem('从这里连接',()=>{canvasConnect=topic.id;render()},'','↗'));
 if(canvasChildren(topic.id).length)menu.append(canvasMenuItem('进入子图',()=>canvasOpen(topic.id),'','↗'));
 canvasAppendNoteMenu(menu,topic);
 if(set)menu.append(canvasMenuItem('解组',()=>canvasUngroupShapeSet(set),'','▦'));else if(ids.length>1)menu.append(canvasMenuItem('组合图形',()=>canvasCreateShapeSet(ids),'','▦'));
 appendCanvasArrange(menu,event);appendCanvasShapeOrder(menu,ids);menu.append(el('div','canvas-menu-sep'),canvasMenuItem('删除所选图形',()=>{canvasSelection=new Set(ids);canvasSelected=topic.id;canvasDeleteSelection()},true,'🗑'));showCanvasMenu(menu,event)
}
function openCanvasShapeSetMenu(event,group){
 if(!canvasActionReady())return;event.preventDefault();event.stopPropagation();const current=canvasScopeGroup(group.id);if(!isCanvasShapeSet(current))return;const menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','图形组合操作');
 menu.append(canvasMenuItem('重命名组合',()=>canvasGroupTitle(current),'','✎'),canvasMenuItem('组合样式',()=>canvasShapeProperties(current.memberIds),'','◐'),canvasMenuItem('解组',()=>canvasUngroupShapeSet(current),'','▦'));appendCanvasArrange(menu,event);appendCanvasShapeOrder(menu,current.memberIds);menu.append(el('div','canvas-menu-sep'),canvasMenuItem('删除组合及图形',()=>canvasShapeDeleteSet(current),true,'🗑'));showCanvasMenu(menu,event)
}

function canvasAddNode(){canvasCreateDraft('note')}
function canvasAddFile(kind){canvasCreateDraft(kind)}
function canvasDownload(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([text],{type:type+';charset=utf-8'})),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove?.();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function canvasExportJSON(){
 if(!canvasActionReady())return;
 const parent=state.topics.find(topic=>topic.id===canvasParent),topics=canvasChildren(canvasParent),groups=canvasGroups(canvasParent,canvasGeometryView(state)).sort((a,b)=>b.w*b.h-a.w*a.h),integer=value=>Math.round(value);
 if(!canvasConfirmExport(topics))return;
 const prepared=canvasRuntime?.prepareExport?.(),boxes=prepared?topics.map(topic=>canvasRuntime.exportBox(topic.id)):[];
 if(!prepared||boxes.some(box=>!box)){notify('画布尚未显示完成，请稍后重试导出',true);return}
 // Keep topic IDs for edge references; reserve originals before allocating IDs
 // for legacy group collisions. Node and edge ID namespaces are separate.
 const allocateIds=(originals,used=new Set())=>{const reserved=new Set(originals);let serial=1;return(id,kind)=>{if(typeof id==='string'&&!used.has(id)){used.add(id);return id}let next;do{next='knowhow-'+kind+'-'+serial++}while(used.has(next)||reserved.has(next));used.add(next);return next}};
 const ids=new Set(topics.map(topic=>topic.id)),nodeId=allocateIds([...ids,...groups.map(group=>group.id)],new Set(ids));
 const nodes=groups.map(group=>({id:nodeId(group.id,'group'),type:'group',...canvasExportLabel(group,group.title),x:integer(group.x),y:integer(group.y),width:integer(group.w),height:integer(group.h),...(group.color?{color:group.color}:{})}));
 topics.forEach((topic,index)=>{const box=boxes[index];nodes.push({id:topic.id,...canvasExportNodeContent(topic),x:integer(box.x),y:integer(box.y),width:integer(box.w),height:integer(box.h),...(topic.canvasColor?{color:topic.canvasColor}:{})})});
 const visibleEdges=state.edges.filter(edge=>ids.has(edge.from)&&ids.has(edge.to)),edgeId=allocateIds(visibleEdges.map(edge=>edge.id));
 const edges=visibleEdges.map(edge=>({id:edgeId(edge.id,'edge'),fromNode:edge.from,toNode:edge.to,...canvasExportLabel(edge,canvasEdgeLabel(edge)),...canvasExportEdgePorts(edge)}));canvasDownload((parent?.title||'知识域')+'.canvas',JSON.stringify({nodes,edges},null,2),'application/json')
}
function canvasExportMarkdown(){
 if(!canvasActionReady())return;
 const parent=state.topics.find(topic=>topic.id===canvasParent),byParent=new Map();
 for(const topic of state.topics){const id=topic.parentId||'';if(!byParent.has(id))byParent.set(id,[]);byParent.get(id).push(topic)}
 const topics=byParent.get(canvasParent)||[],rows=[],stack=topics.map(topic=>({topic,level:2})).reverse();
 while(stack.length){const row=stack.pop();rows.push(row);const children=byParent.get(row.topic.id)||[];for(let index=children.length-1;index>=0;index--)stack.push({topic:children[index],level:Math.min(row.level+1,6)})}
 const exported=rows.map(row=>row.topic),scope=parent?[parent,...exported]:exported;
 if(!canvasConfirmExport(scope,{parentIds:[canvasParent,...exported.map(topic=>topic.id)],format:'markdown'}))return;
 const lines=parent?.canvasText===true?[]:['# '+(parent?.title||'知识域'),''];if(parent?.note)lines.push(parent.note,'');
 for(const {topic,level}of rows){if(topic.canvasText!==true)lines.push('#'.repeat(level)+' '+topic.title);if(topic.note)lines.push('',topic.note);lines.push('')}
 const ids=new Set(topics.map(topic=>topic.id)),index=new Map(state.topics.map(topic=>[topic.id,topic])),related=state.edges.filter(edge=>ids.has(edge.from)&&ids.has(edge.to));
 if(related.length){lines.push('## 关系','');for(const edge of related)lines.push('- '+index.get(edge.from)?.title+' → '+canvasEdgeLabel(edge)+' → '+index.get(edge.to)?.title)}
 canvasDownload((parent?.title||'知识域')+'.md',lines.join('\n'),'text/markdown')
}
function canvasDeleteTopic(topic){
 if(isCanvasShape(topic)&&!canvasRequireShapes())return;
 const set=canvasShapeSetFor(topic.id);if(set){canvasSelection=new Set(set.memberIds);canvasSelected=topic.id;canvasDeleteSelection();return}
 if(!canvasActionReady()||!confirm('删除「'+topic.title+'」及其子节点？关联资料不会被删除。'))return;
 const {next,doomed}=canvasRemoveTopics([topic.id]);
 if(doomed.has(canvasParent))canvasParent=topic.parentId||'';
 void mutate(next,'知识域已删除');
}
let canvasMenu=null;
function closeCanvasMenu(restoreFocus=false){const menu=canvasMenu;canvasMenu=null;if(!menu)return;menu._dispose?.();menu.remove();if(restoreFocus&&menu._returnFocus?.isConnected)menu._returnFocus.focus?.({preventScroll:true})}
function showCanvasMenu(menu,event,placement='point'){
 closeCanvasMenu();menu.style.left='8px';menu.style.top='8px';document.body.append(menu);
 const box=menu.getBoundingClientRect(),anchor=event.currentTarget?.getBoundingClientRect?.(),gap=8;
 let x=Number.isFinite(event.clientX)?event.clientX:anchor?.left||gap,y=Number.isFinite(event.clientY)?event.clientY:anchor?.bottom||gap;
 if(anchor&&placement!=='point'){
  const above=anchor.top-box.height-gap,below=anchor.bottom+gap;
  x=placement==='above'?anchor.left:anchor.right-box.width;
  y=placement==='above'?(above>=gap?above:below):(below+box.height<=innerHeight-gap?below:above);
 }else{if(x+box.width>innerWidth-gap)x-=box.width;if(y+box.height>innerHeight-gap)y-=box.height}
 menu.style.left=Math.max(gap,Math.min(x,innerWidth-box.width-gap))+'px';menu.style.top=Math.max(gap,Math.min(y,innerHeight-box.height-gap))+'px';
 mountCanvasMenu(menu,event.currentTarget||document.activeElement)
}
function mountCanvasMenu(menu,source=document.activeElement){
 canvasMenu=menu;menu._returnFocus=source?.isConnected?source:document.activeElement;
 const items=[...menu.querySelectorAll('button:not(:disabled)')];let typed='',typedAt=0;
 const focusItem=index=>{if(!items.length)return;const selected=(index+items.length)%items.length;items.forEach((item,i)=>item.tabIndex=i===selected?0:-1);items[selected].focus({preventScroll:true});const box=items[selected].getBoundingClientRect(),frame=menu.getBoundingClientRect();if(box.top<frame.top+6)menu.scrollTop-=frame.top+6-box.top;else if(box.bottom>frame.bottom-6)menu.scrollTop+=box.bottom-frame.bottom+6};
 items.forEach(item=>{item.setAttribute('role','menuitem');item.tabIndex=-1});
 menu.onkeydown=event=>{if(event.isComposing)return;const index=items.indexOf(document.activeElement);if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeCanvasMenu(true)}else if(event.key==='Tab'){event.preventDefault();event.stopPropagation();closeCanvasMenu(true)}else if(['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'].includes(event.key)){event.preventDefault();event.stopPropagation();focusItem(event.key==='Home'?0:event.key==='End'?items.length-1:index+(['ArrowUp','ArrowLeft'].includes(event.key)?-1:1))}else if(event.key.length===1&&event.key.trim()&&!event.ctrlKey&&!event.metaKey&&!event.altKey){const now=Date.now(),key=event.key.normalize('NFKC').toLocaleLowerCase();typed=now-typedAt<700?typed+key:key;typedAt=now;const prefix=[...typed].every(char=>char===key)?key:typed,start=prefix.length===1?index+1:Math.max(0,index);for(let offset=0;offset<items.length;offset++){const candidate=(start+offset+items.length)%items.length,label=items[candidate].textContent.normalize('NFKC').trim().replace(/^[^\p{L}\p{N}]+/u,'').toLocaleLowerCase();if(label.startsWith(prefix)){event.preventDefault();event.stopPropagation();focusItem(candidate);break}}}};
 const outside=event=>{if(!menu.contains(event.target))closeCanvasMenu()},blur=()=>closeCanvasMenu(),resize=()=>closeCanvasMenu(true);
 document.addEventListener('pointerdown',outside,true);window.addEventListener('blur',blur);window.addEventListener('resize',resize);menu._dispose=()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('blur',blur);window.removeEventListener('resize',resize)};
 const initial=menu.classList.contains('canvas-palette-menu')?items.findIndex(item=>item.getAttribute('aria-current')==='true'):0;focusItem(Math.max(0,initial))
}
function canvasKeyboardMenuEvent(event,element,centred=false){const box=element.getBoundingClientRect();return {clientX:box.left+(centred?box.width/2:Math.min(24,box.width/2)),clientY:box.top+(centred?box.height/2:Math.min(24,box.height/2)),target:element,currentTarget:element,preventDefault:()=>event.preventDefault(),stopPropagation:()=>event.stopPropagation()}}
function canvasMenuItem(label,action,danger=false,icon=''){const runtime=canvasRuntime,item=btn('',()=>{if(runtime!==canvasRuntime||!canvasActionReady())return;closeCanvasMenu(true);action()},'canvas-context-item'+(danger?' danger':''));item.setAttribute('role','menuitem');if(icon)item.append(el('span','canvas-menu-icon',icon));item.append(el('span','canvas-menu-label',label));return item}
function appendCanvasArrange(menu,event){
 if((canvasRuntime?.arrangementCount?.()||0)<2)return;
 menu.append(canvasMenuItem('对齐与分布',()=>openCanvasArrange(event),'','☷'))
}
function openCanvasArrange(event){
 if(!canvasActionReady())return;
 const menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','对齐与分布');
 const count=canvasRuntime?.arrangementCount?.()||0;if(count<2)return;
 for(const [command,label]of [['left','左对齐'],['centerX','水平居中'],['right','右对齐'],['top','顶端对齐'],['centerY','垂直居中'],['bottom','底端对齐'],['spaceX','水平等间距'],['spaceY','垂直等间距']]){
  if(command==='spaceX')menu.append(el('div','canvas-menu-sep'));
  const item=canvasMenuItem(label,()=>canvasRuntime?.arrange?.(command));item.disabled=count<(command.startsWith('space')?3:2);menu.append(item)
 }
 showCanvasMenu(menu,event)
}
function canvasColor(topic,color){if(!canvasActionReady())return;const next=clone(state),target=next.topics.find(item=>item.id===topic.id);if(!target||(target.canvasColor||'')===color)return;target.canvasColor=color;void mutate(next,'节点颜色已更新')}
function canvasCentre(){const rect=document.querySelector('.canvas-viewport')?.getBoundingClientRect?.();return {x:(rect?.width||900)/2,y:(rect?.height||480)/2}}
function canvasFocus(topic){
 if(canvasRuntime?.focus){canvasRuntime.focus(topic.id);return}
 const index=Math.max(0,canvasChildren(topic.parentId||'').findIndex(item=>item.id===topic.id)),point=canvasPosition(topic,index),zoom=Math.max(.55,Math.min(1.2,canvasViewport.zoom)),centre=canvasCentre();
 canvasViewport={zoom,x:centre.x-(point.x+canvasWidth(topic)/2)*zoom,y:centre.y-(point.y+64)*zoom};canvasSelected=topic.id;canvasSelection=new Set([topic.id]);render()
}
function openCanvasPalette(event,topic){if(isCanvasShape(topic)){canvasShapeProperties(canvasShapeChosenIds(topic.id));return}if(!canvasActionReady())return;event.preventDefault?.();event.stopPropagation?.();closeCanvasMenu();const menu=el('aside','canvas-context-menu canvas-palette-menu');menu.setAttribute('role','menu');const palette=el('div','canvas-palette');for(const color of ['','#f7e8a4','#cfe8ff','#d9f2d9','#f6d5e8','#e5dcff']){const chosen=(state.topics.find(item=>item.id===topic.id)?.canvasColor||'')===color,swatch=el('button','canvas-swatch'+(chosen?' active':''));swatch.type='button';swatch.title=color?'设置颜色':'清除颜色';swatch.setAttribute('aria-label',(color?'设置颜色':'清除颜色')+(chosen?'，当前颜色':''));if(chosen)swatch.setAttribute('aria-current','true');swatch.style.background=color||'transparent';swatch.onclick=()=>{closeCanvasMenu(true);canvasColor(topic,color)};palette.append(swatch)}menu.append(palette);showCanvasMenu(menu,event,'above')}
function openCanvasMenu(event,topic){
 if(isCanvasShape(topic)){openCanvasShapeMenu(event,topic);return}
 if(!canvasActionReady())return;event.preventDefault();event.stopPropagation();closeCanvasMenu();const menu=el('aside','canvas-context-menu canvas-file-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','节点操作');
 menu.append(canvasMenuItem('聚焦当前节点',()=>canvasFocus(topic),'','⌖'),canvasMenuItem('进入子图',()=>canvasOpen(topic.id),'','▣'),canvasMenuItem('编辑节点',()=>canvasEditTopic(topic),'','✎'),el('div','canvas-menu-sep'),canvasMenuItem('新建子图',()=>canvasCreateDraft('canvas',null,topic.id),'','＋'),canvasMenuItem('从这里连接',()=>{canvasConnect=topic.id;render()},'','↗'),el('div','canvas-menu-sep'),canvasMenuItem('复制节点 ID',()=>{Promise.resolve().then(()=>navigator.clipboard.writeText(topic.id)).then(()=>notify('已复制节点 ID'),()=>notify('无法复制',true))},'','⧉'),canvasMenuItem('移除',()=>canvasDeleteTopic(topic),true,'🗑'));
 canvasAppendNoteMenu(menu,topic);appendCanvasArrange(menu,event);
 const memberGroup=canvasMemberOwner(topic.id);if(memberGroup)menu.append(canvasMenuItem('从「'+memberGroup.title+'」移出所选节点',()=>canvasChangeGroupMembers(memberGroup.id,'remove',canvasChosenIds()),'','−'));
 const palette=el('div','canvas-palette');palette.setAttribute('role','group');palette.setAttribute('aria-label','节点颜色');for(const color of ['','#f7e8a4','#cfe8ff','#d9f2d9','#f6d5e8','#e5dcff']){const chosen=(state.topics.find(item=>item.id===topic.id)?.canvasColor||'')===color,swatch=el('button','canvas-swatch'+(chosen?' active':''));swatch.type='button';swatch.title=color?'设置颜色':'清除颜色';swatch.setAttribute('aria-label',(color?'设置颜色':'清除颜色')+(chosen?'，当前颜色':''));if(chosen)swatch.setAttribute('aria-current','true');swatch.style.background=color||'transparent';swatch.onclick=()=>{closeCanvasMenu(true);canvasColor(topic,color)};palette.append(swatch)}menu.append(palette);
 showCanvasMenu(menu,event)
}
function deleteCanvasEdge(edge){if(canvasReconnectPending(edge.id)){if(canvasRuntime?.reconnectEdge)canvasRuntime.reconnectEdge(edge.id);else notify('请返回画布核对这条连线的端点修改',true);return}if(!canvasActionReady()||!confirm('删除这条关系？'))return;const next=clone(state);next.edges=next.edges.filter(item=>item.id!==edge.id);void mutate(next,'关系已删除')}
function openCanvasEdgeMenu(event,edge,guard=null){if(!canvasActionReady()||(guard&&!guard()))return;event.preventDefault();event.stopPropagation();closeCanvasMenu();const menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','关系操作');menu.append(canvasMenuItem('更换起点',()=>canvasRuntime?.reconnectEdge?.(edge.id,'from'),'','↶'),canvasMenuItem('更换终点',()=>canvasRuntime?.reconnectEdge?.(edge.id,'to'),'','↷'),canvasMenuItem('编辑标签',()=>canvasRuntime?.editEdgeLabel?.(edge.id),'','✎'),canvasMenuItem('编辑关系',()=>{const live=state.edges.find(item=>item.id===edge.id);if(live)edgeEditor(live,null,null,null,guard)},'','↔'),canvasMenuItem('删除关系',()=>{const live=state.edges.find(item=>item.id===edge.id);if(live)deleteCanvasEdge(live)},true,'🗑'));showCanvasMenu(menu,event)}
function openCanvasGroupMenu(event,group){if(isCanvasShapeSet(group)){openCanvasShapeSetMenu(event,group);return}if(!canvasActionReady())return;event.preventDefault();event.stopPropagation();closeCanvasMenu();const menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','分组操作');const current=canvasScopeGroup(group.id);if(!current)return;const ids=canvasChosenIds(),explicit=canvasHasMembers(current),transfers=ids.some(id=>{const owner=canvasMemberOwner(id);return owner&&owner.id!==current.id});
 menu.append(canvasMenuItem(canvasSourceGroup(current)?'编辑分组标签':'重命名分组',()=>canvasGroupTitle(current),'','✎'));
 if(explicit){
  menu.append(canvasMenuItem('选择成员（'+current.memberIds.length+'）',()=>canvasSelectGroupMembers(current.id),'','▦'));
  if(ids.some(id=>!current.memberIds.includes(id)))menu.append(canvasMenuItem(transfers?'将所选节点转入此组':'将所选节点加入此组',()=>canvasChangeGroupMembers(current.id,'add',ids),'','＋'));
  if(ids.some(id=>current.memberIds.includes(id)))menu.append(canvasMenuItem('将所选节点移出此组',()=>canvasChangeGroupMembers(current.id,'remove',ids),'','−'));
 }else menu.append(canvasMenuItem(ids.length?'将所选 '+ids.length+' 个设为成员':'设为成员分组（空组）',()=>canvasChangeGroupMembers(current.id,'adopt',ids),'','▦'));
 menu.append(canvasMenuItem('删除分组',()=>canvasDeleteGroup(current),true,'🗑'));const palette=el('div','canvas-palette');palette.setAttribute('role','group');palette.setAttribute('aria-label','分组颜色');for(const color of ['','#f7e8a4','#cfe8ff','#d9f2d9','#f6d5e8','#e5dcff']){const swatch=el('button','canvas-swatch'+((group.color||'')===color?' active':''));swatch.type='button';swatch.title=color?'设置颜色':'清除颜色';swatch.setAttribute('aria-label',color?'设置分组颜色':'清除分组颜色');swatch.setAttribute('aria-pressed',String((group.color||'')===color));swatch.style.background=color||'transparent';swatch.onclick=()=>{closeCanvasMenu(true);canvasGroupColor(group,color)};palette.append(swatch)}menu.append(palette);showCanvasMenu(menu,event)}
// View-only relationship model for the classic ui/app.js script.
// Never persist this model: edge, topic and topicIndex values are source references.
// Rebuild after a topic/edge snapshot changes. All writes below are to local objects.
function canvasResolveScope(topics,edges,parentId=''){
 const sourceTopics=Array.isArray(topics)?topics:[],sourceEdges=Array.isArray(edges)?edges:[];
 const scopeId=parentId||'',topicIndex=new Map(),children=new Map(),childCounts=new Map();
 for(const topic of sourceTopics){
  if(!topic||typeof topic.id!=='string'||!topic.id||topicIndex.has(topic.id))continue;
  topicIndex.set(topic.id,topic);
  const parent=topic.parentId||'';
  if(!children.has(parent))children.set(parent,[]);
  children.get(parent).push(topic);
  childCounts.set(parent,(childCounts.get(parent)||0)+1);
 }
 const parent=topicIndex.get(scopeId)||null,scopeValid=!scopeId||Boolean(parent);
 const visibleTopics=scopeValid?(children.get(scopeId)||[]).slice():[];
 const included=new Set(),cardForTopic=new Map(),queue=[];
 if(scopeId&&scopeValid)included.add(scopeId);
 for(const topic of visibleTopics){
  if(included.has(topic.id))continue;
  included.add(topic.id);cardForTopic.set(topic.id,topic.id);queue.push(topic.id);
 }
 // Breadth-first indexing visits each descendant once, even for malformed cycles.
 for(let index=0;index<queue.length;index++){
  const id=queue[index],cardId=cardForTopic.get(id);
  for(const child of children.get(id)||[]){
   if(included.has(child.id))continue;
   included.add(child.id);cardForTopic.set(child.id,cardId);queue.push(child.id);
  }
 }
 const pathNodes=new Map(),endpointIndex=new Map();
 // Shared parent links take O(topics) space, not O(sum of all ancestor depths).
 // Invalid hierarchy data is bounded and marked incomplete rather than repaired.
 function pathFor(id){
  if(pathNodes.has(id))return pathNodes.get(id);
  const pending=[],seen=new Set();let current=id,base=null,issue=null;
  while(current){
   if(pathNodes.has(current)){base=pathNodes.get(current);issue=base.issue;break}
   if(seen.has(current)){issue='cycle';break}
   const topic=topicIndex.get(current);
   if(!topic){issue='missing-topic';break}
   seen.add(current);pending.push(topic);current=topic.parentId||'';
  }
  for(let index=pending.length-1;index>=0;index--){
   const topic=pending[index];
   base={id:topic.id,title:topic.title,parent:base,depth:(base?.depth||0)+1,complete:!issue,issue};
   pathNodes.set(topic.id,base);
  }
  return pathNodes.get(id)||null;
 }
 // Endpoint metadata always names the REAL topic. Only cardId is projected.
 // Breadcrumbs are lazy and memoized per endpoint; accessing them is iterative.
 function resolveEndpoint(id){
  if(endpointIndex.has(id))return endpointIndex.get(id);
  const topic=topicIndex.get(id)||null,actualParent=topic?.parentId||'';
  const cardId=cardForTopic.get(id)||null;
  const kind=!topic?'missing':scopeId&&id===scopeId?'scope':cardId?(cardId===id?'direct':'projected'):'external';
  let breadcrumbTopics=null,breadcrumbText=null;
  function readBreadcrumbTopics(){
   if(breadcrumbTopics)return breadcrumbTopics;
   const result=[];
   for(let path=pathFor(id);path;path=path.parent)result.push({id:path.id,title:path.title});
   result.reverse();breadcrumbTopics=result;return result;
  }
  const endpoint={
   kind,key:JSON.stringify(cardId?['card',cardId]:[kind,id]),cardId,
   topicId:id,title:topic?.title||'',parentId:actualParent,topic,
   reveal:topic&&actualParent!==id&&(!actualParent||topicIndex.has(actualParent))?{parentId:actualParent,topicId:id}:null,
   get path(){return pathFor(id)},
   get breadcrumbTopics(){return readBreadcrumbTopics()},
   get breadcrumb(){
    if(breadcrumbText===null)breadcrumbText=readBreadcrumbTopics().map(part=>part.title).join(' / ');
    return breadcrumbText;
   },
   get breadcrumbComplete(){return Boolean(pathFor(id)?.complete)}
  };
  endpointIndex.set(id,endpoint);return endpoint;
 }
 const relationships=[],drawableEdges=[],referenceEdges=[],relationshipIndex=new Map();
 const internalByCard=new Map(),relationshipsByCard=new Map(),drawableByCard=new Map(),laneBuckets=new Map();
 const referenceEndpoints=[],referenceIds=new Set();
 for(let sourceIndex=0;sourceIndex<sourceEdges.length;sourceIndex++){
  const edge=sourceEdges[sourceIndex];
  if(!edge||!scopeValid)continue;
  // Root includes every edge. Nested scopes include edges incident to themselves
  // or any descendant, including edges whose other endpoint is outside the scope.
  if(scopeId&&!included.has(edge.from)&&!included.has(edge.to))continue;
  const fromAnchor=resolveEndpoint(edge.from),toAnchor=resolveEndpoint(edge.to);
  const fromCard=fromAnchor.cardId,toCard=toAnchor.cardId;
  const internal=Boolean(fromCard&&toCard&&fromCard===toCard);
  const drawable=Boolean(fromCard&&toCard&&!internal);
  const firstCard=drawable?(fromCard<toCard?fromCard:toCard):null;
  const secondCard=drawable?(fromCard<toCard?toCard:fromCard):null;
  const pairKey=drawable?JSON.stringify([firstCard,secondCard]):null;
  const record={
   edgeId:edge.id,from:edge.from,to:edge.to,edge,sourceIndex,fromAnchor,toAnchor,
   drawable,internal,
   presentation:internal?'internal':drawable?(fromAnchor.kind==='direct'&&toAnchor.kind==='direct'?'direct':'projected'):'reference',
   internalCardId:internal?fromCard:null,
   pairKey,laneKey:drawable?JSON.stringify([firstCard,secondCard,edge.id]):null,
   laneIndex:null,laneCount:0,laneOffset:0,laneDirection:drawable?(fromCard===firstCard?1:-1):0
  };
  relationships.push(record);relationshipIndex.set(edge.id,record);
  // A collapsed relation belongs to its card only once, not once per endpoint.
  for(const cardId of new Set([fromCard,toCard])){
   if(!cardId)continue;
   if(!relationshipsByCard.has(cardId))relationshipsByCard.set(cardId,[]);
   relationshipsByCard.get(cardId).push(record);
   if(drawable){
    if(!drawableByCard.has(cardId))drawableByCard.set(cardId,[]);
    drawableByCard.get(cardId).push(record);
   }
  }
  if(internal){
   if(!internalByCard.has(fromCard))internalByCard.set(fromCard,[]);
   internalByCard.get(fromCard).push(record);
  }else if(drawable){
   drawableEdges.push(record);
   if(!laneBuckets.has(pairKey))laneBuckets.set(pairKey,[]);
   laneBuckets.get(pairKey).push(record);
  }else referenceEdges.push(record);
  for(const endpoint of [fromAnchor,toAnchor]){
   if(endpoint.cardId||referenceIds.has(endpoint.topicId))continue;
   referenceIds.add(endpoint.topicId);referenceEndpoints.push(endpoint);
  }
 }
 // Sort a private bucket copy, never the source arrays or displayed row order.
 // Code-unit ID ordering is locale-independent and stable across array reordering.
 for(const bucket of laneBuckets.values()){
  const ordered=bucket.slice().sort((a,b)=>a.edgeId<b.edgeId?-1:a.edgeId>b.edgeId?1:a.sourceIndex-b.sourceIndex);
  for(let index=0;index<ordered.length;index++){
   const record=ordered[index];record.laneIndex=index;record.laneCount=ordered.length;
   record.laneOffset=(index-(ordered.length-1)/2)*48;
  }
 }
 const internalGroups=[];
 for(const topic of visibleTopics){
  const list=internalByCard.get(topic.id);
  if(list?.length)internalGroups.push({cardId:topic.id,topic,count:list.length,relationships:list});
 }
 return {
  parentId:scopeId,parent,scopeValid,topics:visibleTopics,topicIndex,childCounts,
  relationships,relationshipIndex,drawableEdges,referenceEdges,referenceEndpoints,
  internalGroups,internalByCard,relationshipsByCard,drawableByCard,
  endpointIndex,resolveEndpoint
 };
}

function legacyMap(p){
 closeCanvasMenu();
 if(canvasParent&&!state.topics.some(topic=>topic.id===canvasParent)){canvasParent='';canvasSyncMemory()}
 const owner=sessionUser?.id,epoch=sessionEpoch,parentId=canvasParent;
 // Revision checks serialize individual graph records only, never all workspace
 // data or a second whole-graph string. No serialization occurs on pointer frames.
 const graphVersion=workspace=>[workspace.topics,workspace.edges,workspace.canvasGroups||[]].map(records=>records.map(record=>JSON.stringify(record)));
 const sameGraph=(a,b)=>a.every((records,index)=>records.length===b[index].length&&records.every((record,i)=>record===b[index][i]));
 const shown=canvasGeometryView(state);
 let graphSnapshot=graphVersion(shown),sourceState=state,sourceRevision=revision,reconciling=false,graphGeneration=0;
 let scope=canvasResolveScope(shown.topics,shown.edges,parentId),{topicIndex,childCounts}=scope;
 let parent=scope.parent,topics=scope.topics,groups=canvasGroups(parentId,shown).map(group=>({...group})).sort((a,b)=>b.w*b.h-a.w*a.h);
 const positions=new Map(topics.map((topic,index)=>[topic.id,canvasPosition(topic,index)])),sizes=new Map(topics.map(topic=>[topic.id,{w:canvasWidth(topic),h:canvasFixedHeight(topic)??240}]));
 const cards=new Map(),groupFrames=new Map(),groupIndex=new Map(groups.map(group=>[group,group])),edgeNodes=new Map(),adjacent=new Map(),miniNodes=new Map(),miniGroups=new Map();
 // Only geometry uses projected card IDs. Every action below keeps the source edge.
 let visible=scope.drawableEdges;
 for(const relation of visible)for(const id of [relation.fromAnchor.cardId,relation.toAnchor.cardId]){if(!adjacent.has(id))adjacent.set(id,new Set());adjacent.get(id).add(relation.edgeId)}
 let newDrafts=[...canvasDrafts].filter(([id,draft])=>draft.isNew&&(draft.parentId||'')===parentId&&!topicIndex.has(id));
 let renderedEditing=canvasEditing;const renderedDrafts=new Map();
 const draftCards=new Map(),cardParts=new Map(),groupSignatures=new Map(groups.map(group=>[group,JSON.stringify(group)])),draftSignatures=new Map();
 if(canvasEditing&&canvasEditing!==parentId&&!positions.has(canvasEditing)&&!newDrafts.some(([id])=>id===canvasEditing))canvasEditing='';
 canvasSelection=new Set((canvasShapeModel?canvasShapeModel.expandCanvasShapeSelection(state,[...canvasSelection],parentId):[...canvasSelection]).filter(id=>positions.has(id)));if(!positions.has(canvasSelected))canvasSelected=[...canvasSelection].at(-1)||'';
 let active=true,frameId=0,gesture=null,keyGesture=null,spaceDown=false,preview=null,dropId='',miniTransform=null,observer=null,pinch=null,touchBlocked=false,transferringTouch=false,suppressClicksUntil=0;
 const touchPointers=new Map(),focusRecords=[],cancelledGeometryKeys=new Set(),blockedPointerClicks=new Set();let focusedRecord=null;
 let viewportSize={w:900,h:480},miniSize={w:174,h:110};
 const dirtyNodes=new Set(),dirtyGroups=new Set(),dirtyEdges=new Set(visible.map(relation=>relation.edgeId));
 const viewport=el('div','canvas-viewport'),inputSurface=el('div','canvas-input-surface'),scene=el('div','canvas-scene'),selectionBox=el('div','canvas-selection-box');
 viewport.tabIndex=0;viewport.setAttribute('aria-label','思维图画布');viewport.setAttribute('aria-haspopup','menu');viewport.setAttribute('aria-keyshortcuts','Space Shift+1 Shift+2 Shift+F10 Control+a Meta+a');selectionBox.hidden=true;inputSurface.setAttribute('aria-hidden','true');viewport.append(inputSurface,scene,selectionBox);
 const ns='http://www.w3.org/2000/svg',svgNode=(tag,cls)=>{const node=document.createElementNS(ns,tag);if(cls)node.setAttribute('class',cls);return node};
 const shapeLayer=el('div','canvas-native-shape-layer'),shapeEditorLayer=el('div','canvas-shape-editor-layer');
 const edges=svgNode('svg','canvas-edges');edges.setAttribute('width','1');edges.setAttribute('height','1');scene.append(edges,shapeLayer,shapeEditorLayer);
 const defs=svgNode('defs'),marker=svgNode('marker'),tip=svgNode('path','canvas-edge-arrow'),markerId='canvasArrow-'+uid();
 marker.setAttribute('id',markerId);marker.setAttribute('viewBox','0 0 10 10');marker.setAttribute('refX','9');marker.setAttribute('refY','5');marker.setAttribute('markerWidth','7');marker.setAttribute('markerHeight','7');marker.setAttribute('orient','auto-start-reverse');tip.setAttribute('d','M0 0 L10 5 L0 10 z');marker.append(tip);defs.append(marker);edges.append(defs);
 const previewPath=svgNode('path','canvas-edge-preview');previewPath.setAttribute('visibility','hidden');edges.append(previewPath);
 const mini=el('div','canvas-minimap'),miniWindow=el('span','canvas-mini-viewport');mini.hidden=!canvasMinimapVisible;mini.tabIndex=0;mini.setAttribute('aria-label','画布小地图，点击定位，方向键平移');mini.append(miniWindow);
 const nodeTools=el('div','canvas-node-tools'),selectionStatus=el('span','canvas-selection-status'),zoomStatus=btn('',()=>zoomCentre(1/canvasViewport.zoom),'canvas-zoom-status');zoomStatus.title='恢复 100%';
 const hint=el('p','hint canvas-hint');hint.setAttribute('role','status');
 const current=()=>active&&canvasRuntime===runtime&&view==='map'&&canvasParent===parentId&&owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired;
 const fresh=()=>state===sourceState&&revision===sourceRevision||!reconciling&&reconcile(p);
 const editable=()=>current()&&!busy&&fresh();
 const nodeBox=id=>({id,...positions.get(id),...sizes.get(id)});
 const boundsOf=boxes=>{let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;for(const box of boxes){left=Math.min(left,box.x);top=Math.min(top,box.y);right=Math.max(right,box.x+box.w);bottom=Math.max(bottom,box.y+box.h)}return Number.isFinite(left)&&Number.isFinite(top)&&Number.isFinite(right)&&Number.isFinite(bottom)?{x:left,y:top,w:Math.max(1,right-left),h:Math.max(1,bottom-top)}:null};
 const draftBoxes=()=>newDrafts.map(([id,draft])=>({x:draft.x,y:draft.y,w:draftCards.get(id)?.offsetWidth||300,h:draftCards.get(id)?.offsetHeight||240}));
 const contentBoxes=()=>[...draftBoxes(),...topics.map(topic=>{const b=nodeBox(topic.id);return {...b,y:b.y-24,h:b.h+24}}),...groups.map(group=>({x:group.x,y:group.y-28,w:group.w,h:group.h+28}))];
 let contentBounds=null,miniContentVersion=0,miniPaintVersion=-1,miniPaintTransform='',miniFrame=null,miniFrameVersion=-1,miniFrameSize='';
 const invalidateContent=()=>{contentBounds=null;miniContentVersion++};
 const markNode=id=>{invalidateContent();dirtyNodes.add(id);for(const edgeId of adjacent.get(id)||[])dirtyEdges.add(edgeId)};
 const schedule=()=>{if(active&&!frameId)frameId=requestAnimationFrame(flush)};
 const updateHint=()=>{hint.hidden=!canvasConnect;hint.textContent=canvasConnect&&canvasConnect!=='pending'?'选择目标节点':'选择起点节点'};
 let paintedSelection=new Set(canvasSelection);
 const select=(ids,focused='')=>{const next=new Set((canvasShapeModel?canvasShapeModel.expandCanvasShapeSelection(state,[...ids],parentId):[...ids]).filter(id=>positions.has(id))),changed=new Set([...paintedSelection,...next]);canvasSelection=next;canvasSelected=focused&&next.has(focused)?focused:[...next].at(-1)||'';for(const id of changed){if(paintedSelection.has(id)===next.has(id))continue;const card=cards.get(id),picked=next.has(id);card?.classList.toggle('selected',picked);card?.setAttribute('aria-label',(picked?'已选，':'')+'知识域节点：'+(topicIndex.get(id)?.title||''));miniNodes.get(id)?.classList.toggle('selected',picked)}for(const group of groups)if(isCanvasShapeSet(group))groupFrames.get(group)?.classList.toggle('selected',group.memberIds.some(id=>next.has(id)));paintedSelection=new Set(next);schedule()};
 const toggleSelection=id=>{const ids=new Set(canvasSelection),unit=canvasShapeSetFor(id),members=unit?.memberIds||[id],remove=members.every(member=>ids.has(member));for(const member of members)if(remove)ids.delete(member);else ids.add(member);select(ids,id)};
 const nativeInput=target=>Boolean(target.closest?.('.canvas-reconnect-editor,.canvas-reconnect-drafts,input,textarea,select,[contenteditable=true],.canvas-edge-editor,.canvas-edge-drafts,.canvas-inline-editor,.canvas-new-draft,.canvas-parent-editor,.canvas-relations-panel,.canvas-source-text-body,.canvas-markdown-preview,.canvas-shape-editor,a'));
 const openCardContext=(event,id)=>{if(nativeInput(event.target)||!editable()||!positions.has(id))return;const topic=topicIndex.get(id);if(!topic)return;if(!canvasSelection.has(id))select([id],id);openCanvasMenu(event,topic)};
 let paintedFocusRecord=null;
 const setFocusTab=(record,chosen)=>{if(!record)return;record.element.tabIndex=chosen?0:-1;for(const control of record.element.querySelectorAll('.canvas-port,.canvas-resize,.canvas-group-resize,.canvas-node-relation-count,.canvas-note-open'))control.tabIndex=chosen?0:-1};
 const syncFocus=()=>{if(paintedFocusRecord!==focusedRecord){setFocusTab(paintedFocusRecord,false);setFocusTab(focusedRecord,true);paintedFocusRecord=focusedRecord}};
 const focusControl=target=>target?.matches?.('.canvas-resize')?'.canvas-resize':target?.matches?.('.canvas-group-resize')?'.canvas-group-resize':target?.matches?.('.canvas-node-relation-count')?'.canvas-node-relation-count':target?.matches?.('.canvas-note-open')?'.canvas-note-open':['left','right','top','bottom'].map(side=>'.canvas-port-'+side).find(selector=>target?.matches?.(selector))||'';
 const rememberFocus=(record,target=record.element)=>{selectedEdgeId='';paintReconnectHandles();canvasKeyFocus=true;focusedRecord=record;canvasInputFocus={parentId,kind:record.topic?'node':'group',id:record.topic?.id||record.group.id,control:focusControl(target)};syncFocus()};
 const registerFocus=(element,topic=null,group=null)=>{const record={element,topic,group,box:()=>record.topic?nodeBox(record.topic.id):record.group};focusRecords.push(record);setFocusTab(record,false);element.onfocus=()=>rememberFocus(record);element.addEventListener('focusin',event=>{if(!nativeInput(event.target))rememberFocus(record,event.target)});element.setAttribute('aria-haspopup','menu');element.setAttribute('aria-keyshortcuts','Shift+F10 '+(topic?'Shift+Space ':'')+'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown');return record};
 function syncRuntimeFocus(){
  const prior=focusedRecord?.element,byElement=new Map(),groupsByElement=new Map([...groupFrames].map(([key,element])=>[element,groupIndex.get(key)]));
  for(let index=focusRecords.length-1;index>=0;index--){const record=focusRecords[index];if(!record.element.isConnected){focusRecords.splice(index,1);continue}if(record.topic)record.topic=topicIndex.get(record.topic.id)||record.topic;else record.group=groupsByElement.get(record.element)||record.group;byElement.set(record.element,record)}
  for(const [id,element]of cards)if(!byElement.has(element))byElement.set(element,registerFocus(element,topicIndex.get(id)));
  for(const [element,group]of groupsByElement)if(!byElement.has(element))byElement.set(element,registerFocus(element,null,group));
  focusedRecord=byElement.get(prior)||focusRecords.find(record=>record.topic?.id===canvasInputFocus?.id)||focusRecords.find(record=>record.topic)||focusRecords[0];syncFocus()
 }
 const focusRecord=(record,reveal=true)=>{if(!record)return;rememberFocus(record);record.element.focus({preventScroll:true});if(reveal){const box=record.box(),pad=36,left=box.x*canvasViewport.zoom+canvasViewport.x,top=box.y*canvasViewport.zoom+canvasViewport.y,right=left+box.w*canvasViewport.zoom,bottom=top+box.h*canvasViewport.zoom;if(right-left>Math.max(1,viewportSize.w-2*pad)||left<pad)canvasViewport.x+=pad-left;else if(right>viewportSize.w-pad)canvasViewport.x-=right-(viewportSize.w-pad);if(bottom-top>Math.max(1,viewportSize.h-2*pad)||top<pad)canvasViewport.y+=pad-top;else if(bottom>viewportSize.h-pad)canvasViewport.y-=bottom-(viewportSize.h-pad);schedule()}};
 const navigateFocus=(key,extend=false)=>{const source=focusedRecord||focusRecords.find(record=>record.topic)||focusRecords[0];if(!source)return;if(document.activeElement===viewport){focusRecord(source);return}const box=source.box(),cx=box.x+box.w/2,cy=box.y+box.h/2,horizontal=key==='ArrowLeft'||key==='ArrowRight',sign=key==='ArrowLeft'||key==='ArrowUp'?-1:1;const candidates=focusRecords.filter(record=>record!==source&&(!canvasConnect||record.topic)).map((record,index)=>{const b=record.box(),dx=b.x+b.w/2-cx,dy=b.y+b.h/2-cy,forward=(horizontal?dx:dy)*sign,cross=Math.abs(horizontal?dy:dx);return {record,index,forward,cross,score:forward+cross*2}}).filter(item=>item.forward>.01).sort((a,b)=>a.score-b.score||a.cross-b.cross||a.index-b.index);const next=candidates[0]?.record;if(next){focusRecord(next);if(extend&&next.topic)select(new Set([...canvasSelection,...(source.topic?[source.topic.id]:[]),next.topic.id]),next.topic.id)}};
 const connectTo=topic=>{if(!canvasConnect||!editable()||isCanvasShape(topic)&&!canvasShapesSupported())return false;if(canvasConnect==='pending'){canvasConnect=topic.id;updateHint()}else if(canvasConnect!==topic.id){const source=canvasConnect;canvasConnect=null;updateHint();edgeEditor(null,source,topic.id,topics.map(item=>item.id),editable)}return true};
 const anchor=(box,side,offset=0)=>isCanvasShape(topicIndex.get(box.id))?canvasShapeModel.canvasShapeAnchor(topicIndex.get(box.id).canvasShape,box,side,offset):side==='left'?[box.x,box.y+box.h/2+Math.max(-box.h*.3,Math.min(box.h*.3,offset))]:side==='right'?[box.x+box.w,box.y+box.h/2+Math.max(-box.h*.3,Math.min(box.h*.3,offset))]:side==='top'?[box.x+box.w/2+Math.max(-box.w*.3,Math.min(box.w*.3,offset)),box.y]:[box.x+box.w/2+Math.max(-box.w*.3,Math.min(box.w*.3,offset)),box.y+box.h];
 const push=(side,x,y,bend)=>side==='left'?[x-bend,y]:side==='right'?[x+bend,y]:side==='top'?[x,y-bend]:[x,y+bend];
 function drawEdge(relation){
  const a=nodeBox(relation.fromAnchor.cardId),b=nodeBox(relation.toAnchor.cardId),dx=b.x+b.w/2-a.x-a.w/2,dy=b.y+b.h/2-a.y-a.h/2,horizontal=Math.abs(dx)>=Math.abs(dy),explicit=canvasSourceEdge(relation.edge),fromSide=(explicit&&relation.fromAnchor.cardId===relation.edge.from&&relation.edge.canvasFromSide)||(horizontal?(dx>=0?'right':'left'):(dy>=0?'bottom':'top')),toSide=(explicit&&relation.toAnchor.cardId===relation.edge.to&&relation.edge.canvasToSide)||(horizontal?(dx>=0?'left':'right'):(dy>=0?'top':'bottom'));
  const order=relation.laneDirection,distance=Math.hypot(dx,dy),length=Math.max(1,distance),nx=distance?-dy/length*order:0,ny=distance?dx/length*order:1,lane=relation.laneOffset;
  const [sx,sy]=anchor(a,fromSide,(horizontal?ny:nx)*lane*.45),[tx,ty]=anchor(b,toSide,(horizontal?ny:nx)*lane*.45),bend=Math.max(40,Math.min(180,Math.hypot(tx-sx,ty-sy)/2));
  const first=push(fromSide,sx,sy,bend),last=push(toSide,tx,ty,bend),c1x=first[0]+nx*lane,c1y=first[1]+ny*lane,c2x=last[0]+nx*lane,c2y=last[1]+ny*lane;
  const d=`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`,nodes=edgeNodes.get(relation.edgeId);nodes.path.setAttribute('d',d);nodes.hit.setAttribute('d',d);nodes.label.setAttribute('x',String(.125*sx+.375*c1x+.375*c2x+.125*tx));nodes.label.setAttribute('y',String(.125*sy+.375*c1y+.375*c2y+.125*ty-8));nodes.endpoints={from:{x:sx,y:sy},to:{x:tx,y:ty},fromSide,toSide};
 }
 const edgeIndex=new Map(visible.map(relation=>[relation.edgeId,relation]));
 let edgeLabelEditor=null,edgeInspectTimer=null,reconnectEditor=null,selectedEdgeId='';
 const reconnectHandles=el('div','canvas-reconnect-handles');viewport.append(reconnectHandles);
 const reconnectButtons={};
 for(const [endpoint,title]of [['from','更换起点'],['to','更换终点']]){const control=btn('',event=>{event.stopPropagation();if(event.detail===0||Date.now()>=suppressClicksUntil)openReconnect(selectedEdgeId,endpoint)},'canvas-reconnect-handle');control.setAttribute('aria-label',title);control.title=title;control.onpointerdown=event=>beginReconnect(event,selectedEdgeId,endpoint);control.onkeydown=event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();selectedEdgeId='';paintReconnectHandles();viewport.focus({preventScroll:true})}};reconnectButtons[endpoint]=control;reconnectHandles.append(control)}
 let reconnectTraySignature='';const reconnectTray=el('details','canvas-reconnect-drafts');reconnectTray.hidden=true;viewport.append(reconnectTray);
 const edgeDraftTray=el('details','canvas-edge-drafts'),edgeDraftSummary=el('summary'),edgeDraftRows=new Map();edgeDraftTray.append(edgeDraftSummary);edgeDraftTray.hidden=true;viewport.append(edgeDraftTray);
 function cancelEdgeInspection(){if(edgeInspectTimer)clearTimeout(edgeInspectTimer);edgeInspectTimer=null}
 function edgeDraftLive(draft){return state.edges.find(edge=>edge.id===draft.id)}
 function edgeDraftBaseMatches(draft,edge){return Boolean(edge)&&canvasEdgeIdentity(edge)===draft.identity&&canvasEdgeLabelSame(canvasEdgeLabelValue(edge),draft.base)}
 function paintEdgeDraftTray(){
  const drafts=[...canvasEdgeDrafts.values()].filter(draft=>canvasEdgeDraftContext(draft)&&canvasEdgeDraftDirty(draft));
  const signature=JSON.stringify(drafts.map(draft=>[draft.id,draft.value,draft.present,draft.phase,draft.error]));if(edgeDraftTray.dataset.signature===signature)return;
  const focused=document.activeElement,hadFocus=edgeDraftTray.contains(focused),ids=new Set(drafts.map(draft=>draft.id));edgeDraftTray.dataset.signature=signature;edgeDraftTray.hidden=!drafts.length;edgeDraftSummary.textContent='连线草稿 · '+drafts.length;
  for(const [id,row]of edgeDraftRows)if(!ids.has(id)){row.remove();edgeDraftRows.delete(id)}
  for(const draft of drafts){let row=edgeDraftRows.get(draft.id);if(!row){const id=draft.id;row=btn('',()=>openEdgeLabel(id),'text-btn');edgeDraftRows.set(id,row);edgeDraftTray.append(row)}const label=draft.value||'未命名连线';if(row.textContent!==label)row.textContent=label;row.disabled=busy;row.title=draft.error||({saving:'正在保存',checking:'正在核对',uncertain:'保存结果待核实',conflict:'关系已变化'}[draft.phase]||'未保存')}
  if(hadFocus&&(!focused.isConnected||edgeDraftTray.hidden)){if(drafts.length)edgeDraftSummary.focus({preventScroll:true});else viewport.focus({preventScroll:true})}
 }
 function positionEdgeEditor(){
  if(!edgeLabelEditor)return;const box=edgeLabelEditor.box,label=edgeNodes.get(edgeLabelEditor.draft.id)?.label;
  const x=label?Number(label.getAttribute('x'))*canvasViewport.zoom+canvasViewport.x:viewportSize.w/2,y=label?Number(label.getAttribute('y'))*canvasViewport.zoom+canvasViewport.y:viewportSize.h/2;
  box.style.left=Math.max(8,Math.min(viewportSize.w-box.offsetWidth-8,x-box.offsetWidth/2))+'px';box.style.top=Math.max(8,Math.min(viewportSize.h-box.offsetHeight-8,y+14))+'px'
 }
 function closeEdgeLabel(restore=false){const editor=edgeLabelEditor;if(!editor)return;editor.capture();edgeLabelEditor=null;editor.box.remove();if(!editor.composing&&canvasEdgeDraftContext(editor.draft)&&['edit','retry'].includes(editor.draft.phase)&&!canvasEdgeDraftDirty(editor.draft))canvasEdgeDrafts.delete(editor.draft.id);paintEdgeDraftTray();if(restore&&current())(edgeNodes.get(editor.draft.id)?.hit||viewport).focus({preventScroll:true})}
 function refreshEdgeEditor(){
  refreshReconnect();
  paintEdgeDraftTray();const editor=edgeLabelEditor;if(!editor||!canvasEdgeDraftContext(editor.draft))return;const {draft,input,presence,save,check,rebase,discard,status}=editor;
  const live=edgeDraftLive(draft),working=['saving','checking'].includes(draft.phase),immutable=working||draft.phase==='uncertain';
  if(!immutable&&draft.phase!=='conflict'&&!edgeDraftBaseMatches(draft,live)){draft.phase='conflict';draft.error='关系已变化，修改仍保留'}
  // Unrelated background synchronization must not cancel an IME composition.
  input.readOnly=immutable||draft.source&&draft.presenceTouched&&!draft.present;presence.disabled=immutable||busy;presence.dataset.uiDisabled=String(immutable);
  const disabled=(control,value)=>{control.disabled=busy||value;control.dataset.uiDisabled=String(value)};
  disabled(save,immutable||draft.phase==='conflict'||editor.composing||!live||!canvasEdgeDraftDirty(draft));disabled(check,working||draft.phase!=='uncertain');disabled(rebase,immutable||!live||canvasEdgeIdentity(live)!==draft.identity||draft.phase!=='conflict');disabled(discard,working||draft.phase==='uncertain');
  check.hidden=draft.phase!=='uncertain';rebase.hidden=draft.phase!=='conflict'||!live||canvasEdgeIdentity(live)!==draft.identity;
  status.textContent=draft.error||({saving:'正在保存…',checking:'正在核对云端…',uncertain:'保存结果待核实',retry:'尚未保存，可重试',conflict:'关系已变化，修改仍保留'}[draft.phase]||'');positionEdgeEditor()
 }
 async function saveEdgeLabel(editor){
  const draft=editor.draft;if(edgeLabelEditor!==editor||!current()||!editable()||editor.composing||!canvasEdgeDraftContext(draft)||!['edit','retry'].includes(draft.phase))return;
  editor.capture();const live=edgeDraftLive(draft);if(!edgeDraftBaseMatches(draft,live)){draft.phase='conflict';draft.error='关系已变化，修改仍保留';refreshEdgeEditor();return}
  const value=canvasEdgeDraftValue(draft);if(canvasEdgeLabelSame(value,draft.base)){closeEdgeLabel(true);canvasEdgeDrafts.delete(draft.id);paintEdgeDraftTray();return}
  if(value.present&&(typeof value.value!=='string'||value.value.length>80||/[\r\n]/.test(value.value))){draft.error='标签限 80 字且不能换行';refreshEdgeEditor();return}
  const next=clone(state),target=next.edges.find(edge=>edge.id===draft.id),key=draft.source?'canvasLabel':'label';if(value.present)target[key]=value.value;else delete target[key];
  const navigation=canvasNoteNavigation,restoreAfterSave=editor.box.contains(document.activeElement);draft.attempted=value;draft.phase='saving';draft.error='';refreshEdgeEditor();let ok=false;
  try{ok=await mutate(next,'标签已保存',{renderResult:false})}catch{/* Preserve the original intent for readback. */}
  if(!canvasEdgeDraftContext(draft))return;
  draft.phase='uncertain';
  const restore=ok&&edgeLabelEditor===editor&&restoreAfterSave&&(editor.box.contains(document.activeElement)||document.activeElement===document.body);
  if(ok){canvasEdgeDrafts.delete(draft.id);if(edgeLabelEditor===editor)closeEdgeLabel(false)}
  if(current()&&navigation===canvasNoteNavigation){reconcile(p);refreshEdgeEditor();if(restore&&(document.activeElement===document.body||document.activeElement===viewport))(edgeNodes.get(draft.id)?.hit||viewport).focus({preventScroll:true})}
 }
 async function checkEdgeLabel(editor){
  const draft=editor.draft;if(edgeLabelEditor!==editor||!editable()||!canvasEdgeDraftContext(draft)||draft.phase!=='uncertain')return;
  const navigation=canvasNoteNavigation,token={},restoreAfterCheck=editor.box.contains(document.activeElement);draft.checkToken=token;draft.phase='checking';draft.error='';refreshEdgeEditor();lock(true);
  const valid=()=>current()&&navigation===canvasNoteNavigation&&edgeLabelEditor===editor&&canvasEdgeDraftContext(draft)&&draft.checkToken===token;
  try{
   const latest=await api('/api/state',{method:'GET',cache:'no-store'});if(!valid())return;if(!workspaceResponseCanAdvance(latest))throw Error('资料已变化，请重新核对');
   const edge=latest.state.edges.find(edge=>edge.id===draft.id),same=edge&&canvasEdgeIdentity(edge)===draft.identity;
   state=latest.state;revision=latest.revision;
   if(same&&draft.attempted&&canvasEdgeLabelSame(canvasEdgeLabelValue(edge),draft.attempted)){const restore=restoreAfterCheck&&(editor.box.contains(document.activeElement)||document.activeElement===document.body);canvasEdgeDrafts.delete(draft.id);closeEdgeLabel(false);if(restore)(edgeNodes.get(draft.id)?.hit||viewport).focus({preventScroll:true})}
   else if(same&&canvasEdgeLabelSame(canvasEdgeLabelValue(edge),draft.base)){draft.phase='retry';draft.error=''}
   else{draft.phase='conflict';draft.error='关系已变化，修改仍保留'}
   reconcile(p)
  }catch(error){if(valid()){draft.phase='uncertain';draft.error=error.message||'核对失败'}}
  finally{if(canvasEdgeDraftContext(draft)&&draft.checkToken===token){draft.checkToken=null;if(draft.phase==='checking')draft.phase='uncertain'}lock(false);if(current())refreshEdgeEditor()}
 }
 function openEdgeLabel(id){
  if(canvasReconnectPending(id)){openReconnect(id);return}closeReconnect(false);
  if(!editable()||gesture||keyGesture||pinch||touchBlocked||document.querySelector('dialog[open]'))return;cancelEdgeInspection();const edge=state.edges.find(edge=>edge.id===id);let draft=canvasEdgeDrafts.get(id);if(!edge&&!canvasEdgeDraftContext(draft))return;
  closeCanvasMenu();closeEdgeLabel(false);closeRelations(false);canvasEditing='';canvasConnect=null;draft=canvasEdgeDraftContext(draft)?draft:canvasEdgeDraftFor(edge);
  const generation=++draft.generation,box=el('section','canvas-edge-editor'),input=el('input'),presence=el('input'),status=el('p','canvas-edge-label-status'),actions=el('div','canvas-edge-label-actions');box.setAttribute('role','group');box.setAttribute('aria-label','编辑连线标签');
  input.type='text';input.value=draft.value;input.maxLength=80;input.setAttribute('aria-label','连线标签');presence.type='checkbox';presence.checked=draft.present;
  const label=el('label','canvas-edge-label-presence');label.append(presence,el('span','','保留标签字段'));label.hidden=!draft.source;
  const save=btn('保存',()=>void saveEdgeLabel(editor),'primary'),check=btn('核对云端',()=>void checkEdgeLabel(editor),'outline'),rebase=btn('重新编辑',()=>{if(busy||!current()||edgeLabelEditor!==editor)return;const live=edgeDraftLive(draft);if(!live||canvasEdgeIdentity(live)!==draft.identity||['saving','checking','uncertain'].includes(draft.phase))return;draft.identity=canvasEdgeIdentity(live);draft.source=canvasSourceEdge(live);draft.base=canvasEdgeLabelValue(live);draft.baseDisplayed=String(draft.base.value??'').replace(/[\r\n]+/g,' ');draft.phase='edit';draft.error='';refreshEdgeEditor()},'outline');
  const discard=btn('放弃修改',()=>{if(busy||!current()||edgeLabelEditor!==editor||['saving','checking','uncertain'].includes(draft.phase))return;if(canvasEdgeDraftDirty(draft)&&!confirm('放弃连线标签的未保存修改？'))return;if(!current()||edgeLabelEditor!==editor)return;canvasEdgeDrafts.delete(id);closeEdgeLabel(true)},'text-btn'),close=btn('收起',()=>closeEdgeLabel(true),'text-btn');
  const editor={draft,box,input,presence,save,check,rebase,discard,status,composing:false,capture:()=>{if(!canvasEdgeDraftContext(draft)||draft.generation!==generation||['saving','checking','uncertain'].includes(draft.phase))return;draft.value=input.value;draft.present=draft.source?presence.checked:(input.value===draft.baseDisplayed?draft.base.present:true)}};
  edgeLabelEditor=editor;status.setAttribute('role','status');actions.append(save,check,rebase,discard,close);box.append(input,label,status,actions);viewport.append(box);
  input.oninput=()=>{if(draft.source&&!draft.presenceTouched)presence.checked=input.value===draft.baseDisplayed?draft.base.present:true;editor.capture();if(current()&&edgeLabelEditor===editor)refreshEdgeEditor()};presence.onchange=()=>{draft.presenceTouched=true;editor.capture();refreshEdgeEditor()};
  input.addEventListener('compositionstart',()=>{editor.composing=true;refreshEdgeEditor()});input.addEventListener('compositionend',()=>{editor.composing=false;if(draft.source&&!draft.presenceTouched)presence.checked=input.value===draft.baseDisplayed?draft.base.present:true;editor.capture();if(current()&&edgeLabelEditor===editor)refreshEdgeEditor()});
  box.onkeydown=event=>{event.stopPropagation();if(event.isComposing||editor.composing||event.keyCode===229)return;if(event.key==='Escape'){event.preventDefault();closeEdgeLabel(true)}else if(event.key==='Enter'&&event.target===input){event.preventDefault();void saveEdgeLabel(editor)}};
  box.addEventListener('focusout',()=>queueMicrotask(()=>{if(current()&&edgeLabelEditor===editor&&document.activeElement!==document.body&&!box.contains(document.activeElement))closeEdgeLabel(false)}));
  for(const name of ['pointerdown','pointerup','click','dblclick','contextmenu','wheel'])box.addEventListener(name,event=>event.stopPropagation());
  refreshEdgeEditor();reconcile(p);input.focus({preventScroll:true});input.select()
 }
 const dismissEdgeLabel=event=>{cancelEdgeInspection();if(edgeLabelEditor&&!edgeLabelEditor.box.contains(event.target)&&!edgeDraftTray.contains(event.target))closeEdgeLabel(false)};
 document.addEventListener('pointerdown',dismissEdgeLabel,true);


 // Reconnection changes a real endpoint ID only. Projection nodes are never
 // persisted as replacements for their hidden descendants.
 function reconnectAllowed(id){const relation=edgeIndex.get(id),edge=state.edges.find(item=>item.id===id);return Boolean(relation&&edge&&relation.fromAnchor.cardId===edge.from&&relation.toAnchor.cardId===edge.to&&positions.has(edge.from)&&positions.has(edge.to))}
 function selectEdge(id){selectedEdgeId=id;paintReconnectHandles()}
 function paintReconnectHandles(){
  const nodes=edgeNodes.get(selectedEdgeId),allowed=current()&&reconnectAllowed(selectedEdgeId)&&!reconnectEditor&&!edgeLabelEditor&&!canvasEditing&&!canvasConnect;
  reconnectHandles.hidden=!allowed;for(const endpoint of ['from','to']){const button=reconnectButtons[endpoint],point=nodes?.endpoints?.[endpoint];button.hidden=!allowed||!point;button.disabled=busy||Boolean(canvasReconnectPending(selectedEdgeId));if(point){button.style.left=(point.x*canvasViewport.zoom+canvasViewport.x)+'px';button.style.top=(point.y*canvasViewport.zoom+canvasViewport.y)+'px'}}
 }
 function reconnectLabelBlocked(id){const draft=canvasEdgeDrafts.get(id);return canvasEdgeDraftContext(draft)&&canvasEdgeDraftDirty(draft)}
 function reconnectValid(draft){
  const edge=state.edges.find(item=>item.id===draft.id);
  return current()&&draft.owner===sessionUser?.id&&draft.epoch===sessionEpoch&&draft.parentId===parentId&&edge&&JSON.stringify(edge)===draft.base&&reconnectAllowed(draft.id)&&[draft.from,draft.to].every(id=>state.topics.some(topic=>topic.id===id&&(topic.parentId||'')===draft.parents[id]));
 }
 function reconnectTargetValid(draft,id){return Boolean(id&&id!==draft[draft.endpoint==='from'?'to':'from']&&positions.has(id)&&state.topics.some(topic=>topic.id===id&&(topic.parentId||'')===parentId)&&(!isCanvasShape(topicIndex.get(id))||canvasShapesSupported()))}
 function makeReconnect(id,endpoint){
  const edge=state.edges.find(item=>item.id===id);if(!edge||!reconnectAllowed(id)||!['from','to'].includes(endpoint)||reconnectLabelBlocked(id))return null;
  return {id,endpoint,from:edge.from,to:edge.to,base:JSON.stringify(edge),parents:{[edge.from]:topicIndex.get(edge.from)?.parentId||'',[edge.to]:topicIndex.get(edge.to)?.parentId||''},owner,epoch,parentId,target:edge[endpoint],phase:'edit',error:''}
 }
 function focusReconnectEditor(editor){const control=[editor.select,editor.check,editor.save,editor.discard,editor.origin,editor.close].find(item=>!item.disabled&&!item.hidden);control?.focus({preventScroll:true})}
 function closeReconnect(restore=false){const editor=reconnectEditor;if(!editor)return;reconnectEditor=null;editor.box.remove();paintReconnectHandles();if(restore&&current())(edgeNodes.get(editor.draft.id)?.hit||viewport).focus({preventScroll:true})}
 function refreshReconnect(){
  const drafts=[...canvasReconnectDrafts.values()].filter(canvasReconnectContext),rows=drafts.map(draft=>[draft.id,draft.endpoint,draft.target,state.topics.find(topic=>topic.id===draft.target)?.title||draft.target]),signature=JSON.stringify(rows);reconnectTray.hidden=!drafts.length;
  if(signature!==reconnectTraySignature){const focused=document.activeElement,focusedId=focused?.dataset.reconnectDraft,hadFocus=reconnectTray.contains(focused);reconnectTraySignature=signature;reconnectTray.replaceChildren();if(drafts.length){const summary=el('summary','','连线端点待核对 · '+drafts.length);reconnectTray.append(summary);for(const [id,endpoint,target,title]of rows){const button=btn((endpoint==='from'?'起点':'终点')+' → '+title,()=>openReconnect(id),'text-btn');button.dataset.reconnectDraft=id;reconnectTray.append(button)}if(hadFocus)([...reconnectTray.querySelectorAll('button')].find(button=>button.dataset.reconnectDraft===focusedId)||summary).focus({preventScroll:true})}else if(hadFocus)viewport.focus({preventScroll:true})}
  const editor=reconnectEditor;if(!editor){paintReconnectHandles();return}const {draft,select,save,check,discard,origin,status}=editor,pending=canvasReconnectPending(draft.id),immutable=['saving','checking','uncertain','conflict'].includes(draft.phase);
  editor.close.textContent=pending?'收起':'取消';select.disabled=busy||immutable||draft.parentId!==parentId;save.hidden=!['edit','retry'].includes(draft.phase);save.disabled=busy||!reconnectValid(draft)||!reconnectTargetValid(draft,draft.target)||draft.target===draft[draft.endpoint]||reconnectLabelBlocked(draft.id);
  origin.hidden=draft.parentId===parentId;origin.disabled=busy||Boolean(draft.parentId&&!state.topics.some(topic=>topic.id===draft.parentId));check.hidden=draft.phase!=='uncertain';check.disabled=busy;discard.hidden=!pending||['saving','checking','uncertain'].includes(draft.phase);discard.disabled=busy;
  for(const control of [select,save,check,discard,origin])control.dataset.uiDisabled=String(control.disabled);
  status.textContent=draft.error||({saving:'正在保存…',checking:'正在核对云端…',uncertain:'保存结果待核实',retry:'尚未保存，可重新选择',conflict:'关系已变化，未覆盖现有内容'}[draft.phase]||'');paintReconnectHandles()
 }
 function openReconnect(id,endpoint='to',existing=null){
  if(!editable()||gesture||keyGesture||pinch||touchBlocked||document.querySelector('dialog[open]'))return;cancelEdgeInspection();
  edgeLabelEditor?.capture();const pending=canvasReconnectPending(id);if(!pending&&reconnectLabelBlocked(id)){notify('请先保存或放弃这条连线的标签修改',true);return}
  if(!pending&&!reconnectAllowed(id)){notify('跨层关系请使用“编辑关系”选择真实端点',true);return}
  const draft=pending||existing||makeReconnect(id,endpoint);if(!draft)return;closeEdgeLabel(false);const labelDraft=canvasEdgeDrafts.get(id);if(canvasEdgeDraftContext(labelDraft)&&!canvasEdgeDraftDirty(labelDraft))canvasEdgeDrafts.delete(id);closeReconnect(false);selectedEdgeId=id;canvasConnect=null;updateHint();
  const box=el('section','canvas-reconnect-editor'),heading=el('strong','',draft.endpoint==='from'?'更换起点':'更换终点'),select=el('select'),status=el('p','hint'),actions=el('div','canvas-reconnect-actions');select.setAttribute('aria-label','目标节点');status.setAttribute('role','status');
  if(draft.phase==='edit'&&draft.target===draft[draft.endpoint])draft.target='';select.add(new Option('选择节点',''));for(const topic of topics)if(topic.id!==draft[draft.endpoint]&&reconnectTargetValid(draft,topic.id))select.add(new Option(topic.title||topic.id,topic.id));if(draft.target&&![...select.options].some(option=>option.value===draft.target))select.add(new Option(state.topics.find(topic=>topic.id===draft.target)?.title||draft.target,draft.target));select.value=draft.target;
  const editor={draft,box,select,status};
  editor.save=btn('保存',()=>void saveReconnect(editor),'primary');editor.check=btn('核对云端',()=>void checkReconnect(editor),'outline');editor.discard=btn('放弃修改',()=>{if(busy||!canvasReconnectContext(draft)||['saving','checking','uncertain'].includes(draft.phase))return;canvasReconnectDrafts.delete(draft.id);closeReconnect(true);refreshReconnect()},'text-btn');
  editor.origin=btn('返回原画布',()=>{if(busy||!current()||reconnectEditor!==editor||draft.parentId&&!state.topics.some(topic=>topic.id===draft.parentId))return;canvasOpen(draft.parentId)},'outline');const close=btn('取消',()=>closeReconnect(true),'text-btn');editor.close=close;actions.append(editor.save,editor.check,editor.discard,editor.origin,close);box.append(heading,select,status,actions);reconnectEditor=editor;viewport.append(box);
  select.onchange=()=>{if(!busy&&['edit','retry'].includes(draft.phase)){draft.target=select.value;refreshReconnect()}};
  box.onpointerdown=box.onclick=box.ondblclick=box.onwheel=event=>event.stopPropagation();box.onkeydown=event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();closeReconnect(true)}else if(event.key==='Enter'&&event.target===select){event.preventDefault();void saveReconnect(editor)}};
  box.onfocusout=()=>queueMicrotask(()=>{if(current()&&reconnectEditor===editor&&document.activeElement!==document.body&&!box.contains(document.activeElement))closeReconnect(false)});
  refreshReconnect();focusReconnectEditor(editor)
 }
 async function saveReconnect(editor){
  const draft=editor.draft;if(reconnectEditor!==editor||!editable()||reconnectEditor!==editor||!['edit','retry'].includes(draft.phase)||reconnectLabelBlocked(draft.id))return;
  if(!reconnectValid(draft)||!reconnectTargetValid(draft,draft.target)){draft.phase='conflict';draft.error='关系或节点已变化，请重新选择';refreshReconnect();return}if(draft.target===draft[draft.endpoint]){closeReconnect(true);return}
  const restoreAfterSave=editor.box.contains(document.activeElement),next=clone(state),edge=next.edges.find(item=>item.id===draft.id);edge[draft.endpoint]=draft.target;draft.attempted=JSON.stringify(edge);draft.targetParent=state.topics.find(topic=>topic.id===draft.target)?.parentId||'';draft.phase='saving';draft.error='';canvasReconnectDrafts.set(draft.id,draft);refreshReconnect();
  const navigation=canvasNoteNavigation;let ok=false;try{ok=await mutate(next,'连线端点已保存',{renderResult:false})}catch{}
  if(!canvasReconnectContext(draft))return;draft.phase='uncertain';const restore=restoreAfterSave&&reconnectEditor===editor&&(editor.box.contains(document.activeElement)||document.activeElement===document.body);if(ok){canvasReconnectDrafts.delete(draft.id);if(reconnectEditor===editor)closeReconnect(false)}
  if(current()&&navigation===canvasNoteNavigation){reconcile(p);refreshReconnect();if(restore&&document.activeElement===document.body){if(ok)(edgeNodes.get(draft.id)?.hit||viewport).focus({preventScroll:true});else if(reconnectEditor===editor)focusReconnectEditor(editor)}}
 }
 async function checkReconnect(editor){
  const draft=editor.draft;if(reconnectEditor!==editor||!editable()||reconnectEditor!==editor||!canvasReconnectContext(draft)||draft.phase!=='uncertain')return;const token={},navigation=canvasNoteNavigation,restoreAfterCheck=editor.box.contains(document.activeElement);draft.token=token;draft.phase='checking';draft.error='';refreshReconnect();lock(true);
  const valid=()=>current()&&navigation===canvasNoteNavigation&&reconnectEditor===editor&&canvasReconnectContext(draft)&&draft.token===token;
  try{const latest=await api('/api/state',{method:'GET',cache:'no-store'});if(!valid())return;if(!workspaceResponseCanAdvance(latest))throw Error('资料已变化，请重新核对');const edge=latest.state.edges.find(item=>item.id===draft.id),signature=edge?JSON.stringify(edge):'';state=latest.state;revision=latest.revision;
   if(signature===draft.attempted){canvasReconnectDrafts.delete(draft.id);const restore=restoreAfterCheck&&(editor.box.contains(document.activeElement)||document.activeElement===document.body);closeReconnect(restore)}else if(signature===draft.base&&[draft.from,draft.to].every(id=>latest.state.topics.some(topic=>topic.id===id&&(topic.parentId||'')===draft.parents[id]))&&latest.state.topics.some(topic=>topic.id===draft.target&&(topic.parentId||'')===draft.targetParent)){draft.phase='retry';draft.error=''}else{draft.phase='conflict';draft.error='关系或节点已变化，未覆盖现有内容'}reconcile(p)
  }catch(error){if(valid()){draft.phase='uncertain';draft.error=error.message||'核对失败'}}finally{if(canvasReconnectContext(draft)&&draft.token===token){draft.token=null;if(draft.phase==='checking')draft.phase='uncertain'}lock(false);if(current()){refreshReconnect();if(restoreAfterCheck&&reconnectEditor===editor&&document.activeElement===document.body)focusReconnectEditor(editor)}}
 }
 function beginReconnect(event,id,endpoint){
  if(event.button!==0||spaceDown||!editable()||canvasReconnectPending(id)||reconnectLabelBlocked(id)||reconnectEditor||edgeLabelEditor)return;const draft=makeReconnect(id,endpoint),geometry=edgeNodes.get(id)?.endpoints;if(!draft||!geometry)return;
  const fixed=endpoint==='from'?'to':'from',start={x:event.clientX,y:event.clientY},fixedSide=geometry[fixed+'Side'];
  const hitTest=next=>{if(!gesture?.moved)return;const target=document.elementFromPoint(next.clientX,next.clientY)?.closest?.('.canvas-node'),targetId=target?.dataset.topic,valid=target&&cards.get(targetId)===target&&reconnectTargetValid(draft,targetId)&&(!isCanvasShape(topicIndex.get(targetId))||canvasShapeModel.canvasShapeContains(topicIndex.get(targetId).canvasShape,nodeBox(targetId),pointAt(next))),nextDrop=valid?targetId:'';if(dropId!==nextDrop){if(dropId)cards.get(dropId)?.classList.remove('connection-target');dropId=nextDrop;if(dropId)cards.get(dropId).classList.add('connection-target')}};
  const move=next=>{if(!gesture.moved&&!moved(next,start))return;gesture.moved=true;preview={from:draft[fixed],side:fixedSide,...pointAt(next)};schedule()};
  cancelEdgeInspection();beginGesture(event,{move,hitTest,cancel:clearDrop,commit:(_event,g)=>{const target=dropId;clearDrop();if(!reconnectValid(draft))return;if(!g.moved){openReconnect(id,endpoint);return}if(!target||target===draft[endpoint]||!reconnectTargetValid(draft,target))return;draft.target=target;openReconnect(id,endpoint,draft);if(reconnectEditor?.draft===draft)void saveReconnect(reconnectEditor)}},{kind:'is-connecting',suppressClick:true,edgePan:true})
 }
 const dismissReconnect=event=>{if(reconnectEditor&&!reconnectEditor.box.contains(event.target)&&!reconnectTray.contains(event.target))closeReconnect(false)};
 document.addEventListener('pointerdown',dismissReconnect,true);

 function updateEdge(relation){
  const nodes=edgeNodes.get(relation.edgeId),edge=relation.edge,projected=relation.presentation==='projected';
  const signature=JSON.stringify([edge.canvasFromSide,edge.canvasToSide,edge.canvasFromEnd,edge.canvasToEnd,edge.canvasSourceKind,canvasHasLabel(edge),edge.canvasLabel,edge.label,edge.relation,relation.presentation,relation.fromAnchor.title,relation.toAnchor.title,edge.from,edge.to]);
  if(nodes.signature===signature)return;nodes.signature=signature;canvasEdgeMarkers(nodes.path,edge,markerId);dirtyEdges.add(relation.edgeId);
  const description=(projected?'跨层关系：':'关系：')+(relation.fromAnchor.title||edge.from)+' → '+(canvasEdgeLabel(edge))+' → '+(relation.toAnchor.title||edge.to);
  nodes.hit.setAttribute('aria-label',description);nodes.tooltip.textContent=description;nodes.path.setAttribute('class','canvas-edge'+(projected?' canvas-edge-projected':''));nodes.label.textContent=canvasEdgeLabel(edge);nodes.label.classList.toggle('canvas-source-label',canvasSourceEdge(edge));
 }
 function createEdge(relation){
  const id=relation.edgeId,hit=svgNode('path','canvas-edge-hit'),path=svgNode('path','canvas-edge'),label=svgNode('text','canvas-edge-label'),tooltip=svgNode('title');
  hit.setAttribute('tabindex','-1');hit.setAttribute('role','button');hit.setAttribute('aria-keyshortcuts','F2 Alt+ArrowLeft Alt+ArrowRight Shift+F10');hit.append(tooltip);
  const open=event=>{event.stopPropagation();if(!editable()||!edgeIndex.has(id)||Date.now()-canvasDragEndedAt<250)return;cancelEdgeInspection();selectEdge(id);hit.focus({preventScroll:true});if(event.detail===0){openRelations({edgeId:id},hit);return}edgeInspectTimer=setTimeout(()=>{edgeInspectTimer=null;if(editable()&&edgeIndex.has(id)&&!edgeLabelEditor)openRelations({edgeId:id},hit)},500)};
  hit.onclick=label.onclick=open;hit.ondblclick=label.ondblclick=event=>{event.preventDefault();event.stopPropagation();cancelEdgeInspection();openEdgeLabel(id)};
  hit.oncontextmenu=label.oncontextmenu=event=>{cancelEdgeInspection();if(!editable())return;const edge=edgeIndex.get(id)?.edge;if(edge)openCanvasEdgeMenu(event,edge,editable)};
  hit.onfocus=()=>selectEdge(id);hit.onkeydown=event=>{event.stopPropagation();cancelEdgeInspection();if(event.key==='Escape'){event.preventDefault();closeReconnect(false);selectedEdgeId='';paintReconnectHandles();viewport.focus({preventScroll:true});return}if(event.altKey&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){event.preventDefault();openReconnect(id,event.key==='ArrowLeft'?'from':'to');return}if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){if(editable()){const edge=edgeIndex.get(id)?.edge;if(edge)openCanvasEdgeMenu(canvasKeyboardMenuEvent(event,hit),edge,editable)}return}if(event.key==='F2'){event.preventDefault();openEdgeLabel(id)}else if(event.key==='Enter'||event.key===' '){event.preventDefault();if(editable()&&edgeIndex.has(id))openRelations({edgeId:id},hit)}else if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();if(!editable())return;const edge=edgeIndex.get(id)?.edge;if(edge)deleteCanvasEdge(edge)}};
  path.setAttribute('marker-end',`url(#${markerId})`);edges.append(path,hit,label);edgeNodes.set(id,{path,hit,label,tooltip,signature:''});updateEdge(relation);dirtyEdges.add(id)
 }
 for(const relation of visible)createEdge(relation);
 function drawMini(){
  if(mini.hidden)return;
  const viewBox={x:-canvasViewport.x/canvasViewport.zoom,y:-canvasViewport.y/canvasViewport.zoom,w:viewportSize.w/canvasViewport.zoom,h:viewportSize.h/canvasViewport.zoom};
  const sizeKey=miniSize.w+':'+miniSize.h;
  // Keep the map's content frame fixed during viewport-only pan/zoom. Reframe
  // only when content geometry or minimap size changes; only the viewport box
  // moves on ordinary navigation frames, even beyond the initial map extent.
  if(!miniFrame||miniFrameVersion!==miniContentVersion||miniFrameSize!==sizeKey){
   if(!contentBounds)contentBounds=boundsOf(contentBoxes());const bounds=boundsOf([...(contentBounds?[contentBounds]:[]),viewBox]);if(!bounds)return;
   const scale=Math.max(Number.EPSILON,Math.min((miniSize.w-12)/bounds.w,(miniSize.h-12)/bounds.h));
   miniFrame={scale,x:bounds.x,y:bounds.y,ox:(miniSize.w-bounds.w*scale)/2,oy:(miniSize.h-bounds.h*scale)/2};miniFrameVersion=miniContentVersion;miniFrameSize=sizeKey;
  }
  const transform=gesture?.miniTransform||miniFrame;miniTransform=transform;
  const place=(element,box)=>{element.style.left=(transform.ox+(box.x-transform.x)*transform.scale)+'px';element.style.top=(transform.oy+(box.y-transform.y)*transform.scale)+'px';element.style.width=Math.max(1,box.w*transform.scale)+'px';element.style.height=Math.max(1,box.h*transform.scale)+'px'};
  const transformKey=JSON.stringify(transform);
  if(miniPaintVersion!==miniContentVersion||miniPaintTransform!==transformKey){
   for(const group of groups)place(miniGroups.get(group),group);
   for(const topic of topics){const box=miniNodes.get(topic.id);place(box,nodeBox(topic.id));box.classList.toggle('selected',canvasSelection.has(topic.id))}
   miniPaintVersion=miniContentVersion;miniPaintTransform=transformKey;
  }
  place(miniWindow,viewBox)
 }
 function flush(timestamp){
  frameId=0;if(!current())return;advanceEdgePan(timestamp);if(!current())return;
  if(dirtyNodes.size||dirtyGroups.size)invalidateContent();
  for(const id of dirtyNodes){const card=cards.get(id),box=nodeBox(id);if(!card)continue;card.style.left=box.x+'px';card.style.top=box.y+'px';card.style.width=box.w+'px';const topic=topicIndex.get(id),height=box.h;card.style.height=height===null?'':height+'px';if(isCanvasShape(topic))canvasPaintShape(card,{...topic,canvasW:box.w,canvasH:box.h});const editor=cardParts.get(id)?.content;if(editor?.parentNode===shapeEditorLayer){editor.style.left=box.x+'px';editor.style.top=(box.y+box.h+16)+'px'}}dirtyNodes.clear();
  for(const id of dirtyGroups){const group=groupIndex.get(id),frame=groupFrames.get(id);if(!group||!frame)continue;frame.style.left=group.x+'px';frame.style.top=group.y+'px';frame.style.width=group.w+'px';frame.style.height=group.h+'px'}dirtyGroups.clear();
  for(const id of dirtyEdges)if(edgeIndex.has(id)&&edgeNodes.has(id))drawEdge(edgeIndex.get(id));dirtyEdges.clear();
  scene.style.transform=`translate(${canvasViewport.x}px,${canvasViewport.y}px) scale(${canvasViewport.zoom})`;
  const grid=Math.max(8,22*canvasViewport.zoom);viewport.style.backgroundSize=grid+'px '+grid+'px';viewport.style.backgroundPosition=canvasViewport.x+'px '+canvasViewport.y+'px';
  nodeTools.hidden=!canvasSelected||Boolean(canvasEditing);if(canvasSelected){const b=nodeBox(canvasSelected);nodeTools.style.left=(b.x+b.w/2)+'px';nodeTools.style.top=(b.y-62)+'px'}
  selectionStatus.textContent=canvasSelection.size?canvasSelection.size+' 已选':'';zoomStatus.textContent=(canvasViewport.zoom<.01?(canvasViewport.zoom*100).toFixed(2):Math.round(canvasViewport.zoom*100))+'%';
  if(preview){const [sx,sy]=anchor(nodeBox(preview.from),preview.side),bend=Math.max(40,Math.min(160,Math.hypot(preview.x-sx,preview.y-sy)/2)),[cx,cy]=push(preview.side,sx,sy,bend);previewPath.setAttribute('d',`M ${sx} ${sy} C ${cx} ${cy}, ${preview.x} ${preview.y}, ${preview.x} ${preview.y}`);previewPath.setAttribute('visibility','visible')}else previewPath.setAttribute('visibility','hidden');
  // Hit testing must see the painted transform, including stationary-pointer pan.
  if(gesture?.pointer)gesture.hitTest?.(gesture.pointer);
  drawMini();positionEdgeEditor();paintReconnectHandles();canvasViews.set(parentId,{...canvasViewport})
 }
 const zoomAt=(zoom,cx,cy)=>{const next=Math.max(.00005,Math.min(2.5,zoom)),wx=(cx-canvasViewport.x)/canvasViewport.zoom,wy=(cy-canvasViewport.y)/canvasViewport.zoom;canvasViewport={zoom:next,x:cx-wx*next,y:cy-wy*next};schedule()};
 const zoomCentre=factor=>zoomAt(canvasViewport.zoom*factor,viewportSize.w/2,viewportSize.h/2);
 const fitBoxes=boxes=>{const b=boundsOf(boxes);if(!b)return;const zoom=Math.max(.00005,Math.min(1.2,Math.min(Math.max(1,viewportSize.w-112)/b.w,Math.max(1,viewportSize.h-112)/b.h)));canvasViewport={zoom,x:viewportSize.w/2-(b.x+b.w/2)*zoom,y:viewportSize.h/2-(b.y+b.h/2)*zoom};schedule()};
 const fitView=()=>fitBoxes(contentBoxes()),fitSelection=()=>fitBoxes([...canvasSelection].map(id=>{const b=nodeBox(id);return {...b,y:b.y-24,h:b.h+24}}));
 const focus=id=>{if(!positions.has(id))return;select([id],id);const b=nodeBox(id),zoom=Math.min(1.2,Math.max(.00005,Math.min(Math.max(1,viewportSize.w-112)/b.w,Math.max(1,viewportSize.h-112)/(b.h+24))));canvasViewport={zoom,x:viewportSize.w/2-(b.x+b.w/2)*zoom,y:viewportSize.h/2-(b.y+b.h/2)*zoom};schedule();viewport.focus({preventScroll:true})};
 const groupBounds=()=>{const b=boundsOf([...canvasSelection].map(nodeBox));return b?{x:Math.round(Math.max(-1000000,b.x-32)),y:Math.round(Math.max(-1000000,b.y-48)),w:Math.max(180,Math.ceil(b.w+64)),h:Math.max(140,Math.ceil(b.h+80))}:{x:Math.round((viewportSize.w/2-canvasViewport.x)/canvasViewport.zoom-260),y:Math.round((viewportSize.h/2-canvasViewport.y)/canvasViewport.zoom-180),w:520,h:360}};
 const clampPosition=value=>Math.max(-1000000,Math.min(1000000,Math.round(value)));
 const newPosition=()=>({x:clampPosition((viewportSize.w/2-canvasViewport.x)/canvasViewport.zoom-150),y:clampPosition((viewportSize.h/2-canvasViewport.y)/canvasViewport.zoom-120)});
 const prepareExport=()=>{if(!current())return false;if(frameId||dirtyNodes.size||dirtyGroups.size||dirtyEdges.size){if(frameId)cancelAnimationFrame(frameId);flush()}return true};
 const exportBox=id=>{const card=cards.get(id);if(!current()||!card?.isConnected)return null;const x=parseFloat(card.style.left),y=parseFloat(card.style.top),w=card.offsetWidth,h=card.offsetHeight;return Number.isFinite(x)&&Number.isFinite(y)&&w>0&&h>0?{x,y,w,h}:null};
 const locateImported=ids=>{
  if(gesture||pinch||touchBlocked||keyGesture||canvasEditing||!editable())return false;
  const wanted=new Set(ids),cardIds=topics.filter(topic=>wanted.has(topic.id)).map(topic=>topic.id),boxes=[...cardIds.map(id=>{const box=nodeBox(id);return {...box,y:box.y-24,h:box.h+24}}),...groups.filter(group=>wanted.has(group.id)).map(group=>({x:group.x,y:group.y-28,w:group.w,h:group.h+28}))];
  if(!boxes.length)return false;select(cardIds);fitBoxes(boxes);viewport.focus({preventScroll:true});return true
 };
 const runtime={arrange,arrangementCount:()=>arrangementUnits().length,reconnectEdge:openReconnect,editEdgeLabel:openEdgeLabel,refreshEdgeEditor,focus,groupBounds,locateImported,selectMembers:ids=>{select(ids.filter(id=>positions.has(id)));if(canvasSelection.size)fitSelection()},nodeBox:id=>positions.has(id)?nodeBox(id):null,prepareExport,exportBox,newPosition,ready:editable,importReady:(allowedDialog=null)=>!gesture&&!pinch&&!touchBlocked&&!touchPointers.size&&!keyGesture&&!canvasEditing&&!canvasConnect&&!canvasMenu&&![...canvasDrafts.values()].some(draft=>draft.saving)&&![...document.querySelectorAll('dialog[open]')].some(dialog=>dialog!==allowedDialog)&&editable(),matches:()=>current()&&Boolean(state)&&viewport.parentNode===p&&(!parentId||state.topics.some(topic=>topic.id===parentId)),reconcile};canvasRuntime=runtime;
 // Relation inspection is view-only and bounded. Paths are expanded only for the
 // displayed rows, never across the edge index, and full paths only on demand.
 const relationsPanel=el('aside','canvas-relations-panel'),relationsHeading=el('strong','canvas-relations-heading'),relationsScope=el('div','canvas-relations-scope'),relationsFilters=el('div','canvas-relations-filters'),relationsRows=el('div','canvas-relations-rows'),relationsFooter=el('div','canvas-relations-footer');
 relationsPanel.id='canvasRelations-'+uid();relationsPanel.hidden=true;relationsPanel.setAttribute('role','region');relationsPanel.setAttribute('aria-label','知识关系');relationsRows.setAttribute('role','list');
 const relationPageSize=16;
 let relationToggle=null,relationReturn=null,relationCard='',relationEdge='',relationKind='all',relationPage=0;
 const relationKinds=[['all','全部'],['projected','跨层'],['internal','内部'],['reference','出入']];
 const relationKindLabel=relation=>relation.presentation==='projected'?'跨层':relation.presentation==='internal'?'内部':relation.presentation==='reference'?'出入':'直连';
 const relationButton=(label,action,unavailable=false,cls='canvas-relation-action')=>{const button=btn(label,action,cls);button.disabled=busy||unavailable;button.dataset.uiDisabled=String(unavailable);return button};
 function closeRelations(restoreFocus=true){relationsPanel.hidden=true;relationsRows.replaceChildren();relationToggle?.setAttribute('aria-expanded','false');if(restoreFocus){if(relationReturn?.isConnected)relationReturn.focus?.({preventScroll:true});else viewport.focus({preventScroll:true})}}
 const relationClose=relationButton('×',()=>closeRelations());relationClose.setAttribute('aria-label','关闭关系');
 const relationsHead=el('div','canvas-relations-head');relationsHead.append(relationsHeading,relationClose);relationsPanel.append(relationsHead,relationsScope,relationsFilters,relationsRows,relationsFooter);p.append(relationsPanel);
 function revealRelationEndpoint(endpoint){
  if(!editable())return;endpoint=scope.resolveEndpoint(endpoint.topicId);if(!endpoint.reveal)return;
  const target=endpoint.reveal;
  if(target.parentId===parentId){closeRelations(false);focus(target.topicId)}else{canvasOpen(target.parentId);canvasRuntime?.focus?.(target.topicId)}
 }
 function relationEndpointRow(endpoint,label){
  const row=el('div','canvas-relation-endpoint'),name=relationButton(endpoint.title||(endpoint.topic?'未命名':'节点不存在'),()=>revealRelationEndpoint(endpoint),!endpoint.reveal,'canvas-relation-endpoint-link');
  const direction=label==='起'?'from':'to';name.dataset.relationControl=direction;name.title=endpoint.title||endpoint.topicId;name.setAttribute('aria-label',label+'：'+(endpoint.title||endpoint.topicId)+'，定位节点');row.append(el('span','canvas-relation-direction',label),name);
  const kind=endpoint.kind==='scope'?'当前画布':endpoint.kind==='external'?'画布外':endpoint.kind==='projected'?'子图内':endpoint.kind==='missing'?'已缺失':'';
  if(kind)row.append(el('small','canvas-relation-location',kind));
  if(endpoint.topic){
   const path=endpoint.path,ancestors=[];let cursor=path?.parent;
   for(let count=0;cursor&&count<3;count++,cursor=cursor.parent)ancestors.push(cursor.title||'未命名');
   const details=el('details','canvas-relation-path'),summary=el('summary','',(cursor?'… / ':'')+ancestors.reverse().join(' / ')||'全部节点'),text=el('p');
   summary.dataset.relationControl=direction+'-path';details.dataset.relationDetail=JSON.stringify([direction,endpoint.topicId]);summary.title='展开完整路径';if(path&&!path.complete)summary.append(el('span','canvas-relation-path-warning',' · 路径不完整'));
   details.dataset.endpoint=endpoint.topicId;details.append(summary,text);details.ontoggle=()=>{if(!details.open){text.textContent='';return}if(!current()||relationsPanel.hidden)return;const path=scope.resolveEndpoint(endpoint.topicId).path,parts=[];for(let node=path;node;node=node.parent)parts.push(node.title||'未命名');text.textContent=(path?.complete?'全部节点 / ':'… / ')+parts.reverse().join(' / ')};row.append(details)
  }
  return row;
 }
 let relationsPaintKey='';
 function paintRelations(){
  const base=relationCard?(scope.relationshipsByCard.get(relationCard)||[]):scope.relationships,counts=new Map([['all',base.length],['projected',0],['internal',0],['reference',0]]);
  for(const relation of base)if(counts.has(relation.presentation))counts.set(relation.presentation,counts.get(relation.presentation)+1);
  const rows=relationEdge?base.filter(relation=>relation.edgeId===relationEdge):relationKind==='all'?base:base.filter(relation=>relation.presentation===relationKind),pages=Math.max(1,Math.ceil(rows.length/relationPageSize));
  relationPage=Math.max(0,Math.min(relationPage,pages-1));
  const openPaths=new Set([...relationsRows.querySelectorAll('.canvas-relation-path[open]')].map(details=>details.dataset.endpoint));
  const displayed=rows.slice(relationPage*relationPageSize,(relationPage+1)*relationPageSize),endpointKey=endpoint=>{const ancestors=[];let path=endpoint.path?.parent;for(let count=0;path&&count<3;count++,path=path.parent)ancestors.push([path.id,path.title]);return [endpoint.topicId,endpoint.title,endpoint.kind,endpoint.parentId,ancestors,Boolean(path),endpoint.breadcrumbComplete,openPaths.has(endpoint.topicId)?endpoint.breadcrumb:null]};
  const paintKey=JSON.stringify([relationCard,topicIndex.get(relationCard)?.title,relationEdge,relationKind,relationPage,rows.length,[...counts],displayed.map(relation=>[relation.edgeId,relation.edge.canvasSourceKind,canvasHasLabel(relation.edge),relation.edge.canvasLabel,relation.edge.label,relation.edge.relation,relation.edge.note,relation.presentation,endpointKey(relation.fromAnchor),endpointKey(relation.toAnchor)])]);
  if(paintKey===relationsPaintKey&&relationsRows.childNodes.length)return;relationsPaintKey=paintKey;
  const savedScroll=relationsRows.scrollTop,focused=document.activeElement,focusRow=focused?.closest?.('.canvas-relation-row'),focusKey=focused?.dataset?.relationControl||'',focusEdge=focusRow?.dataset.edge,openDetails=new Set();
  for(const row of relationsRows.querySelectorAll('[data-edge]'))[...row.querySelectorAll('details')].forEach(detail=>{if(detail.open)openDetails.add(JSON.stringify([row.dataset.edge,detail.dataset.relationDetail]))});
  const focusedFilter=relationsFilters.contains(focused)?[...relationsFilters.children].indexOf(focused):-1,focusedFooter=relationsFooter.contains(focused)?[...relationsFooter.children].indexOf(focused):-1;
  relationsHeading.textContent='关系 · '+rows.length;relationsScope.replaceChildren();relationsFilters.replaceChildren();relationsRows.replaceChildren();relationsFooter.replaceChildren();
  if(relationCard){const cardTitle=topicIndex.get(relationCard)?.title||'节点',scopeTitle=el('span','',cardTitle);scopeTitle.title=cardTitle;relationsScope.append(scopeTitle,relationButton('全部节点',()=>{if(!editable())return;relationCard='';relationEdge='';relationPage=0;paintRelations();relationsFilters.querySelector('[aria-pressed=true]')?.focus()}))}
  if(relationEdge)relationsScope.append(relationButton('全部关系',()=>{if(!editable())return;relationEdge='';relationPage=0;paintRelations();relationsFilters.querySelector('[aria-pressed=true]')?.focus()}));
  relationsScope.hidden=!relationCard&&!relationEdge;
  if(!relationEdge)for(const [key,label]of relationKinds){const tab=relationButton(label+' '+counts.get(key),()=>{if(!editable())return;relationKind=key;relationPage=0;paintRelations();relationsFilters.querySelector('[aria-pressed=true]')?.focus();relationsRows.scrollTop=0},false,'canvas-relation-filter');tab.setAttribute('aria-pressed',String(relationKind===key));relationsFilters.append(tab)}
  relationsFilters.hidden=Boolean(relationEdge);
  for(const relation of rows.slice(relationPage*relationPageSize,(relationPage+1)*relationPageSize)){
   const row=el('article','canvas-relation-row'),head=el('div','canvas-relation-row-head'),actions=el('div','canvas-relation-actions');row.setAttribute('role','listitem');row.dataset.edge=relation.edgeId;
   head.append(el('span','canvas-relation-kind',relationKindLabel(relation)),el('strong','',canvasSourceEdge(relation.edge)?canvasRawLabel(relation.edge):(canvasEdgeLabel(relation.edge)||'关系')));
   const editLabel=relationButton('编辑标签',()=>openEdgeLabel(relation.edgeId));editLabel.dataset.relationControl='label';
   actions.append(relationButton('编辑',()=>{if(!editable())return;const live=scope.relationshipIndex.get(relation.edgeId);if(live)edgeEditor(live.edge,null,null,null,editable)},!relation.fromAnchor.topic||!relation.toAnchor.topic),relationButton('删除',()=>{if(!editable())return;const live=scope.relationshipIndex.get(relation.edgeId);if(live)deleteCanvasEdge(live.edge)}));
   actions.firstChild.dataset.relationControl='edit';actions.lastChild.dataset.relationControl='delete';actions.prepend(editLabel);if(reconnectAllowed(relation.edgeId))actions.append(relationButton('更换起点',()=>openReconnect(relation.edgeId,'from')),relationButton('更换终点',()=>openReconnect(relation.edgeId,'to')));
   row.append(head,relationEndpointRow(relation.fromAnchor,'起'),relationEndpointRow(relation.toAnchor,'止'));
   if(relation.edge.note){const note=el('details','canvas-relation-note');note.dataset.relationDetail='note';note.append(el('summary','','说明'),el('p','',relation.edge.note));note.firstChild.dataset.relationControl='note';row.append(note)}
   row.append(actions);relationsRows.append(row)
  }
  if(!rows.length)relationsRows.append(el('p','canvas-relations-empty','暂无关系'));
  const page=el('span','',rows.length?(relationPage+1)+' / '+pages:'0 / 0');page.setAttribute('role','status');relationsFooter.append(relationButton('←',()=>changeRelationsPage(-1),relationPage===0),page,relationButton('→',()=>changeRelationsPage(1),relationPage>=pages-1));
  relationsFooter.firstChild.setAttribute('aria-label','上一页关系');relationsFooter.lastChild.setAttribute('aria-label','下一页关系');
  for(const row of relationsRows.querySelectorAll('[data-edge]')){[...row.querySelectorAll('details')].forEach(detail=>{detail.open=openDetails.has(JSON.stringify([row.dataset.edge,detail.dataset.relationDetail]))});if(focusEdge===row.dataset.edge)[...row.querySelectorAll('[data-relation-control]')].find(control=>control.dataset.relationControl===focusKey)?.focus({preventScroll:true})}
  if(focusedFilter>=0)relationsFilters.children[focusedFilter]?.focus({preventScroll:true});if(focusedFooter>=0)relationsFooter.children[focusedFooter]?.focus({preventScroll:true});
  if(document.activeElement===document.body&&focused&&!focused.isConnected&&focusRow)relationClose.focus({preventScroll:true});relationsRows.scrollTop=savedScroll;
 }
 function changeRelationsPage(delta){
  if(!editable())return;relationPage+=delta;paintRelations();relationsRows.scrollTop=0;const target=delta<0?relationsFooter.firstChild:relationsFooter.lastChild;(target.disabled?relationClose:target).focus({preventScroll:true})
 }
 function openRelations({cardId='',edgeId='',kind='all'}={},source=null){
  if(!editable())return;relationCard=cardId;relationEdge=edgeId;relationKind=kind;relationPage=0;relationReturn=source||document.activeElement;relationsPanel.hidden=false;relationToggle?.setAttribute('aria-expanded','true');paintRelations();relationsRows.scrollTop=0;relationClose.focus({preventScroll:true})
 }
 relationsPanel.onpointerdown=relationsPanel.onclick=relationsPanel.ondblclick=relationsPanel.onwheel=event=>event.stopPropagation();
 relationsPanel.onkeydown=event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();closeRelations()}};
 const commitChange=async(next,message,rollback)=>{const generation=graphGeneration;if(!editable()||generation!==graphGeneration){if(generation===graphGeneration){rollback();schedule()}return}
  const sameScope=message.startsWith('已移入「')===false;
  try{if(sameScope&&stageCanvasGeometry(next))return;}catch(error){rollback();schedule();notify(error.message,true);return;}
  const ok=await mutate(next,message);if(!ok&&current()&&generation===graphGeneration){rollback();schedule()}};
 const clearDrop=()=>{if(dropId)cards.get(dropId)?.classList.remove('connection-target');dropId='';preview=null;schedule()};
 const release=old=>{try{if(old.capture.hasPointerCapture?.(old.pointerId))old.capture.releasePointerCapture(old.pointerId)}catch{}};
 const stopGesture=(commit,event)=>{
  const old=gesture;if(!old||event&&event.pointerId!==old.pointerId)return;
  const valid=commit&&current()&&(!old.modifies||editable());if(gesture!==old)return;if(commit&&valid&&event){old.move?.(event);old.hitTest?.(event)}gesture=null;release(old);viewport.classList.remove('is-panning','is-connecting');
  if(old.moved||old.suppressClick||!commit){blockedPointerClicks.add(old.pointerId);canvasDragEndedAt=Date.now();suppressClicksUntil=Date.now()+500}
  if(commit&&valid&&current())old.commit?.(event,old);else old.cancel?.();schedule()
 };
 const beginGesture=(event,handlers,{modifies=true,kind='',suppressClick=false,miniTransform:miniMap=null,edgePan=false,panBoxes=null}={})=>{
  if(gesture||pinch||touchBlocked||!current())return false;
  finishKeyboard(false);const element=event.target.closest?.('.canvas-node,.canvas-group'),record=focusRecords.find(item=>item.element===element);if(record)focusRecord(record,false);else viewport.focus({preventScroll:true});canvasKeyFocus=true;if(!current()||(modifies&&!editable()))return false;
  event.preventDefault();event.stopPropagation();closeCanvasMenu();
  const capture=event.target.closest?.('.canvas-node,.canvas-group')||viewport;gesture={...handlers,capture,pointerId:event.pointerId,modifies,moved:false,suppressClick,miniTransform:miniMap,edgePan,panBoxes,pointer:null,panTime:null,panX:0,panY:0};
  if(kind)viewport.classList.add(kind);try{capture.setPointerCapture(event.pointerId)}catch{gesture=null;handlers.cancel?.();viewport.classList.remove('is-panning','is-connecting');return false}return true
 };
 const pointAt=event=>{const rect=viewport.getBoundingClientRect();return {x:(event.clientX-rect.left-canvasViewport.x)/canvasViewport.zoom,y:(event.clientY-rect.top-canvasViewport.y)/canvasViewport.zoom}};
 const clampMove=(dx,dy,boxes=[])=>{let minX=-Infinity,maxX=Infinity,minY=-Infinity,maxY=Infinity;for(const box of boxes){minX=Math.max(minX,-1000000-box.x);maxX=Math.min(maxX,1000000-box.x);minY=Math.max(minY,-1000000-box.y);maxY=Math.min(maxY,1000000-box.y)}return {dx:Math.max(minX,Math.min(maxX,dx)),dy:Math.max(minY,Math.min(maxY,dy))}};
 // Always derive from the gesture's original geometry. Screen motion and the
 // accumulated viewport displacement share the same scale, so later pointer
 // events cannot overwrite the distance already travelled by edge auto-pan.
 const moveDelta=(event,start,boxes=[])=>clampMove((event.clientX-start.x-(gesture?.panX||0))/start.zoom,(event.clientY-start.y-(gesture?.panY||0))/start.zoom,boxes);
 function advanceEdgePan(timestamp){
  const old=gesture;if(!old?.edgePan||!old.moved||!old.pointer)return;
  if(document.hidden||!current()||!editable()){if(gesture===old)stopGesture(false);return}if(gesture!==old)return;
  const pointer=old.pointer;
  if(!(pointer.buttons&1)||!old.capture.isConnected){stopGesture(false);return}
  const rect=viewport.getBoundingClientRect(),left=Math.max(0,rect.left),top=Math.max(0,rect.top),right=Math.min(innerWidth,rect.right),bottom=Math.min(innerHeight,rect.bottom),x=pointer.clientX,y=pointer.clientY;
  const surface=document.elementFromPoint(x,y);
  if(right<=left||bottom<=top||x<left||x>right||y<top||y>bottom||!surface||!viewport.contains(surface)||surface.closest?.('.canvas-parent-editor,.canvas-relations-panel')){old.panTime=null;return}
  // A 64px edge band ramps up to 600 screen px/s. Clamp elapsed time after a
  // stalled frame; never turn tab suspension into a large geometry jump.
  const speed=(position,min,max)=>{const band=Math.min(64,(max-min)/4);return position<min+band?Math.pow((min+band-position)/band,2):position>max-band?-Math.pow((position-max+band)/band,2):0};
  let vx=speed(x,left,right),vy=speed(y,top,bottom);const length=Math.hypot(vx,vy);if(!length){old.panTime=null;return}if(length>1){vx/=length;vy/=length}
  if(!Number.isFinite(timestamp)){old.panTime=null;return}
  const elapsed=old.panTime===null?0:Math.max(0,Math.min(32,timestamp-old.panTime));old.panTime=timestamp;
  if(!elapsed){schedule();return}
  let dx=vx*600*elapsed/1000,dy=vy*600*elapsed/1000;
  // Keep both dragged origins and the view within the supported coordinate
  // envelope. A view already outside it may move back, but must never snap.
  if(old.panBoxes){const delta=clampMove(-dx/canvasViewport.zoom,-dy/canvasViewport.zoom,old.panBoxes());dx=-delta.dx*canvasViewport.zoom;dy=-delta.dy*canvasViewport.zoom}
  const extent=1000000*canvasViewport.zoom;
  dx=Math.max(Math.min(0,-extent-canvasViewport.x),Math.min(Math.max(0,viewportSize.w+extent-canvasViewport.x),dx));dy=Math.max(Math.min(0,-extent-canvasViewport.y),Math.min(Math.max(0,viewportSize.h+extent-canvasViewport.y),dy));
  if(!dx&&!dy){old.panTime=null;return}
  canvasViewport.x+=dx;canvasViewport.y+=dy;old.panX+=dx;old.panY+=dy;
  // Reuse only the last real event from this captured pointer. No synthetic
  // input is dispatched, and commit/rollback still belong to stopGesture.
  old.move?.(pointer);schedule()
 }
 const moved=(event,start)=>Math.hypot(event.clientX-start.x,event.clientY-start.y)>(event.pointerType==='touch'?9:event.pointerType==='pen'?5:3);
 const restorePoints=starts=>{for(const [id,point]of starts){positions.set(id,{...point});markNode(id)}};
 const writePoints=(next,ids)=>{const changes=new Set(ids);for(const topic of next.topics)if(changes.has(topic.id)){const point=positions.get(topic.id);topic.canvasX=Math.round(point.x);topic.canvasY=Math.round(point.y)}};
 // Pointer and keyboard group moves use the same membership snapshot.
 function groupMoveStarts(group){
  const inside=box=>box.x>=group.x&&box.y>=group.y&&box.x+box.w<=group.x+group.w&&box.y+box.h<=group.y+group.h;
  const explicit=canvasHasMembers(group),members=new Set(explicit?group.memberIds:[]),owned=new Set(groups.filter(canvasHasMembers).flatMap(item=>item.memberIds));
  const movedGroups=explicit?[group]:groups.filter(item=>item===group||!canvasHasMembers(item)&&inside(item));
  if(movedGroups.some(item=>!canvasUniqueGroup(item.id)))return null;
  if(!canvasShapesSupported()&&(isCanvasShapeSet(group)||topics.some(topic=>isCanvasShape(topic)&&(explicit?members.has(topic.id):!owned.has(topic.id)&&inside(nodeBox(topic.id))))))return null;
  return {starts:new Map(topics.filter(topic=>explicit?members.has(topic.id):!owned.has(topic.id)&&inside(nodeBox(topic.id))).map(topic=>[topic.id,{...positions.get(topic.id)}])),groupStarts:new Map(movedGroups.map(item=>[item,{...item}]))}
 }
 // Key repeats form one local transaction. Only the final arrow keyup saves;
 // Escape, focus loss, hidden tab, pointer input and navigation roll it back.
 function finishKeyboard(commit){const old=keyGesture;if(!old)return;if(commit){const valid=editable()&&(!old.groupStarts||old.revision===revision);if(keyGesture!==old)return;if(!valid){finishKeyboard(false);return}}keyGesture=null;if(!commit)for(const key of old.keys)cancelledGeometryKeys.add(key);if(commit){const next=old.next();if(next){void commitChange(next,old.message,old.rollback);return}}old.rollback();schedule()}
 function arrangementUnits(){
  const ids=canvasChosenIds(),chosen=new Set(ids),seen=new Set(),units=[];
  for(const id of ids){
   if(seen.has(id)||!positions.has(id))continue;
   const set=groups.find(group=>isCanvasShapeSet(group)&&group.memberIds.includes(id));
   const members=set?set.memberIds.filter(member=>chosen.has(member)&&positions.has(member)):[id];
   if(set&&members.length!==set.memberIds.length)continue;
   members.forEach(member=>seen.add(member));const box=boundsOf(members.map(nodeBox));
   if(box)units.push({ids:members,group:set||null,...box})
  }
  return units
 }
 function arrange(command){
  if(!editable()||gesture||keyGesture||pinch||touchBlocked||canvasEditing||canvasConnect)return;
  if(!['left','centerX','right','top','centerY','bottom','spaceX','spaceY'].includes(command))return;
  const units=arrangementUnits(),spacing=command.startsWith('space');if(units.length<(spacing?3:2))return;
  if(units.some(unit=>unit.ids.some(id=>isCanvasShape(topicIndex.get(id))))&&!canvasRequireShapes())return;
  const bounds=boundsOf(units),horizontal=['left','centerX','right','spaceX'].includes(command),axis=horizontal?'x':'y',size=horizontal?'w':'h';
  const ordered=spacing?units.slice().sort((a,b)=>a[axis]-b[axis]):units;
  let cursor=ordered[0][axis],gap=0;
  if(spacing){const first=ordered[0],last=ordered.at(-1);gap=(last[axis]+last[size]-first[axis]-ordered.reduce((sum,unit)=>sum+unit[size],0))/(ordered.length-1)}
  const moves=ordered.map((unit,index)=>{
   let target;
   if(spacing){target=index===ordered.length-1?unit[axis]:cursor;cursor+=unit[size]+gap}
   else if(command==='left'||command==='top')target=bounds[axis];
   else if(command==='right'||command==='bottom')target=bounds[axis]+bounds[size]-unit[size];
   else target=bounds[axis]+(bounds[size]-unit[size])/2;
   return {unit,delta:Math.round(target-unit[axis])}
  });
  if(!moves.some(move=>move.delta))return;
  const next=clone(canvasGeometryView(state)),nextTopics=new Map(next.topics.map(topic=>[topic.id,topic]));
  for(const {unit,delta}of moves){
   const boxes=[...unit.ids.map(id=>positions.get(id)),...(unit.group?[unit.group]:[])];
   if(boxes.some(box=>box[axis]+delta<-1000000||box[axis]+delta>1000000)){notify('排版超出画布范围',true);return}
   for(const id of unit.ids){const topic=nextTopics.get(id),point=positions.get(id);topic.canvasX=Math.round(point.x+(horizontal?delta:0));topic.canvasY=Math.round(point.y+(horizontal?0:delta))}
   if(unit.group){const group=canvasScopeGroup(unit.group.id,next);if(!group)return;group[axis]=Math.round(unit.group[axis]+delta)}
  }
  void commitChange(next,spacing?'节点间距已保存':'节点对齐已保存',()=>{})
 }
 function keyboardGeometry(event,{topic=null,group=null,resize=false}={}){
  const arrow=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key);if(event.isComposing||!arrow||!resize&&!event.altKey)return false;
  event.preventDefault();event.stopPropagation();if(cancelledGeometryKeys.has(event.key)){if(event.repeat)return true;cancelledGeometryKeys.delete(event.key)}if(gesture||pinch||touchBlocked)return true;
  const previous=keyGesture;if(!editable()||previous&&keyGesture!==previous)return true;if(keyGesture?.groupStarts&&keyGesture.revision!==revision){finishKeyboard(false);return true}
  if(topic){topic=topicIndex.get(topic.id);if(!topic||!positions.has(topic.id))return true;if(!canvasShapesSupported()&&(isCanvasShape(topic)||!resize&&canvasSelection.has(topic.id)&&[...canvasSelection].some(id=>isCanvasShape(topicIndex.get(id)))))return true;if(resize&&canvasShapeSetFor(topic.id))return true}if(resize&&isCanvasShapeSet(group))return true;if(group&&(!groupIndex.has(group)||!canvasScopeGroup(group.id)))return true;
  const kind=resize?'resize':'move',target=topic||group;if(keyGesture&&(keyGesture.target!==target||keyGesture.kind!==kind))finishKeyboard(false);
  if(!keyGesture){
   const movement=group&&!resize?groupMoveStarts(group):null;if(group&&!resize&&!movement)return true;
   const movingIds=topic&&!resize?(canvasShapeModel?canvasShapeModel.expandCanvasShapeSelection(state,canvasSelection.has(topic.id)?[...canvasSelection]:[topic.id],parentId):canvasSelection.has(topic.id)?[...canvasSelection]:[topic.id]):[];
   const starts=movement?.starts||(topic&&!resize?new Map(movingIds.map(id=>[id,{...positions.get(id)}])):null),groupStarts=movement?.groupStarts||(topic&&!resize?shapeSetMoveStarts(movingIds):null),base=resize?{...(topic?sizes.get(topic.id):group)}:null;
   const markGroup=()=>dirtyGroups.add(group);
   const rollback=()=>{if(starts){restorePoints(starts);if(groupStarts)for(const [local,point]of groupStarts){Object.assign(local,point);dirtyGroups.add(local)}}else if(topic){sizes.set(topic.id,{...base});markNode(topic.id)}else{Object.assign(group,base);markGroup()}};
   const next=()=>{
    const result=clone(canvasGeometryView(state));
    if(starts){
     const nodesChanged=[...starts].some(([id,point])=>Math.round(positions.get(id).x)!==Math.round(point.x)||Math.round(positions.get(id).y)!==Math.round(point.y)),groupsChanged=groupStarts&&[...groupStarts].some(([local,point])=>Math.round(local.x)!==Math.round(point.x)||Math.round(local.y)!==Math.round(point.y));
     if(!nodesChanged&&!groupsChanged)return null;writePoints(result,starts.keys());
     if(groupStarts)for(const local of groupStarts.keys()){const saved=canvasScopeGroup(local.id,result);if(!saved||!groupIndex.has(local))return null;saved.x=Math.round(local.x);saved.y=Math.round(local.y)}
    }else if(topic){const size=sizes.get(topic.id),width=Math.round(size.w),height=Math.round(size.h);if(width===Math.round(base.w)&&height===Math.round(base.h))return null;const saved=result.topics.find(item=>item.id===topic.id);if(!saved)return null;saved.canvasW=width;saved.canvasH=height}
    else{if(Math.round(group.w)===Math.round(base.w)&&Math.round(group.h)===Math.round(base.h))return null;const saved=canvasScopeGroup(group.id,result);if(!saved)return null;saved.w=Math.round(group.w);saved.h=Math.round(group.h)}return result
   };
   keyGesture={kind,target,focusElement:document.activeElement,keys:new Set(),starts,groupStarts,base,revision,rollback,next,message:resize?(topic?(isCanvasShape(topic)?'图形大小已保存':'节点大小已保存'):'分组大小已保存'):group?'分组与节点位置已保存':'节点位置已保存',markGroup}
  }
  keyGesture.keys.add(event.key);const step=event.shiftKey?20:2,dx=event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,dy=event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0;
  if(keyGesture.starts){
   const movingGroups=keyGesture.groupStarts?[...keyGesture.groupStarts.keys()]:[],delta=clampMove(dx,dy,[...[...keyGesture.starts.keys()].map(id=>positions.get(id)),...movingGroups]);
   for(const id of keyGesture.starts.keys()){const point=positions.get(id);point.x+=delta.dx;point.y+=delta.dy;markNode(id)}for(const local of movingGroups){local.x+=delta.dx;local.y+=delta.dy;dirtyGroups.add(local)}
  }else if(topic){const size=sizes.get(topic.id);if(isCanvasShape(topic))Object.assign(size,canvasShapeModel.canvasShapeResize(size,dx,dy));else{size.w=Math.max(180,Math.min(640,size.w+dx));size.h=Math.max(80,Math.min(8000,size.h+dy))};markNode(topic.id)}else{group.w=Math.max(120,Math.min(8000,group.w+dx));group.h=Math.max(100,Math.min(8000,group.h+dy));keyGesture.markGroup()}schedule();return true
 }
 function shapeSetMoveStarts(ids){const chosen=new Set(ids),sets=groups.filter(group=>isCanvasShapeSet(group)&&group.memberIds.some(id=>chosen.has(id)));return sets.length?new Map(sets.map(group=>[group,{...group}])):null}
 function beginNodeDrag(event,topic){
  if(event.button!==0||spaceDown||canvasConnect||canvasTouchSelect&&event.pointerType==='touch'||event.target.closest?.('button,a,input,textarea,select,[contenteditable=true],.canvas-inline-editor,.canvas-source-text-body,.canvas-markdown-preview'))return;
  const add=event.shiftKey||event.ctrlKey||event.metaKey,chosen=canvasSelection.has(topic.id)?[...canvasSelection]:add?[...canvasSelection,topic.id]:[topic.id],ids=canvasShapeModel?canvasShapeModel.expandCanvasShapeSelection(state,chosen,parentId):chosen,starts=new Map(ids.map(id=>[id,{...positions.get(id)}])),groupStarts=shapeSetMoveStarts(ids),previous=[...canvasSelection],previousFocus=canvasSelected,start={x:event.clientX,y:event.clientY,zoom:canvasViewport.zoom};
  if(!canvasShapesSupported()&&ids.some(id=>isCanvasShape(topicIndex.get(id))))return;
  const rollback=()=>{restorePoints(starts);if(groupStarts)for(const [group,base]of groupStarts){Object.assign(group,base);dirtyGroups.add(group)}select(previous,previousFocus)};
  beginGesture(event,{move:next=>{if(!gesture.moved&&!moved(next,start))return;if(!gesture.moved){gesture.moved=true;select(ids,topic.id)}const {dx,dy}=moveDelta(next,start,[...starts.values(),...(groupStarts?.values()||[])]);for(const [id,base]of starts){positions.set(id,{x:base.x+dx,y:base.y+dy});markNode(id)}if(groupStarts)for(const [group,base]of groupStarts){group.x=base.x+dx;group.y=base.y+dy;dirtyGroups.add(group)}schedule()},cancel:rollback,commit:(end,g)=>{
   if(!g.moved)return;
   const changed=(point,base)=>Math.round(point.x)!==Math.round(base.x)||Math.round(point.y)!==Math.round(base.y);
   // Returning to the start position needs no network write, except when an
   // explicit Alt drop may change the parent while coordinates stay unchanged.
   if(!end.altKey&&![...starts].some(([id,base])=>changed(positions.get(id),base))&&![...(groupStarts||[])].some(([group,base])=>changed(group,base))){rollback();return}
   const next=clone(end.altKey?state:canvasGeometryView(state));writePoints(next,ids);if(groupStarts)for(const group of groupStarts.keys()){const saved=canvasScopeGroup(group.id,next);if(!saved){rollback();schedule();return}saved.x=Math.round(group.x);saved.y=Math.round(group.y)}let message='节点位置已保存';
   // Flat shape sets stay in their current scope until explicitly ungrouped.
   if(end.altKey&&!groupStarts){for(const id of ids)cards.get(id).style.pointerEvents='none';const target=document.elementFromPoint(end.clientX,end.clientY)?.closest?.('.canvas-node'),targetId=target?.dataset.topic;for(const id of ids)cards.get(id).style.pointerEvents='';
    if(targetId&&positions.has(targetId)&&!isCanvasShape(topicIndex.get(targetId))&&!starts.has(targetId)&&!canvasAncestors(targetId).some(item=>starts.has(item.id))){let slot=childCounts.get(targetId)||0;for(const topic of next.topics)if(starts.has(topic.id)){topic.parentId=targetId;topic.canvasX=80+(slot%4)*300;topic.canvasY=80+Math.floor(slot/4)*190;slot++}message='已移入「'+topicIndex.get(targetId).title+'」';select([])}
   }
   if(end.altKey&&!message.startsWith('已移入「')&&canvasGeometrySupported()){
    const desired=clone(canvasGeometryView(state));writePoints(desired,ids);
    if(groupStarts)for(const local of groupStarts.keys()){const saved=canvasScopeGroup(local.id,desired);if(saved){saved.x=Math.round(local.x);saved.y=Math.round(local.y)}}
    void commitChange(desired,message,rollback)
   }else void commitChange(next,message,rollback)
  }},{edgePan:true,panBoxes:()=>[...ids.map(id=>positions.get(id)),...(groupStarts?.keys()||[])]})
 }
 function beginResize(event,topic){
  if(event.button!==0||spaceDown||canvasShapeSetFor(topic.id)||isCanvasShape(topic)&&!canvasShapesSupported())return;const shape=isCanvasShape(topic),start={x:event.clientX,y:event.clientY,zoom:canvasViewport.zoom},base={...sizes.get(topic.id)};
  const rollback=()=>{sizes.set(topic.id,{...base});markNode(topic.id)};
  beginGesture(event,{move:next=>{if(!gesture.moved&&!moved(next,start))return;gesture.moved=true;const dx=(next.clientX-start.x)/start.zoom,dy=(next.clientY-start.y)/start.zoom;if(shape)Object.assign(sizes.get(topic.id),canvasShapeModel.canvasShapeResize(base,dx,dy));else Object.assign(sizes.get(topic.id),{w:Math.max(180,Math.min(640,base.w+dx)),h:Math.max(80,Math.min(8000,base.h+dy))});markNode(topic.id);schedule()},cancel:rollback,commit:(_event,g)=>{if(!g.moved)return;const size=sizes.get(topic.id),width=Math.round(size.w),height=Math.round(size.h);if(width===base.w&&height===base.h){rollback();return}const next=clone(canvasGeometryView(state)),saved=next.topics.find(item=>item.id===topic.id);saved.canvasW=width;saved.canvasH=height;void commitChange(next,shape?'图形大小已保存':'节点大小已保存',rollback)}})
 }
 function beginConnection(event,topic,side){
  if(event.button!==0||spaceDown||isCanvasShape(topic)&&!canvasShapesSupported())return;const [x,y]=anchor(nodeBox(topic.id),side),start={x:event.clientX,y:event.clientY};
  const hitTest=next=>{if(!gesture?.moved)return;const target=document.elementFromPoint(next.clientX,next.clientY)?.closest?.('.canvas-node'),id=target?.dataset.topic,nextDrop=target&&cards.get(id)===target&&id!==topic.id&&positions.has(id)&&(!isCanvasShape(topicIndex.get(id))||canvasShapeModel.canvasShapeContains(topicIndex.get(id).canvasShape,nodeBox(id),pointAt(next)))?id:'';if(dropId!==nextDrop){if(dropId)cards.get(dropId)?.classList.remove('connection-target');dropId=nextDrop;if(dropId)cards.get(dropId).classList.add('connection-target')}};
  const update=next=>{if(!gesture.moved&&!moved(next,start))return;const point=pointAt(next);preview={from:topic.id,side,...point};gesture.moved=true;schedule()};
  if(beginGesture(event,{move:update,hitTest,cancel:clearDrop,commit:(_event,g)=>{const target=dropId;clearDrop();canvasConnect=g.moved?null:topic.id;updateHint();if(target)edgeEditor(null,topic.id,target,topics.map(item=>item.id),editable)}},{kind:'is-connecting',suppressClick:true,edgePan:true})){canvasConnect=null;updateHint();preview={from:topic.id,side,x,y};schedule()}
 }
 function createGroup(group){
  const frame=el('section','canvas-group'),label=el('div','canvas-group-label',canvasGroupLabel(group)),handle=el('button','canvas-group-resize');groupFrames.set(group,frame);dirtyGroups.add(group);
  label.classList.toggle('canvas-source-label',canvasSourceGroup(group));registerFocus(frame,null,group);frame.setAttribute('role','group');handle.onkeydown=event=>keyboardGeometry(event,{group,resize:true});handle.title='方向键调整大小，Shift 加速';frame.setAttribute('aria-label',(isCanvasShapeSet(group)?'图形组合：':canvasHasMembers(group)?'成员分组：':'旧式范围框：')+group.title);

  frame.dataset.membership=canvasHasMembers(group)?'explicit':'legacy';label.title=isCanvasShapeSet(group)?'拖动移动整个组合；解组后可调整单个图形大小':canvasHasMembers(group)?'成员固定；拖动只移动成员，调整边框不改变成员':'旧式范围框；右键可用所选节点设置成员';
  if(group.color){frame.style.borderColor=group.color;frame.style.background=group.color+'22'}handle.type='button';handle.tabIndex=-1;handle.setAttribute('aria-label','调整分组大小');frame.append(label,handle);handle.hidden=isCanvasShapeSet(group);frame.classList.toggle('canvas-shape-set',isCanvasShapeSet(group));frame.classList.toggle('selected',isCanvasShapeSet(group)&&group.memberIds.some(id=>canvasSelection.has(id)));if(isCanvasShapeSet(group))shapeLayer.append(frame);else scene.insertBefore(frame,edges);
  frame.onclick=event=>{if(!isCanvasShapeSet(group)||!editable()||Date.now()-canvasDragEndedAt<250||event.target.closest?.('button'))return;event.stopPropagation();if(event.shiftKey||event.ctrlKey||event.metaKey||canvasTouchSelect){const first=group.memberIds[0];if(first)toggleSelection(first)}else select(group.memberIds,group.memberIds[0])};
  frame.oncontextmenu=event=>{if(editable()&&groupIndex.has(group))openCanvasGroupMenu(event,group)};frame.ondblclick=event=>{if(event.target.closest?.('button')||Date.now()-canvasDragEndedAt<250)return;event.stopPropagation();if(editable()&&groupIndex.has(group))canvasGroupTitle(group)};
  handle.onpointerdown=event=>{if(isCanvasShapeSet(group)||event.button!==0||spaceDown||!editable()||!groupIndex.has(group)||!canvasScopeGroup(group.id))return;const base={...group},start={x:event.clientX,y:event.clientY,zoom:canvasViewport.zoom},rollback=()=>{Object.assign(group,base);dirtyGroups.add(group)};
   beginGesture(event,{move:next=>{if(!gesture.moved&&!moved(next,start))return;gesture.moved=true;group.w=Math.max(120,Math.min(8000,base.w+(next.clientX-start.x)/start.zoom));group.h=Math.max(100,Math.min(8000,base.h+(next.clientY-start.y)/start.zoom));dirtyGroups.add(group);schedule()},cancel:rollback,commit:(_event,g)=>{if(!g.moved)return;const next=clone(canvasGeometryView(state)),saved=canvasScopeGroup(group.id,next);if(!saved){rollback();schedule();return}saved.w=Math.round(group.w);saved.h=Math.round(group.h);void commitChange(next,'分组大小已保存',rollback)}})
  };
  frame.onpointerdown=event=>{
   if(isCanvasShapeSet(group)){if(editable()&&groupIndex.has(group)){const member=topicIndex.get(group.memberIds[0]);if(member)beginNodeDrag(event,member)}return}
   if(event.button!==0||spaceDown||event.shiftKey||canvasTouchSelect&&event.pointerType==='touch'||event.target.closest?.('button')||!editable()||!groupIndex.has(group)||!canvasScopeGroup(group.id))return;
   const movement=groupMoveStarts(group);if(!movement)return;
   const {starts,groupStarts}=movement,start={x:event.clientX,y:event.clientY,zoom:canvasViewport.zoom};
   const rollback=()=>{restorePoints(starts);for(const [id,base]of groupStarts){Object.assign(groupIndex.get(id),base);dirtyGroups.add(id)}};
   beginGesture(event,{move:next=>{if(!gesture.moved&&!moved(next,start))return;gesture.moved=true;const {dx,dy}=moveDelta(next,start,[...starts.values(),...groupStarts.values()]);for(const [id,base]of starts){positions.set(id,{x:base.x+dx,y:base.y+dy});markNode(id)}for(const [id,base]of groupStarts){const local=groupIndex.get(id);local.x=base.x+dx;local.y=base.y+dy;dirtyGroups.add(id)}schedule()},cancel:rollback,commit:(_event,g)=>{if(!g.moved)return;const next=clone(canvasGeometryView(state));writePoints(next,starts.keys());for(const local of groupStarts.keys()){const saved=canvasScopeGroup(local.id,next);if(!saved){rollback();schedule();return}saved.x=Math.round(local.x);saved.y=Math.round(local.y)}void commitChange(next,'分组与节点位置已保存',rollback)}},{edgePan:true,panBoxes:()=>[...[...starts.keys()].map(id=>positions.get(id)),...groupStarts.keys()]})
  };
  const box=el('span','canvas-mini-group');miniGroups.set(group,box);mini.prepend(box)
 }
 function updateGroup(group){const frame=groupFrames.get(group),label=frame.querySelector('.canvas-group-label');frame.classList.toggle('canvas-shape-set',isCanvasShapeSet(group));frame.querySelector('.canvas-group-resize').hidden=isCanvasShapeSet(group);label.textContent=canvasGroupLabel(group);label.classList.toggle('canvas-source-label',canvasSourceGroup(group));frame.setAttribute('aria-label',(isCanvasShapeSet(group)?'图形组合：':canvasHasMembers(group)?'成员分组：':'旧式范围框：')+group.title);frame.dataset.membership=canvasHasMembers(group)?'explicit':'legacy';label.title=isCanvasShapeSet(group)?'拖动移动整个组合；解组后可调整单个图形大小':canvasHasMembers(group)?'成员固定；拖动只移动成员，调整边框不改变成员':'旧式范围框；右键可用所选节点设置成员';frame.style.borderColor=group.color||'';frame.style.background=group.color?group.color+'22':'';dirtyGroups.add(group)}
 for(const group of groups)createGroup(group);
 function createCard(topic){
  const id=topic.id,card=el('article','canvas-node'),head=el('div','canvas-node-head'),pill=el('span','canvas-node-field'),content=el('div','canvas-node-content'),grip=el('span','canvas-drag-grip','⠿');content.style.display='flex';
  grip.title='拖动移动，双击打开';grip.setAttribute('aria-hidden','true');
  cards.set(id,card);cardParts.set(id,{head,pill,content,headerSignature:'',bodySignature:'',ports:[]});card.dataset.topic=id;card.classList.toggle('selected',canvasSelection.has(id));card.style.left=positions.get(id).x+'px';card.style.top=positions.get(id).y+'px';card.style.width=sizes.get(id).w+'px';card.tabIndex=-1;card.setAttribute('role','group');head.append(pill);card.append(head,content,grip);
  const live=()=>positions.has(id)?topicIndex.get(id):null;
  card.oncontextmenu=event=>{if(event.target.closest?.('input,textarea,a,button'))return;if(editable()&&live()){if(!canvasSelection.has(id))select([id],id);openCanvasMenu(event,live())}};
  card.onclick=event=>{if(!current()||!fresh()||!live()||Date.now()-canvasDragEndedAt<250||event.target.closest?.('button,a,input,textarea'))return;event.stopPropagation();
   if(connectTo(live()))return;selectedEdgeId='';paintReconnectHandles();
   if(event.shiftKey||event.ctrlKey||event.metaKey||canvasTouchSelect){toggleSelection(id)}else select([id],id)
  };
  const resize=el('button','canvas-resize');resize.type='button';resize.setAttribute('aria-label','调整节点宽高');resize.onpointerdown=event=>{if(editable()&&live())beginResize(event,live())};resize.onkeydown=event=>{if(live())keyboardGeometry(event,{topic:live(),resize:true})};resize.title='拖动调整宽高，或用方向键；Shift 加速';card.append(resize);
  for(const [side,label]of [['left','左'],['right','右'],['top','上'],['bottom','下']]){const port=el('button','canvas-port canvas-port-'+side);port.type='button';port.title='拖动连接';port.onpointerdown=event=>{if(editable()&&live())beginConnection(event,live(),side)};port.onclick=event=>{event.stopPropagation();if(event.detail===0&&editable()&&live()){canvasConnect=id;updateHint();focusRecord(focusRecords.find(record=>record.topic?.id===id))}};card.append(port);cardParts.get(id).ports.push([port,label])}
  card.onpointerdown=event=>{if(editable()&&live())beginNodeDrag(event,live())};card.ondblclick=event=>{if(event.target.closest?.('button,a,input,textarea')||Date.now()-canvasDragEndedAt<250||!editable()||!live())return;event.stopPropagation();canvasActivate(live())};
  registerFocus(card,topic);(isCanvasShape(topic)?shapeLayer:scene).append(card);
  const box=el('span','canvas-mini-node');miniNodes.set(id,box);mini.insertBefore(box,miniWindow);updateCard(id);markNode(id)
 }
 function updateCard(id){
  const topic=topicIndex.get(id),card=cards.get(id),parts=cardParts.get(id);if(!topic||!card)return;
  const children=childCounts.get(id)||0,kind=topic.canvasKind||(children?'canvas':'topic'),count=scope.relationshipsByCard.get(id)?.length||0,draft=canvasDrafts.get(id),editing=canvasEditing===id;
  const shape=isCanvasShape(topic),sourceText=canvasSourceText(topic),height=canvasFixedHeight(topic)??240;card.classList.toggle('canvas-native-shape',shape);card.classList.toggle('canvas-shape-member',Boolean(canvasShapeSetFor(id)));const resize=card.querySelector('.canvas-resize');resize.hidden=Boolean(canvasShapeSetFor(id))||shape&&!canvasShapesSupported();for(const [port]of parts.ports)port.hidden=shape&&!canvasShapesSupported();resize.setAttribute('aria-label',shape?'调整图形宽高':'调整节点宽高');resize.title='拖动调整宽高，或用方向键；Shift 加速';if(shape)canvasPaintShape(card,topic);else card.querySelector(':scope > .canvas-shape-graphic')?.remove();card.classList.toggle('canvas-source-text',sourceText);card.classList.toggle('canvas-fixed-height',height!==null);card.style.height=height===null?'':height+'px';
  const referencedNote=canvasLinkedNote(topic),headerSignature=JSON.stringify([topic.title,topic.field,topic.canvasColor,topic.canvasShape,topic.canvasFill,topic.canvasStroke,topic.canvasStrokeWidth,topic.canvasStrokeStyle,kind,count,sourceText,canvasNoteReference(topic),referencedNote?noteTitle(referencedNote.body):null,Boolean(draft&&canvasDraftChanged(draft)),draft&&canvasDraftStatus(draft)]);
  if(parts.headerSignature!==headerSignature){
   parts.headerSignature=headerSignature;card.dataset.label=topic.title||'未命名';card.dataset.kind=kind;card.style.background=shape?'':topic.canvasColor||'';parts.content.querySelector('.canvas-source-text-body')?.setAttribute('aria-label','Markdown 原文：'+topic.title);parts.pill.textContent=topic.field||'知识域';parts.pill.hidden=true;
   if(count){if(!parts.count){parts.count=btn('',event=>{event.stopPropagation();openRelations({cardId:id},event.currentTarget)},'canvas-node-relation-count');parts.count.tabIndex=focusedRecord?.element===card?0:-1;parts.head.append(parts.count)}parts.count.textContent='↔ '+count;parts.count.title=count+' 条关系，含子图';parts.count.setAttribute('aria-label','查看「'+topic.title+'」的 '+count+' 条关系，含子图')}else{parts.count?.remove();parts.count=null}
   if(shape&&canvasNoteReference(topic)){
    if(!parts.noteLink){parts.noteLink=btn('▤',event=>{event.stopPropagation();const live=topicIndex.get(id);if(!live)return;if(canvasLinkedNote(live))void canvasOpenLinkedNote(live);else canvasManageNote(live)},'text-btn canvas-note-open canvas-shape-note-open');parts.head.append(parts.noteLink)}
    const label=referencedNote?'打开笔记：'+noteTitle(referencedNote.body):'笔记已删除或不可用，重新关联';parts.noteLink.title=label;parts.noteLink.setAttribute('aria-label',label);parts.noteLink.tabIndex=focusedRecord?.element===card?0:-1;
   }else{parts.noteLink?.remove();parts.noteLink=null}
   const dirty=Boolean(draft&&canvasDraftChanged(draft));if(dirty){if(!parts.badge){parts.badge=el('span','canvas-draft-badge');parts.head.append(parts.badge)}parts.badge.textContent=canvasDraftStatus(draft)}else{parts.badge?.remove();parts.badge=null}parts.head.hidden=!dirty&&!parts.noteLink;
   for(const [port,label]of parts.ports)port.setAttribute('aria-label','从'+topic.title+'的'+label+'侧连接');miniNodes.get(id).title=topic.title||'';miniNodes.get(id).dataset.shape=shape?topic.canvasShape:'';miniNodes.get(id).style.background=shape?canvasShapeModel.canvasShapeStyle(topic).fill==='none'?'transparent':canvasShapeModel.canvasShapeStyle(topic).fill:'';
   card.setAttribute('aria-label',(canvasSelection.has(id)?'已选，':'')+'知识域节点：'+(topic.title||''));
  }
  if(parts.editing!==editing){parts.editing=editing;card.classList.toggle('editing',editing)}
  if(shape&&editing){parts.content.classList.add('canvas-shape-editor');parts.content.setAttribute('aria-label','编辑图形：'+topic.title);if(parts.content.parentNode!==shapeEditorLayer)shapeEditorLayer.append(parts.content);const box=nodeBox(id);parts.content.style.left=box.x+'px';parts.content.style.top=(box.y+box.h+16)+'px'}else if(parts.content.parentNode!==card){parts.content.classList.remove('canvas-shape-editor');parts.content.removeAttribute('aria-label');parts.content.style.left=parts.content.style.top='';card.append(parts.content)}
  let editor=parts.content.querySelector('.canvas-inline-editor');
  const pendingEditor=draftCards.get(id)?.querySelector('.canvas-inline-editor');if(editing&&!editor&&pendingEditor&&pendingEditor.canvasDraft===draft){parts.content.replaceChildren(pendingEditor);editor=pendingEditor;parts.bodySignature=''}
  // Preserve the actual input nodes, selection and composition while the same
  // draft is open. Never write live input values from an incoming graph snapshot.
  if(editing&&editor&&editor.canvasDraft===draft){editor.refreshCanvasDraft?.();return}
  const linkedNote=canvasLinkedNote(topic),bodySignature=JSON.stringify([editing,kind,sourceText,topic.canvasFile,topic.canvasSubpath,topic.canvasUrl,topic.canvasShape,topic.title,children,topic.note,topic.question,topic.projectRef,topic.projectRef&&projectCanvasSignature(topic),canvasNoteReference(topic),linkedNote?.body,linkedNote?.updatedAt]);
  if(parts.bodySignature===bodySignature&&!editing)return;parts.bodySignature=bodySignature;
  parts.content.replaceChildren();
  if(editing)parts.content.append(canvasInlineEditor(topic));
  else if(topic.projectRef&&projectModel){parts.content.append(projectCanvasPreview(topic))}
  else if(shape){const label=el('div','canvas-shape-label',topic.title);parts.content.append(label)}
  else if(canvasSourceReference(topic)){parts.content.append(canvasReferencePreview(topic))}
  else if(sourceText){
   const body=el('pre','canvas-source-text-body');body.textContent=topic.note;body.tabIndex=0;body.setAttribute('aria-label','Markdown 原文：'+topic.title);
   body.onpointerdown=body.onkeydown=event=>event.stopPropagation();body.onclick=event=>{event.stopPropagation();if(editable())select([id],id)};body.ondblclick=event=>{event.stopPropagation();if(editable())canvasEditTopic(topicIndex.get(id))};parts.content.append(body)
  }
  else if(kind==='drawing'){const preview=el('div','canvas-drawing-preview');preview.append(el('span','canvas-draw-icon','✎'),el('small','','Drawing'));parts.content.append(preview)}
  else if(kind==='canvas'||children){const open=btn('',event=>{event.stopPropagation();if(!editable())return;const target=topicIndex.get(id);if(target&&!connectTo(target))canvasOpen(id)},'canvas-node-file-preview canvas-file-open');open.append(el('span','canvas-file-mark','▣'),el('strong','canvas-file-title',topic.title));open.setAttribute('aria-label','打开「'+topic.title+'」');parts.content.append(open)}
  else if(kind==='link'){const preview=el('div','canvas-link-preview'),href=String(topic.note||topic.question||'').match(/https?:\/\/[^\s)]+/)?.[0];preview.append(el('span','canvas-link-icon','↗'));if(href){const open=link(href,href);open.onclick=event=>event.stopPropagation();preview.append(open)}else preview.append(el('span','','未设置链接'));parts.content.append(preview)}
  else{if(topic.canvasText!==true&&topic.title&&(!canvasNoteReference(topic)||topic.note))parts.content.append(el('div','canvas-node-title',topic.title));if(topic.note)parts.content.append(canvasMarkdownPreview(topic.note));else if(!canvasNoteReference(topic))parts.content.append(el('p','canvas-node-placeholder','双击编辑'))}
  if(!editing&&!sourceText&&!shape&&canvasNoteReference(topic)){const reference=canvasNotePreview(topic);reference.querySelector('.canvas-note-open').tabIndex=focusedRecord?.element===card?0:-1;parts.content.append(reference)}
  markNode(id)
 }
 function paintShapeLayers(){
  if(!canvasShapeModel)return;let layer=0;
  for(const unit of canvasShapeModel.canvasShapePaintUnits(state,parentId)){
   const local=unit.group?groups.find(group=>group.id===unit.id&&isCanvasShapeSet(group)):null,frame=local&&groupFrames.get(local);if(frame){if(frame.parentNode!==shapeLayer)shapeLayer.append(frame);frame.style.zIndex=String(++layer)}
   for(const topic of unit.topics){const card=cards.get(topic.id);if(!card)continue;if(card.parentNode!==shapeLayer)shapeLayer.append(card);card.dataset.paintLayer=String(++layer);card.style.zIndex=card.dataset.paintLayer;const miniature=miniNodes.get(topic.id);if(miniature)mini.insertBefore(miniature,miniWindow)}
  }
 }
 for(const topic of topics)createCard(topic);
 paintShapeLayers();
 focusedRecord=focusRecords.find(record=>canvasInputFocus?.parentId===parentId&&canvasInputFocus.kind===(record.topic?'node':'group')&&canvasInputFocus.id===(record.topic?.id||record.group.id))||focusRecords.find(record=>record.topic?.id===canvasSelected)||focusRecords.find(record=>record.topic)||focusRecords[0];syncFocus();
 for(const [id,draft]of newDrafts){const card=canvasNewDraftCard(id,draft);draftCards.set(id,card);scene.append(card)}
 const toolButton=(text,label,fn)=>{const button=btn(text,fn,'canvas-tool-btn');button.setAttribute('aria-label',label);button.title=label;return button};
 nodeTools.append(toolButton('✎','编辑节点',()=>{const topic=topicIndex.get(canvasSelected);if(topic)canvasActivate(topic)}),toolButton('↗','连接节点',()=>{canvasConnect=canvasSelected;updateHint()}),toolButton('🗑','删除选中节点',()=>canvasDeleteSelection()),toolButton('🎨','节点颜色',event=>{const topic=topicIndex.get(canvasSelected);if(topic)openCanvasPalette(event,topic)}),toolButton('⌖','聚焦节点',()=>focus(canvasSelected)),toolButton('▦','将所选节点分组',canvasAddGroup));scene.append(nodeTools);
 function beginPan(event){
  const initial={...canvasViewport},start={x:event.clientX,y:event.clientY},clear=event.button===0&&!spaceDown;
  beginGesture(event,{move:next=>{if(!gesture.moved&&!moved(next,start))return;gesture.moved=true;canvasViewport={...initial,x:initial.x+next.clientX-start.x,y:initial.y+next.clientY-start.y};schedule()},cancel:()=>{canvasViewport={...initial}},commit:(_event,g)=>{if(!g.moved&&clear){selectedEdgeId='';paintReconnectHandles();select([]);canvasConnect=null;updateHint()}}},{modifies:false,kind:'is-panning'});viewport.focus({preventScroll:true})
 }
 // Capture touch identities before card/port handlers. A second contact always
 // cancels the unsaved one-pointer transaction before viewport-only pinch/pan.
 const touchPoint=event=>({x:event.clientX,y:event.clientY});
 const releaseTouch=id=>{try{if(viewport.hasPointerCapture?.(id))viewport.releasePointerCapture(id)}catch{}};
 function clearTouches(){const ids=[...touchPointers.keys()];touchPointers.clear();pinch=null;touchBlocked=false;for(const id of ids){blockedPointerClicks.add(id);releaseTouch(id)}if(ids.length){canvasDragEndedAt=Date.now();suppressClicksUntil=Date.now()+600}}
 function movePinch(){if(!pinch||!current())return;const [a,b]=pinch.ids.map(id=>touchPointers.get(id));if(!a||!b)return;const rect=viewport.getBoundingClientRect(),x=(a.x+b.x)/2-rect.left,y=(a.y+b.y)/2-rect.top,zoom=Math.max(.00005,Math.min(2.5,pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/pinch.distance));canvasViewport={zoom,x:x-pinch.world.x*zoom,y:y-pinch.world.y*zoom};schedule()}
 viewport.addEventListener('pointerdown',event=>{
  if(!current())return;
  if(event.pointerType==='touch'){
   if(nativeInput(event.target)){if(touchPointers.size){stopGesture(false);clearTouches()}return}
   touchPointers.set(event.pointerId,touchPoint(event));
   if(touchPointers.size>=2||touchBlocked){
    event.preventDefault();event.stopPropagation();finishKeyboard(false);transferringTouch=true;const beforeView={...canvasViewport};stopGesture(false);canvasViewport=beforeView;canvasConnect=null;clearDrop();updateHint();touchBlocked=true;for(const id of touchPointers.keys())blockedPointerClicks.add(id);suppressClicksUntil=Date.now()+600;
    if(!pinch&&touchPointers.size===2){const ids=[...touchPointers.keys()],a=touchPointers.get(ids[0]),b=touchPointers.get(ids[1]),mid={clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2};pinch={ids,zoom:canvasViewport.zoom,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),world:pointAt(mid)}}
    try{for(const id of touchPointers.keys())viewport.setPointerCapture(id)}catch{clearTouches()}finally{transferringTouch=false}return
   }
  }
  if(nativeInput(event.target))return;if(event.button===1||event.button===0&&spaceDown)beginPan(event)
 },true);
 viewport.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.defaultPrevented||nativeInput(event.target)||event.target.closest?.('.canvas-node,.canvas-new-draft,.canvas-node-tools,.canvas-edge-hit,.canvas-edge-label,button,a'))return;
  if(!event.shiftKey&&!canvasTouchSelect){beginPan(event);return}
  const first=pointAt(event),rect=viewport.getBoundingClientRect(),screen={x:event.clientX-rect.left,y:event.clientY-rect.top},before=[...canvasSelection],beforeFocus=canvasSelected;selectionBox.hidden=false;
  selectionBox.style.left=screen.x+'px';selectionBox.style.top=screen.y+'px';selectionBox.style.width='0px';selectionBox.style.height='0px';
  const rollback=()=>{selectionBox.hidden=true;select(before,beforeFocus)};
  if(!beginGesture(event,{move:next=>{const point=pointAt(next),x=next.clientX-rect.left,y=next.clientY-rect.top;gesture.moved=true;selectionBox.style.left=Math.min(screen.x,x)+'px';selectionBox.style.top=Math.min(screen.y,y)+'px';selectionBox.style.width=Math.abs(x-screen.x)+'px';selectionBox.style.height=Math.abs(y-screen.y)+'px';const left=Math.min(first.x,point.x),top=Math.min(first.y,point.y),right=Math.max(first.x,point.x),bottom=Math.max(first.y,point.y),ids=new Set(before);for(const topic of topics){const box=nodeBox(topic.id);if(box.x<right&&box.x+box.w>left&&box.y<bottom&&box.y+box.h>top)ids.add(topic.id)}select(ids)},cancel:rollback,commit:()=>{selectionBox.hidden=true}},{modifies:false}))selectionBox.hidden=true;
  viewport.focus({preventScroll:true})
 });
 function openCanvasBackgroundMenu(event){
  if(!editable()||gesture||keyGesture||pinch||touchBlocked||document.querySelector('dialog[open]'))return;
  event.preventDefault();event.stopPropagation();closeCanvasMenu();
  const point=pointAt(event),coords={x:clampPosition(point.x),y:clampPosition(point.y)},menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','画布操作');
  const create=kind=>canvasCreateDraft(kind,coords,parentId,{preserveViewport:true});
  if(canvasShapesSupported())for(const [kind,label]of Object.entries(canvasShapeNames))menu.append(canvasMenuItem('在此插入'+label,()=>canvasInsertShape(kind,coords),'',kind==='ellipse'?'○':kind==='diamond'?'◇':'□'));
  menu.append(canvasMenuItem('在此新建文本',()=>create('note'),'','＋'),canvasMenuItem('插入已有笔记',()=>canvasInsertExistingNote(coords),'','▤'),canvasMenuItem('在此新建子图',()=>create('canvas'),'','▣'));
  appendCanvasArrange(menu,event);const chosen=canvasChosenIds();if(chosen.length)menu.append(canvasMenuItem('将所选 '+chosen.length+' 个节点分组',canvasAddGroup,'','▦'));
  menu.append(el('div','canvas-menu-sep'),canvasMenuItem('适应全图',fitView,'','⛶'));showCanvasMenu(menu,event)
 }
 viewport.addEventListener('contextmenu',event=>{if(nativeInput(event.target)||event.target.closest?.('.canvas-node,.canvas-new-draft,.canvas-parent-editor,.canvas-node-tools,.canvas-group,.canvas-edge-hit,.canvas-edge-label,button,a,[role=button]'))return;openCanvasBackgroundMenu(event)});
 viewport.addEventListener('dblclick',event=>{if(nativeInput(event.target)||!editable()||canvasConnect||Date.now()<suppressClicksUntil||event.target.closest?.('.canvas-node,.canvas-new-draft,.canvas-parent-editor,.canvas-node-tools,.canvas-group,.canvas-edge-hit,.canvas-edge-label,button,a,input,textarea'))return;const point=pointAt(event);canvasCreateDraft('note',{x:clampPosition(point.x),y:clampPosition(point.y)},parentId)});
 viewport.addEventListener('pointermove',event=>{if(touchPointers.has(event.pointerId))touchPointers.set(event.pointerId,touchPoint(event));if(touchBlocked){event.preventDefault();movePinch();return}const old=gesture;if(!old||event.pointerId!==old.pointerId)return;if(!current()||old.modifies&&!fresh()){if(gesture===old)stopGesture(false,event);return}if(gesture!==old)return;old.pointer=event;old.move?.(event)});
 const endPointer=(event,commit)=>{if(touchBlocked){event.preventDefault();event.stopPropagation();if(commit&&pinch){if(touchPointers.has(event.pointerId))touchPointers.set(event.pointerId,touchPoint(event));movePinch()}if(pinch?.ids.includes(event.pointerId))pinch=null;touchPointers.delete(event.pointerId);releaseTouch(event.pointerId);canvasDragEndedAt=Date.now();suppressClicksUntil=Date.now()+600;if(!touchPointers.size)touchBlocked=false;return}stopGesture(commit,event);touchPointers.delete(event.pointerId)};
 viewport.addEventListener('pointerup',event=>endPointer(event,true));viewport.addEventListener('pointercancel',event=>endPointer(event,false));viewport.addEventListener('lostpointercapture',event=>{if(transferringTouch)return;if(touchBlocked){if(touchPointers.has(event.pointerId)&&!viewport.hasPointerCapture?.(event.pointerId))clearTouches()}else{stopGesture(false,event);touchPointers.delete(event.pointerId)}});viewport.addEventListener('auxclick',event=>{if(event.button===1)event.preventDefault()});
 viewport.addEventListener('click',event=>{if(event.detail>0&&(blockedPointerClicks.has(event.pointerId)||Date.now()<suppressClicksUntil)&&!nativeInput(event.target)){blockedPointerClicks.delete(event.pointerId);event.preventDefault();event.stopImmediatePropagation()}},true);
 viewport.addEventListener('wheel',event=>{if(event.target.closest?.('.canvas-markdown-preview,.canvas-source-text-body')){if(!event.ctrlKey&&!event.metaKey&&!spaceDown)return}else if(nativeInput(event.target))return;event.preventDefault();if(gesture||keyGesture||touchBlocked||!current())return;const unit=event.deltaMode===1?16:event.deltaMode===2?viewportSize.h:1,dx=event.deltaX*unit,dy=event.deltaY*unit;
  if(event.ctrlKey||event.metaKey||spaceDown){const rect=viewport.getBoundingClientRect();zoomAt(canvasViewport.zoom*Math.exp(-Math.max(-60,Math.min(60,dy))*.01),event.clientX-rect.left,event.clientY-rect.top)}else{canvasViewport.x-=event.shiftKey&&!dx?dy:dx;canvasViewport.y-=event.shiftKey&&!dx?0:dy;schedule()}
 },{passive:false});
 viewport.onkeydown=event=>{
  if(!current()||event.isComposing||nativeInput(event.target)||document.querySelector('dialog[open]'))return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(keyGesture){finishKeyboard(false);return}if(gesture||touchBlocked){stopGesture(false);clearTouches();return}if(reconnectEditor){closeReconnect(true);return}if(selectedEdgeId){selectedEdgeId='';paintReconnectHandles();return}if(!relationsPanel.hidden){closeRelations();return}if(canvasConnect){canvasConnect=null;updateHint();return}select([]);return}
  const record=focusRecords.find(item=>item.element===event.target.closest?.('.canvas-node,.canvas-group'));
  if(isContextKey(event)&&(record||event.target===viewport)){event.preventDefault();event.stopPropagation();finishKeyboard(false);if(!record){openCanvasBackgroundMenu(canvasKeyboardMenuEvent(event,viewport,true));return}if(editable()&&record.element.isConnected&&(record.topic?positions.has(record.topic.id):groupIndex.has(record.group))){const context=canvasKeyboardMenuEvent(event,record.element);if(record.topic)openCardContext(context,record.topic.id);else openCanvasGroupMenu(context,record.group)}return}
  if(record&&event.altKey&&keyboardGeometry(event,{topic:record.topic,group:record.group}))return;
  if(keyGesture){if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){finishKeyboard(false)}else if(event.key!=='Tab'){event.preventDefault();event.stopPropagation();return}}
  if(event.target.closest?.('button,[role=button]'))return;
  if(gesture||touchBlocked)return;
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();navigateFocus(event.key,event.shiftKey);return}
  if(event.code==='Space'||event.key===' '){event.preventDefault();if(record?.topic&&event.shiftKey){if(!event.repeat){toggleSelection(record.topic.id)}}else{spaceDown=true;viewport.classList.add('space-pan')}return}
  if(event.shiftKey&&(event.code==='Digit1'||event.key==='!')){event.preventDefault();fitView()}
  else if(event.shiftKey&&(event.code==='Digit2'||event.key==='@')){event.preventDefault();fitSelection()}
  else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='a'){event.preventDefault();event.stopPropagation();select(topics.map(topic=>topic.id))}
  else if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();if(editable()){if(record?.group){if(groupIndex.has(record.group))canvasDeleteGroup(record.group)}else if(!record||record.element.isConnected)canvasDeleteSelection()}}
  else if(event.key==='Enter'&&editable()){event.preventDefault();if(record?.group){if(groupIndex.has(record.group))openCanvasGroupMenu(canvasKeyboardMenuEvent(event,record.element),record.group)}else{const topic=record?.topic||focusedRecord?.topic||topicIndex.get(canvasSelected);if(topic&&positions.has(topic.id)&&!connectTo(topic))canvasActivate(topic)}}
  else if((event.key==='n'||event.key==='N')&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&editable()){event.preventDefault();canvasAddNode()}
  else if(event.key==='+'||event.key==='='){event.preventDefault();zoomCentre(1.2)}else if(event.key==='-'){event.preventDefault();zoomCentre(1/1.2)}
 };
 const releaseSpace=event=>{cancelledGeometryKeys.delete(event.key);if(event.code==='Space'||event.key===' '){spaceDown=false;viewport.classList.remove('space-pan')}if(keyGesture?.keys.has(event.key)){keyGesture.keys.delete(event.key);if(!keyGesture.keys.size)finishKeyboard(true)}};
 const cancelOnBlur=()=>{closeReconnect(false);spaceDown=false;viewport.classList.remove('space-pan');finishKeyboard(false);stopGesture(false);clearTouches()};
 const cancelKeysOnPointer=event=>{blockedPointerClicks.delete(event.pointerId);finishKeyboard(false)},blockReleasedClick=event=>{if(blockedPointerClicks.has(event.pointerId)){canvasDragEndedAt=Date.now();suppressClicksUntil=Date.now()+600}},cancelKeysOnFocus=event=>{if(keyGesture&&event.target===keyGesture.focusElement&&event.relatedTarget!==event.target)finishKeyboard(false)};viewport.addEventListener('focusout',cancelKeysOnFocus);
 const visibility=()=>{if(document.hidden)cancelOnBlur()};window.addEventListener('keyup',releaseSpace);window.addEventListener('blur',cancelOnBlur);document.addEventListener('visibilitychange',visibility);document.addEventListener('pointerdown',cancelKeysOnPointer,true);window.addEventListener('pointerup',blockReleasedClick,true);window.addEventListener('pointercancel',blockReleasedClick,true);
 mini.onpointerdown=event=>{if(event.button!==0||!miniTransform)return;const before={...canvasViewport},transform={...miniTransform},rect=mini.getBoundingClientRect(),move=next=>{const x=transform.x+(next.clientX-rect.left-mini.clientLeft-transform.ox)/transform.scale,y=transform.y+(next.clientY-rect.top-mini.clientTop-transform.oy)/transform.scale;canvasViewport={...canvasViewport,x:viewportSize.w/2-x*canvasViewport.zoom,y:viewportSize.h/2-y*canvasViewport.zoom};schedule()};if(beginGesture(event,{move,cancel:()=>{canvasViewport={...before}},commit:()=>{}},{modifies:false,suppressClick:true,miniTransform:transform}))move(event)};
 mini.onkeydown=event=>{if(event.key==='Home'){event.preventDefault();fitView()}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();canvasViewport.x+=event.key==='ArrowLeft'?80:event.key==='ArrowRight'?-80:0;canvasViewport.y+=event.key==='ArrowUp'?80:event.key==='ArrowDown'?-80:0;schedule()}};
 const topbar=el('header','canvas-topbar'),crumbs=el('nav','canvas-crumbs'),sidebarSource=$('#menuToggle'),sidebarToggle=btn('',()=>{sidebarSource?.click();syncSidebar()},'canvas-icon-btn canvas-sidebar-toggle');crumbs.setAttribute('aria-label','思维图层级');
 sidebarToggle.innerHTML=sidebarSource?.innerHTML||'☰';sidebarToggle.title='切换侧栏';sidebarToggle.setAttribute('aria-label','切换侧栏');sidebarToggle.setAttribute('aria-controls','sidebar');
 const syncSidebar=()=>sidebarToggle.setAttribute('aria-expanded',sidebarSource?.getAttribute('aria-expanded')||'false'),sidebarObserver=typeof MutationObserver==='function'?new MutationObserver(syncSidebar):null;syncSidebar();if(sidebarSource)sidebarObserver?.observe(sidebarSource,{attributes:true,attributeFilter:['aria-expanded']});
 const sidebarClose=$('#closeSidebar'),restoreSidebarFocus=()=>{if(current())sidebarToggle.focus()};sidebarClose?.addEventListener('click',restoreSidebarFocus);
 const disabled=(button,value)=>{button.disabled=busy||value;button.dataset.uiDisabled=String(value);return button};
 const back=disabled(btn('←',()=>{if(!canvasParent)return;canvasForward.push(canvasParent);canvasOpen(parent?.parentId||'',true)},'canvas-icon-btn'),!parentId);back.setAttribute('aria-label','返回上一级');
 const forward=disabled(btn('→',()=>{const target=canvasForward.pop();if(target&&topicIndex.has(target))canvasOpen(target,true);else{canvasForward=[];render()}},'canvas-icon-btn'),!canvasForward.length);forward.setAttribute('aria-label','前进');
 const rootLayer=btn('▣',()=>canvasOpen(''),parentId?'canvas-crumb-root':'canvas-crumb-current');rootLayer.title='全部节点';rootLayer.setAttribute('aria-label','全部节点');crumbs.append(rootLayer);for(const ancestor of canvasAncestors(parentId)){crumbs.append(el('span','canvas-crumb-sep','/'),btn(ancestor.title,()=>canvasOpen(ancestor.id),ancestor.id===parentId?'canvas-crumb-current':'canvas-crumb-root'))}
 const help=()=>notify('拖动节点、分组或连线靠近画布边缘时自动平移；双指缩放平移；多选模式可点选或框选。方向键切换焦点，Shift＋方向键追加选择，Shift＋空格切换选择，Alt＋方向键移动节点或分组；缩放手柄方向键调整，Shift 加速，松键保存，Esc 或失焦取消。连接圆点后方向键选目标、Enter 连接；Shift+F10 菜单。空格或中键平移，Ctrl/Cmd＋滚轮缩放；Shift+1 全图，Shift+2 所选。');
 const pageMenu=btn('⋯',event=>{closeCanvasMenu();const menu=el('aside','canvas-context-menu');menu.setAttribute('role','menu');menu.append(canvasMenuItem('新建节点',canvasAddNode,'','＋'),canvasMenuItem(canvasSelection.size?'将所选节点分组':'新建分组',canvasAddGroup,'','▦'),canvasMenuItem('连接节点',()=>{canvasConnect=canvasConnect?null:'pending';updateHint()},'','↗'),canvasMenuItem('适应全图',fitView,'','⛶'),canvasMenuItem('聚焦所选',fitSelection,'','⌖'),canvasMenuItem('导入 Canvas…',canvasOpenImport,'','⇧'),canvasMenuItem('导出 Canvas',canvasExportJSON,'','⇩'),canvasMenuItem('导出 Markdown',canvasExportMarkdown,'','⇩'),canvasMenuItem('帮助',help,'','?'));showCanvasMenu(menu,event,'below')},'canvas-icon-btn');pageMenu.setAttribute('aria-label','画布菜单');
 topbar.append(sidebarToggle);topbar.append(back,forward,crumbs);if(parent){const editParent=btn('✎',()=>canvasEditTopic(parent),'canvas-icon-btn');editParent.title='编辑当前节点';editParent.setAttribute('aria-label','编辑当前节点');topbar.append(editParent)}topbar.append(selectionStatus,zoomStatus,pageMenu);p.append(topbar,hint);let draftTray=canvasDraftTray();if(draftTray)p.append(draftTray);p.append(viewport,mini);updateHint();
 function updateDraftTray(){if(!canvasPendingDrafts().length){draftTray?.remove();draftTray=null;return}if(!draftTray){draftTray=canvasDraftTray();if(draftTray)p.insertBefore(draftTray,viewport)}else draftTray.refreshCanvasDrafts?.()}
 runtime.refreshDraftStatus=id=>{if(!current())return;if(cards.has(id))updateCard(id);const draft=canvasDrafts.get(id),badge=draftCards.get(id)?.querySelector('.canvas-draft-badge');if(draft&&badge)badge.textContent=canvasDraftStatus(draft);updateDraftTray()};
 runtime.focusDraft=id=>{if(!current())return;const draft=canvasDrafts.get(id),card=cards.get(id)||draftCards.get(id);if(!draft||!card)return;const box=positions.has(id)?nodeBox(id):{x:draft.x,y:draft.y,w:300,h:160};fitBoxes([{...box,h:card.offsetHeight||box.h}]);(cardParts.get(id)?.content||card).querySelector(!(draft.canvasText||topicIndex.get(id)?.canvasText)&&(draft.isNew||isCanvasShape(topicIndex.get(id)))?'.canvas-inline-title':'.canvas-inline-note')?.focus({preventScroll:true})};
 let empty=null;
 function updateEmpty(){const needed=!topics.length&&!groups.length&&!newDrafts.length;if(!needed){empty?.remove();empty=null;return}if(!empty){empty=el('div','canvas-empty canvas-empty-overlay');empty.append(el('p'),btn('＋ 新建文本',canvasAddNode,'primary'));viewport.append(empty)}empty.firstChild.textContent=parent?'「'+parent.title+'」内部还没有节点':'还没有知识域'}
 updateEmpty();
 const rail=el('aside','canvas-rail');rail.setAttribute('aria-label','画布工具栏');
 const railButton=(label,icon,action,isDisabled=false)=>{const button=disabled(btn(icon,action,'canvas-rail-btn'),isDisabled);button.setAttribute('aria-label',label);button.title=label;return button};
 relationToggle=railButton('关系 · '+scope.relationships.length,'↔',()=>{if(relationsPanel.hidden)openRelations({},relationToggle);else closeRelations()});relationToggle.classList.add('canvas-relations-toggle');relationToggle.setAttribute('aria-expanded','false');relationToggle.setAttribute('aria-controls',relationsPanel.id);relationToggle.append(el('small','canvas-relations-total',scope.relationships.length));
 const miniButton=railButton('小地图','▧',()=>{canvasMinimapVisible=!canvasMinimapVisible;mini.hidden=!canvasMinimapVisible;miniButton.setAttribute('aria-pressed',String(canvasMinimapVisible));if(canvasMinimapVisible){miniSize={w:mini.clientWidth,h:mini.clientHeight};schedule()}});miniButton.setAttribute('aria-pressed',String(canvasMinimapVisible));
 const undoButton=railButton('撤销','↶',()=>void undoLibraryChange(),canvasGeometryStatus().pending||!libraryUndoStack.length),redoButton=railButton('重做','↷',()=>void redoLibraryChange(),canvasGeometryStatus().pending||!libraryRedoStack.length);
 const saveStatus=el('div','canvas-save-status'),saveMessage=el('span'),retrySave=btn('重试保存',()=>void resolveCanvasGeometry('retry'),'outline'),keepLocal=btn('保留本页位置',()=>void resolveCanvasGeometry('local'),'outline'),useCloud=btn('采用云端位置',()=>void resolveCanvasGeometry('cloud'),'outline');
 saveMessage.setAttribute('role','status');saveMessage.setAttribute('aria-live','polite');saveStatus.append(saveMessage,retrySave,keepLocal,useCloud);topbar.after(saveStatus);
 runtime.refreshHistory=()=>{if(current()){const status=canvasGeometryStatus();disabled(undoButton,status.pending||!libraryUndoStack.length);disabled(redoButton,status.pending||!libraryRedoStack.length);saveMessage.textContent=status.error||(status.pending?'位置正在保存…':'位置已同步');retrySave.hidden=!status.error||status.conflict;keepLocal.hidden=!status.conflict;useCloud.hidden=!status.error;for(const button of [retrySave,keepLocal,useCloud])disabled(button,busy||Boolean(canvasGeometryFlight));}};
 runtime.refreshHistory();
 const selectMode=railButton('多选模式','☑',()=>{canvasTouchSelect=!canvasTouchSelect;selectMode.setAttribute('aria-pressed',String(canvasTouchSelect));viewport.classList.toggle('touch-select',canvasTouchSelect)});selectMode.classList.add('canvas-select-mode');selectMode.setAttribute('aria-pressed',String(canvasTouchSelect));viewport.classList.toggle('touch-select',canvasTouchSelect);
 
 const railSeparator=()=>{const separator=el('span','canvas-rail-separator');separator.setAttribute('aria-hidden','true');return separator};
 rail.append(selectMode,relationToggle,railSeparator(),railButton('适应全图 · Shift+1','⛶',fitView),railButton('聚焦所选 · Shift+2','⌖',fitSelection),railButton('放大','＋',()=>zoomCentre(1.2)),railButton('缩小','−',()=>zoomCentre(1/1.2)),miniButton,railSeparator(),undoButton,redoButton,railSeparator(),railButton('导出 Canvas','⇩',canvasExportJSON),railButton('帮助','?',help));p.append(rail);
 const dock=el('div','canvas-dock');dock.setAttribute('aria-label','快速新建');if(canvasShapesSupported())dock.append(railButton('插入图形','◇',openCanvasShapeInsert));dock.append(railButton('新建文本','T',canvasAddNode),railButton('插入笔记','▤',()=>canvasInsertExistingNote()),railButton('新建画布','▢',()=>canvasAddFile('canvas')));p.append(dock);
 let parentEditor=null,crumbSignature=JSON.stringify(canvasAncestors(parentId).map(topic=>[topic.id,topic.title]));
 function updateParentEditor(){
  if(!parent||canvasEditing!==parent.id){parentEditor?.remove();parentEditor=null;return}
  if(parentEditor&&parentEditor.firstChild?.canvasDraft===canvasDrafts.get(parent.id)){parentEditor.firstChild.refreshCanvasDraft?.();return}
  parentEditor?.remove();parentEditor=el('section','canvas-context canvas-parent-editor');parentEditor.setAttribute('aria-label','编辑当前节点');parentEditor.append(canvasInlineEditor(parent));parentEditor.onpointerdown=parentEditor.onclick=parentEditor.ondblclick=parentEditor.onwheel=event=>event.stopPropagation();viewport.append(parentEditor)
 }
 updateParentEditor();
 viewportSize={w:viewport.clientWidth||900,h:viewport.clientHeight||480};if(!mini.hidden&&mini.clientWidth&&mini.clientHeight)miniSize={w:mini.clientWidth,h:mini.clientHeight};
 for(const [id,card]of cards)if(!isCanvasShape(topicIndex.get(id)))sizes.set(id,{w:card.offsetWidth||sizes.get(id).w,h:canvasFixedHeight(topicIndex.get(id))??240});
 if(typeof ResizeObserver==='function'){
  observer=new ResizeObserver(entries=>{if(!current())return;for(const entry of entries){if(entry.target===viewport){viewportSize={w:viewport.clientWidth,h:viewport.clientHeight}}else if(entry.target===mini){if(!mini.hidden&&mini.clientWidth&&mini.clientHeight)miniSize={w:mini.clientWidth,h:mini.clientHeight}}else if(entry.target.dataset.draft){if(draftCards.get(entry.target.dataset.draft)===entry.target)invalidateContent()}}schedule()});observer.observe(viewport);observer.observe(mini);for(const card of draftCards.values())observer.observe(card)
 }

 function reconcile(host){
  if(!current()||host!==p||!viewport.isConnected||viewport.parentNode!==p||!state||!Array.isArray(state.topics)||!Array.isArray(state.edges)||parentId&&!state.topics.some(topic=>topic.id===parentId))return false;
  if(reconciling)return false;reconciling=true;
  const focusedBefore=document.activeElement;
  try{
   let changed=false,nextSnapshot=graphSnapshot;const workspaceChanged=state!==sourceState||revision!==sourceRevision;
   const shown=canvasGeometryView(state);
   if(workspaceChanged){nextSnapshot=graphVersion(shown);changed=!sameGraph(graphSnapshot,nextSnapshot)}
   if(changed){
    // Cancel against the OLD local model before installing verified entities.
    // Calling this on an unchanged render would interrupt pan/pinch/key gestures.
    cancelOnBlur();closeCanvasMenu();graphGeneration++;
    const nextScope=canvasResolveScope(shown.topics,shown.edges,parentId);if(!nextScope.scopeValid)return false;
    const nextIds=new Set(nextScope.topics.map(topic=>topic.id));
    for(const [id,card]of cards)if(!nextIds.has(id)){observer?.unobserve(card);cardParts.get(id)?.content.remove();card.remove();miniNodes.get(id)?.remove();cards.delete(id);cardParts.delete(id);miniNodes.delete(id);positions.delete(id);sizes.delete(id);dirtyNodes.delete(id)}
    const oldGroups=groups,nextGroups=[],taken=new Set(),sourceGroups=canvasGroups(parentId,shown),oldBuckets=new Map(),exactBuckets=new Map(),nextCounts=new Map();
    for(const group of oldGroups){if(!oldBuckets.has(group.id))oldBuckets.set(group.id,[]);oldBuckets.get(group.id).push(group);const key=JSON.stringify([group.id,groupSignatures.get(group)]);if(!exactBuckets.has(key))exactBuckets.set(key,[]);exactBuckets.get(key).push(group)}for(const group of sourceGroups)nextCounts.set(group.id,(nextCounts.get(group.id)||0)+1);
    for(const saved of sourceGroups){
     const signature=JSON.stringify(saved),bucket=oldBuckets.get(saved.id)||[],unique=bucket.length===1&&nextCounts.get(saved.id)===1;
     // Duplicate legacy IDs remain separate object keys. Reuse only an exact,
     // unused record match; an ambiguous changed record gets a new local object.
     let local=unique?bucket[0]:exactBuckets.get(JSON.stringify([saved.id,signature]))?.pop();
     if(!local)local={...saved};taken.add(local);nextGroups.push(local);
     if(groupSignatures.get(local)!==signature){for(const key of Object.keys(local))if(!Object.hasOwn(saved,key))delete local[key];Object.assign(local,saved);groupSignatures.set(local,signature);if(groupFrames.has(local))updateGroup(local)}
    }
    for(const group of oldGroups)if(!taken.has(group)){groupFrames.get(group)?.remove();miniGroups.get(group)?.remove();groupFrames.delete(group);miniGroups.delete(group);groupIndex.delete(group);groupSignatures.delete(group);dirtyGroups.delete(group)}
    groups=nextGroups.sort((a,b)=>b.w*b.h-a.w*a.h);for(const group of groups){groupIndex.set(group,group);if(!groupFrames.has(group))createGroup(group)}
    // Reorder only frames whose position in the stacking order actually changed.
    let previous=null;for(const group of groups.filter(group=>!isCanvasShapeSet(group))){const frame=groupFrames.get(group),expected=previous?previous.nextSibling:scene.firstChild;if(expected!==frame)scene.insertBefore(frame,expected);previous=frame}
    scope=nextScope;topicIndex=scope.topicIndex;childCounts=scope.childCounts;parent=scope.parent;topics=scope.topics;visible=scope.drawableEdges;
    const nextEdges=new Map(visible.map(relation=>[relation.edgeId,relation]));
    for(const [id,nodes]of edgeNodes)if(!nextEdges.has(id)){nodes.path.remove();nodes.hit.remove();nodes.label.remove();edgeNodes.delete(id);edgeIndex.delete(id);dirtyEdges.delete(id)}
    adjacent.clear();for(const relation of visible){for(const id of [relation.fromAnchor.cardId,relation.toAnchor.cardId]){if(!adjacent.has(id))adjacent.set(id,new Set());adjacent.get(id).add(relation.edgeId)}const old=edgeIndex.get(relation.edgeId);if(!old||old.fromAnchor.cardId!==relation.fromAnchor.cardId||old.toAnchor.cardId!==relation.toAnchor.cardId||old.laneOffset!==relation.laneOffset||old.laneDirection!==relation.laneDirection)dirtyEdges.add(relation.edgeId);edgeIndex.set(relation.edgeId,relation);if(!edgeNodes.has(relation.edgeId))createEdge(relation);else updateEdge(relation)}
    for(let index=0;index<topics.length;index++){const topic=topics[index],point=canvasPosition(topic,index),before=positions.get(topic.id),size=sizes.get(topic.id),width=canvasWidth(topic),height=canvasFixedHeight(topic);if(!before||point.x!==before.x||point.y!==before.y||!size||width!==size.w||height!==null&&height!==size.h){positions.set(topic.id,point);sizes.set(topic.id,{w:width,h:height??240});markNode(topic.id)}if(!cards.has(topic.id))createCard(topic)}
    // Restore source topic order using keyed nodes. moveBefore preserves active
    // editors on supporting browsers; otherwise move siblings around the active card.
    const focusedCard=document.activeElement?.closest?.('.canvas-node');
    let previousCard=shapeEditorLayer;for(const topic of topics.filter(topic=>!isCanvasShape(topic))){const card=cards.get(topic.id),expected=previousCard.nextSibling;if(expected!==card){if(typeof scene.moveBefore==='function')scene.moveBefore(card,expected);else if(card===focusedCard){while(previousCard.nextSibling!==card)scene.insertBefore(previousCard.nextSibling,card.nextSibling)}else scene.insertBefore(card,expected)}previousCard=card}
    paintShapeLayers();invalidateContent();
   }
   sourceState=state;sourceRevision=revision;graphSnapshot=nextSnapshot;
   newDrafts=[...canvasDrafts].filter(([id,draft])=>draft.isNew&&(draft.parentId||'')===parentId&&!topicIndex.has(id));
   if(canvasEditing&&canvasEditing!==parentId&&!positions.has(canvasEditing)&&!newDrafts.some(([id])=>id===canvasEditing))canvasEditing='';
   // Editor-only renders visit just changed editor/draft IDs, not every card.
   const changedCards=new Set([renderedEditing,canvasEditing]);renderedEditing=canvasEditing;
   if(workspaceChanged&&!changed)for(const topic of topics)if(canvasNoteReference(topic))changedCards.add(topic.id);
   for(const [id,previous]of renderedDrafts){const draft=canvasDrafts.get(id);if(!draft){changedCards.add(id);renderedDrafts.delete(id)}else if(previous.draft!==draft||previous.dirty!==canvasDraftChanged(draft)||previous.status!==canvasDraftStatus(draft))changedCards.add(id)}
   for(const [id,draft]of canvasDrafts){const previous=renderedDrafts.get(id),dirty=canvasDraftChanged(draft),status=canvasDraftStatus(draft);if(!previous||previous.draft!==draft||previous.dirty!==dirty||previous.status!==status)changedCards.add(id);renderedDrafts.set(id,{draft,dirty,status})}
   if(changed)for(const topic of topics)updateCard(topic.id);else for(const id of changedCards)if(cards.has(id))updateCard(id);
   const draftIds=new Set(newDrafts.map(([id])=>id));
   for(const [id,card]of draftCards)if(!draftIds.has(id)){observer?.unobserve(card);card.remove();draftCards.delete(id);draftSignatures.delete(id);invalidateContent()}
   for(const [id,draft]of newDrafts){
    let card=draftCards.get(id);const editor=card?.querySelector('.canvas-inline-editor'),editing=canvasEditing===id,signature=JSON.stringify([editing,draft.title,draft.note,draft.error,draft.saving,draft.needsRefresh,draft.checking,draft.canvasKind,draft.x,draft.y]);
    if(editing&&editor?.canvasDraft===draft){editor.refreshCanvasDraft?.();const badge=card.querySelector('.canvas-draft-badge');if(badge)badge.textContent=canvasDraftStatus(draft);card.style.left=draft.x+'px';card.style.top=draft.y+'px'}
    else if(!card||draftSignatures.get(id)!==signature){const replacement=canvasNewDraftCard(id,draft);if(card){observer?.unobserve(card);card.replaceWith(replacement)}else scene.append(replacement);card=replacement;draftCards.set(id,card);observer?.observe(card);invalidateContent()}
    draftSignatures.set(id,signature);
   }
   select(canvasSelection,canvasSelected);if(canvasConnect&&canvasConnect!=='pending'&&!positions.has(canvasConnect))canvasConnect=null;updateHint();updateEmpty();updateParentEditor();
   const nextCrumbs=JSON.stringify(canvasAncestors(parentId).map(topic=>[topic.id,topic.title]));
   if(nextCrumbs!==crumbSignature){crumbSignature=nextCrumbs;crumbs.replaceChildren(rootLayer);for(const ancestor of canvasAncestors(parentId))crumbs.append(el('span','canvas-crumb-sep','/'),btn(ancestor.title,()=>canvasOpen(ancestor.id),ancestor.id===parentId?'canvas-crumb-current':'canvas-crumb-root'))}
   disabled(back,!parentId);disabled(forward,!canvasForward.length);runtime.refreshHistory?.();
   const total=scope.relationships.length;relationToggle.setAttribute('aria-label','关系 · '+total);relationToggle.title='关系 · '+total;relationToggle.querySelector('small').textContent=total;
   if(relationCard&&!positions.has(relationCard))relationCard='';if(relationEdge&&!scope.relationshipIndex.has(relationEdge))relationEdge='';if(!relationsPanel.hidden)paintRelations();
   updateDraftTray();refreshEdgeEditor();
   // Input integration may supply this hook to refresh its roving-focus records.
   if(changed&&typeof syncRuntimeFocus==='function')syncRuntimeFocus();
   if(document.activeElement===document.body){if(focusedBefore?.isConnected)focusedBefore.focus?.({preventScroll:true});else if(focusedBefore&&focusedBefore!==document.body)viewport.focus({preventScroll:true})}
   schedule();return true;
  }finally{reconciling=false}
 }
 runtime.refreshGeometrySnapshot=(ack=false)=>{
  if(!current())return;
  const effective=graphVersion(canvasGeometryView(state));
  // Acknowledging our own geometry leaves the effective projected model
  // unchanged. Defer other changes until the next ordinary render/gesture.
  if(ack&&!sameGraph(graphSnapshot,effective))return;
  sourceState=state;sourceRevision=revision;graphSnapshot=effective;
  if(keyGesture)keyGesture.revision=revision;
 };
 viewport.addEventListener('focus',()=>{canvasKeyFocus=true});
 viewport.addEventListener('canvasfit',fitView);
 canvasDispose=()=>{if(!active)return;cancelEdgeInspection();closeReconnect(false);closeEdgeLabel(false);document.removeEventListener('pointerdown',dismissEdgeLabel,true);document.removeEventListener('pointerdown',dismissReconnect,true);sidebarObserver?.disconnect();sidebarClose?.removeEventListener('click',restoreSidebarFocus);finishKeyboard(false);stopGesture(false);clearTouches();if(owner===sessionUser?.id&&epoch===sessionEpoch)canvasViews.set(parentId,{...canvasViewport});active=false;observer?.disconnect();if(frameId)cancelAnimationFrame(frameId);frameId=0;window.removeEventListener('keyup',releaseSpace);window.removeEventListener('blur',cancelOnBlur);document.removeEventListener('visibilitychange',visibility);document.removeEventListener('pointerdown',cancelKeysOnPointer,true);window.removeEventListener('pointerup',blockReleasedClick,true);window.removeEventListener('pointercancel',blockReleasedClick,true);selectionBox.hidden=true;clearDrop();if(canvasRuntime===runtime)canvasRuntime=null;canvasDispose=null;closeCanvasMenu()};
 paintEdgeDraftTray();refreshReconnect();flush();if(canvasKeyFocus&&!canvasEditing&&!document.querySelector('dialog[open]')){if(focusedRecord&&canvasInputFocus?.parentId===parentId){const control=canvasInputFocus.control,element=control?focusedRecord.element.querySelector(control):null;focusRecord(focusedRecord,false);element?.focus({preventScroll:true})}else viewport.focus({preventScroll:true})}
}
function selectField(name,label,options,value){const l=el('label','',label),s=el('select');s.name=name;options.forEach(([v,t])=>s.add(new Option(t,v)));s.value=String(value??options[0]?.[0]??'');l.append(s);$('#fields').append(l);return s}
// Generic topic views may also open imported text. Keep their source kind and
// geometry intact and never normalize untouched textarea values on a metadata save.
function canvasSourceTopicEditor(topic,returnToReading=false){
 const owner=sessionUser?.id,epoch=sessionEpoch,signature=JSON.stringify(topic),inputs={},displayed={},changed=new Set();
 const remember=key=>{if(inputs[key].value===displayed[key])changed.delete(key);else changed.add(key)};
 openEditor('编辑导入卡片',async()=>{
  if(owner!==sessionUser?.id||epoch!==sessionEpoch)throw Error('账号已变化，请重新打开卡片');
  const next=clone(state),saved=next.topics.find(item=>item.id===topic.id);if(!saved)throw Error('卡片已移除');if(JSON.stringify(saved)!==signature)throw Error('卡片已有更新，请重新打开');
  for(const key of changed)saved[key]=key==='level'?Number(inputs[key].value):key==='title'||key==='field'?inputs[key].value.trim():inputs[key].value;
  if(changed.has('canvasSubpath')&&saved.canvasSubpath==='')delete saved.canvasSubpath;
  if(!saved.title)throw Error('请填写导航标题');
  if(JSON.stringify(saved)!==signature&&!await mutate(next))return;
  if(returnToReading)topicReader(state.topics.find(item=>item.id===topic.id));else $('#editor').close()
 });
 inputs.title=field('title','导航标题',topic.title,'text',true);inputs.title.required=true;inputs.title.maxLength=300;
 inputs.field=field('field','领域',topic.field);inputs.level=selectField('level','学习阶段',['初次接触','了解概念','能够解释','能够应用','深入掌握'].map((value,index)=>[index,value]),topic.level||0);
 if(canvasSourceReference(topic)){
  const key=topic.canvasSourceKind==='json-canvas-file'?'canvasFile':'canvasUrl';inputs[key]=field(key,key==='canvasFile'?'文件路径':'链接地址',topic[key],'text',true);inputs[key].maxLength=8192;inputs[key].required=true;
  if(key==='canvasFile'){inputs.canvasSubpath=field('canvasSubpath','子路径（# 开头，留空移除）',topic.canvasSubpath||'');inputs.canvasSubpath.maxLength=8192}
 }
 inputs.note=field('note',canvasSourceReference(topic)?'本地备注':'Markdown 原文',topic.note,'textarea',true);inputs.question=field('question','待探索的问题',topic.question,'textarea',true);
 for(const [key,input]of Object.entries(inputs)){displayed[key]=input.value;input.oninput=input.onchange=()=>remember(key)}
 if(returnToReading)editorReturn=()=>topicReader(state.topics.find(item=>item.id===topic.id)||topic)
}
function topicEditor(t=null,returnToReading=false,parentId=null,coords=null,kind=null){
 if(!state||busy||sessionExpired)return;
 const existing=t?state.topics.find(topic=>topic.id===t.id):null;if(t&&!existing){notify('卡片已移除',true);return}
 if(isCanvasShape(existing)){canvasShapeProperties([existing.id],{editContent:true,returnToReading});return}
 if(canvasSourceText(existing)||canvasSourceReference(existing)){canvasSourceTopicEditor(existing,returnToReading);return}
 const base=existing?clone(existing):null,id=base?.id||canvasRecordId(),owner=sessionUser?.id,epoch=sessionEpoch,navigation=canvasNoteNavigation,inputs={},displayed={};
 const currentModal=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired&&navigation===canvasNoteNavigation&&editing===submit&&$('#editor').open;
 const submit=async()=>{
  if(!currentModal())throw Error('页面或账号已变化，请重新打开卡片');
  const n=clone(state),current=n.topics.find(topic=>topic.id===id);
  if(base&&!current)throw Error('卡片已移除');
  if(current&&current.canvasSourceKind!==base?.canvasSourceKind)throw Error('卡片来源已变化，请重新打开');
  if(!base&&current)throw Error('此卡片可能已保存，请关闭后核对');
  const changed=Object.keys(inputs).filter(key=>!base||inputs[key].value!==displayed[key]);
  const read=key=>key==='level'?Number(inputs[key].value):key==='title'||key==='field'?inputs[key].value.trim():inputs[key].value;
  if(base&&changed.some(key=>JSON.stringify(current[key])!==JSON.stringify(base[key])&&JSON.stringify(current[key])!==JSON.stringify(read(key))))throw Error('要修改的字段已有更新，请重新打开后核对');
  // Patch only changed fields on the live record, preserving references and all
  // unknown native extensions. Never recreate a deleted or source-marked topic.
  const value=current?{...current}:{id,field:'',level:0,note:'',question:'',parentId:parentId||null,canvasKind:kind||'topic'};
  for(const key of changed)value[key]=read(key);
  if(!value.title?.trim())throw Error('请填写知识域标题');
  if(parentId!=null){if(base&&(current.parentId||'')!==(base.parentId||'')&&(current.parentId||'')!==(parentId||''))throw Error('卡片层级已有更新，请重新打开');value.parentId=parentId||null}
  if(coords){for(const [key,coordinate]of [['canvasX',coords.x],['canvasY',coords.y]]){if(base&&current[key]!==base[key]&&current[key]!==coordinate)throw Error('卡片位置已有更新，请重新打开');value[key]=coordinate}}
  if(value.parentId&&!n.topics.some(topic=>topic.id===value.parentId))throw Error('上级卡片已移除');
  if(current)n.topics[n.topics.findIndex(topic=>topic.id===id)]=value;else n.topics.push(value);
  const same=current&&JSON.stringify(current)===JSON.stringify(value);
  const form=$('#editForm'),fieldLocks=Object.entries(inputs).map(([key,input])=>{const property=input.tagName==='SELECT'?'disabled':'readOnly';return {key,input,property,previous:input[property]}});
  // Global lock() leaves these text/select controls editable. Freeze this exact
  // form until its save settles, without changing another editor's controls.
  for(const {input,property}of fieldLocks)input[property]=true;
  let saved=false;
  try{saved=same||await mutate(n)}
  finally{
   if(owner===sessionUser?.id&&epoch===sessionEpoch&&editing===submit&&$('#editForm')===form)
    for(const {key,input,property,previous}of fieldLocks)if(inputs[key]===input&&input.isConnected&&input.form===form)input[property]=previous;
  }
  if(saved&&currentModal()){if(returnToReading)topicReader(state.topics.find(topic=>topic.id===id));else $('#editor').close()}
 };
 openEditor(base?'编辑知识域':'新建知识域',submit);
 inputs.title=field('title','知识域标题',base?.title,'text',true);inputs.title.required=true;
 inputs.field=field('field','领域',base?.field);inputs.canvasKind=selectField('canvasKind','卡片类型',canvasKindOptions,kind||base?.canvasKind||'topic');if(base?.canvasText===true){inputs.canvasKind.value='note';inputs.canvasKind.disabled=true}
 inputs.level=selectField('level','学习阶段',['初次接触','了解概念','能够解释','能够应用','深入掌握'].map((label,index)=>[index,label]),base?.level||0);
 inputs.note=field('note','我的理解',base?.note,'textarea',true);inputs.question=field('question','待探索的问题',base?.question,'textarea',true);
 for(const [key,input]of Object.entries(inputs))displayed[key]=input.value;
 if(returnToReading)editorReturn=()=>{const current=state.topics.find(topic=>topic.id===id);if(current&&owner===sessionUser?.id&&epoch===sessionEpoch)topicReader(current);else $('#editor').close()};
}
function edgeEditor(e=null,fromId=null,toId=null,scopeIds=null,guard=null){
 if(e&&canvasReconnectPending(e.id)){if(canvasRuntime?.reconnectEdge)canvasRuntime.reconnectEdge(e.id);else notify('请返回画布核对这条连线的端点修改',true);return}
 if(!state||busy||(guard&&!guard()))return;
 const sourceEdge=canvasSourceEdge(e),openedOwner=sessionUser?.id,openedEpoch=sessionEpoch,openedEdge=e?JSON.stringify(e):null,openedParents=scopeIds?new Map(state.topics.filter(topic=>scopeIds.includes(topic.id)).map(topic=>[topic.id,topic.parentId||''])):null;
 const scoped=scopeIds?state.topics.filter(topic=>scopeIds.includes(topic.id)):state.topics;let noteInput,noteDisplayed,noteChanged=false;
 if(scoped.length<2){notify('请先创建至少两个知识域，再连接它们',true);return}
 openEditor(sourceEdge?'编辑导入连线':e?'编辑知识关系':'新建知识关系',async f=>{
  if(openedOwner!==sessionUser?.id||openedEpoch!==sessionEpoch||guard&&!guard())throw Error('画布或账号已变化，请重新打开这条关系');
  const n=clone(state),index=e?n.edges.findIndex(item=>item.id===e.id):-1,currentEdge=index>=0?n.edges[index]:null;
  if(e&&!currentEdge)throw Error('这条关系已被移除，请关闭后重新选择');
  if(e&&(guard||sourceEdge)&&JSON.stringify(currentEdge)!==openedEdge)throw Error('这条关系已有更新，请关闭后重新打开');
  const v={...(currentEdge||{}),id:e?.id||uid(),from:f.get('from'),to:f.get('to')};
  if(sourceEdge){
   for(const key of ['canvasFromSide','canvasToSide','canvasFromEnd','canvasToEnd']){const value=f.get(key);if(value)v[key]=value;else delete v[key]}
   if(f.has('canvasLabelEnabled')){const label=f.get('canvasLabel');if(typeof label!=='string'||label.length>80||/[\r\n]/.test(label))throw Error('标签最多 80 字，不能包含换行');v.canvasLabel=label}else delete v.canvasLabel;
   if(noteChanged)v.note=noteInput.value;
   if((v.note||'').length>4000)throw Error('说明最多 4,000 字');
  }else{
   v.relation=f.get('relation');v.label=f.get('label').trim();v.note=f.get('note').trim();
   if(v.label.length>80||v.note.length>4000)throw Error('关系含义最多 80 字，说明最多 4,000 字');
  }
  if(v.from===v.to)throw Error('请选择两个不同的知识域');
  for(const id of [v.from,v.to]){const topic=n.topics.find(item=>item.id===id);if(!topic||openedParents&&(!openedParents.has(id)||openedParents.get(id)!==(topic.parentId||'')))throw Error('关系端点已移除或移出当前画布，请重新选择')}
  if(sourceEdge&&JSON.stringify(v)===openedEdge){$('#editor').close();return}
  if(e)n.edges[index]=v;else n.edges.push(v);if(await mutate(n))$('#editor').close()
 });
 const opts=scoped.map(t=>[t.id,t.title]);selectField('from','起点知识域',opts,fromId||e?.from||opts[0][0]);selectField('to','终点知识域',opts,toId||e?.to||opts[1][0]);
 if(sourceEdge){
  const sides=[['','自动'],['top','上'],['right','右'],['bottom','下'],['left','左']];
  selectField('canvasFromSide','起点方向',sides,e.canvasFromSide||'');selectField('canvasToSide','终点方向',sides,e.canvasToSide||'');
  selectField('canvasFromEnd','起点箭头',[['','默认（无）'],['none','无'],['arrow','箭头']],e.canvasFromEnd||'');
  selectField('canvasToEnd','终点箭头',[['','默认（箭头）'],['none','无'],['arrow','箭头']],e.canvasToEnd||'');
  canvasLabelField(e,80)
 }else{selectField('relation','关系类型',['补充','挑战','迁移','前置'].map(x=>[x,x]),e?.relation);field('label','关系含义',e?.label,'text',true).maxLength=80}
 noteInput=field('note','说明',e?.note,'textarea',true);noteInput.maxLength=4000;noteDisplayed=noteInput.value;noteInput.oninput=noteInput.onchange=()=>{noteChanged=noteInput.value!==noteDisplayed}
}
function searchActionLabel(sub){return sub.lastResult?.status==='error'?'重试':sub.searchProgress&&!sub.searchProgress.complete?'继续检索':'手动增量检索'}
let researchQuestion='',researchPlan=null,researchSession=null,researchSelection=new Set(),researchTypes={},researchPending=false,researchEpoch=0,researchError='',researchOwner=null,researchTopic='',researchCollection='',researchRelation='补充',researchConsent=false,researchFile=null,researchMenu='',researchProviders=null,researchStage='';
let researchConversation=null,researchHistory=[],researchInitialized=false,researchLoading=false,researchMode='auto',researchAnswerStyle='auto',researchFocus=new Set(),researchRetry=null,researchUncertainId='',researchProviderLoad=0,researchProviderLoading=false,researchPapersOpen=false,researchScrollToEnd=false;
let researchFollowupsOpen=true;
let researchLive=null,researchLiveStarted=0;
const researchProgressPolls=new Set();
const researchSends=new Map(),researchComposerDrafts=new Map();
function researchNavigationBlocked(){return researchPending&&researchStage!=='responding'}
function leaveCurrentResearch(){
 const id=researchConversation?.id||(researchRetry?'chat-'+researchRetry.requestId:null);
 if(id&&researchQuestion)researchComposerDrafts.set(id,researchQuestion);
 else if(id)researchComposerDrafts.delete(id);
 if(researchStage==='responding'){researchPending=false;researchStage='';researchLive=null}
}
let researchObserver=null;
const RESEARCH_OBSERVE_MS=4*60*1000,RESEARCH_PENDING_TTL_MS=10*60*1000;
// Render only public execution receipts. Do not infer unseen stages or read model reasoning.
function researchProcessState(value,live=false){
 if(['complete','completed','ok','success','empty'].includes(value))return 'done';
 if(['error','failed','fail','unavailable'].includes(value))return 'failed';
 if(value==='cancelled')return 'cancelled';
 if(['partial','truncated','unsure'].includes(value))return 'partial';
 if(value==='running')return live?'running':'unknown';
 if(value==='submitting')return live?'waiting':'unknown';
 return 'unknown';
}
function researchProcessSteps(process,live=false){
 const steps=[],p=process?.version===1?process:null;if(!p)return steps;
 const object=value=>value&&typeof value==='object'&&!Array.isArray(value),count=value=>Number.isSafeInteger(value)&&value>=0;
 const running=live&&p.status==='running'&&!['unknown','failed','cancelled'].includes(p.search?.agentJob?.status),state=value=>researchProcessState(value,running),sourceName=value=>researchSourceNames[value]||'文献来源';
 const calls=Array.isArray(p.modelCalls)?p.modelCalls:[];
 const modelRow=(call,index)=>{if(!object(call)||!['response','synthesis'].includes(call.stage))return;
  steps.push({key:'model-'+index,label:call.stage==='synthesis'?'整理检索结果':'模型响应',state:state(call.status),
   summary:[typeof call.model==='string'?call.model:'',Number.isFinite(call.durationMs)&&call.durationMs>=0?(call.durationMs/1000).toFixed(1)+' 秒':''].filter(Boolean).join(' · ')});
 };
 calls.forEach((call,index)=>{if(call?.stage!=='synthesis')modelRow(call,index)});
 const search=object(p.search)?p.search:null;
 if(search){
  const plan=object(search.plan)?search.plan:{},sources=(Array.isArray(search.sources)?search.sources:[]).filter(object);
  const row={key:'search',label:'文献检索',state:state(search.status),summary:count(search.availablePapers)?search.availablePapers+' 篇可用结果':'',
   question:typeof search.question==='string'?search.question:'',queries:[],sources:[]};
  for(const source of Array.isArray(plan.sources)?plan.sources:[]){const query=plan.queries?.[source];if(Object.hasOwn(researchSourceNames,source)&&typeof query==='string'&&query.trim())row.queries.push({name:sourceName(source),query})}
  for(const source of sources){
   const label=['error','failed','unavailable'].includes(source.status)?'未完成':source.status==='partial'?'部分查询未完成':source.truncated?'部分结果':source.status==='empty'||(['ok','complete'].includes(source.status)&&source.retrieved===0)?'查询完成，无结果':['complete','ok'].includes(source.status)?'已返回':'结果未确认';
   row.sources.push({name:(source.engine==='agent'?'扩展检索 · ':'内置检索 · ')+sourceName(source.source),status:label,
    count:count(source.retrieved)?source.retrieved:null,query:typeof source.query==='string'?source.query:'',error:typeof source.error==='string'?source.error:'',httpStatus:Number.isInteger(source.httpStatus)&&source.httpStatus>=100&&source.httpStatus<=599?source.httpStatus:null});
  }
  steps.push(row);
  const job=object(search.agentJob)?search.agentJob:null,agent=object(search.agent)?search.agent:null;
  if(job||agent?.method||search.stage==='agent'||sources.some(source=>source.engine==='agent')){
   const progress=job?.progress,labels={planning:'制定文献研究计划',researching:'查找文献并阅读证据',reviewing:'核对证据与引用',supplementing:'补充查找缺失证据',complete:'等待研究结果返回'};
   const valid=progress?.version===1&&Object.hasOwn(labels,progress.stage)&&[1,2].includes(progress.round)&&['sequence','completedObjectives','totalObjectives','papersRead'].every(key=>count(progress[key]))&&progress.completedObjectives<=progress.totalObjectives;
   const terminal=['completed','failed','cancelled','unknown'].includes(job?.status);
   let label=!terminal&&valid?labels[progress.stage]:'扩展检索并阅读文献';
   if(job?.status==='unknown')label='原检索任务状态未确认';
   if(job?.status==='failed')label='文献研究未完成';
   if(job?.status==='cancelled')label='文献研究已取消';
   const summary=[];if(job?.status==='completed')summary.push('任务已返回');
   if(valid){summary.push('第 '+progress.round+' 轮');if(progress.papersRead>0)summary.push('已读取 '+progress.papersRead+' 篇材料');if(progress.totalObjectives>0)summary.push('证据覆盖 '+progress.completedObjectives+'/'+progress.totalObjectives+' 个目标')}
   if(job?.status==='unknown')summary.push('可恢复查看原任务结果');
   const tools=[],names={paper_search:'检索文献',read_papers:'读取文献材料',citation_search:'查找引用文献',gather_evidence:'提取证据',gen_answer:'生成回答',reset:'重置研究上下文',complete:'结束研究任务'};
   for(const group of Array.isArray(agent?.toolHistory)?agent.toolHistory:[])for(const name of Array.isArray(group)?group:[])if(typeof name==='string'&&Object.hasOwn(names,name)){const existing=tools.find(tool=>tool.name===name);if(existing)existing.count++;else tools.push({name,label:names[name],count:1})}
   const agentState=job?.status==='completed'&&agent?.status?state(agent.status):job?state(job.status):agent?.status?state(agent.status):running&&search.stage==='agent'?'running':'unknown';
   steps.push({key:'agent',label,state:agentState,summary:summary.join(' · '),tools});
  }
 }
 if(object(p.web)){const rows=(Array.isArray(p.web.sources)?p.web.sources:[]).filter(object);steps.push({key:'search-web',label:'网页检索',state:p.web.status==='unavailable'?'failed':state(p.web.status),sources:rows.map(source=>({name:String(source.source||'网页'),status:source.status==='ok'?'已返回':source.status==='empty'?'没有返回条目':'未完成',count:count(source.count)?source.count:null}))})}
 const evidence=p.evidence;if(object(evidence)&&count(evidence.providedPapers)&&evidence.providedPapers>0)steps.push({key:'evidence',label:'本轮材料',state:'recorded',summary:
  [evidence.providedPapers+' 篇文献',count(evidence.fullText)&&evidence.fullText>0?evidence.fullText+' 篇附原文':'',count(evidence.abstracts)?evidence.abstracts+' 篇摘要':'',count(evidence.metadataOnly)?evidence.metadataOnly+' 篇书目信息':''].filter(Boolean).join(' · ')});
 if(p.attachmentExcerpt===true)steps.push({key:'attachment',label:'附件材料',state:'recorded',summary:'提取的文字摘录'});
 calls.forEach((call,index)=>{if(call?.stage==='synthesis')modelRow(call,index)});
 if(count(p.citationCount)&&p.citationCount>0)steps.push({key:'citations',label:'关联来源',state:'done',summary:p.citationCount+' 个引用已关联到本轮'+(p.web?'网页来源':'文献')});
 if(typeof p.error==='string'&&p.error)steps.push({key:'error',label:'未完成原因',state:p.status==='unknown'||p.status==='interrupted'?'unknown':'failed',summary:p.error});
 return steps;
}
function researchLiveSteps(){return researchProcessSteps(researchLive,true)}
function researchProcessQueries(queries){
 const rows=(Array.isArray(queries)?queries:[]).filter(row=>row&&typeof row.name==='string'&&typeof row.query==='string'&&row.query.trim());if(!rows.length)return null;
 const detail=el('details','research-source-step');detail.append(el('summary','','查询计划'));
 for(const query of rows)detail.append(el('div','',query.name),el('p','research-source-query',query.query));return detail;
}
function researchProcessList(steps,citations=[]){
 const list=el('ol','research-process-list'),statuses={running:'进行中',waiting:'等待回执',done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认'};
 const row=(label,text)=>{const item=el('li');item.append(el('strong','',label));if(text)item.append(el('p','',text));list.append(item);return item};
 for(const step of steps){
  const status=['model-','search','agent'].some(key=>step.key.startsWith(key))?statuses[step.state]||'':'';
  const item=row(step.label,[status,step.summary].filter(Boolean).join(' · '));
  const queries=researchProcessQueries(step.queries);if(queries)item.append(queries);
  if(step.question)row('检索问题',step.question);
  if(step.sources?.length){const sources=row('各来源结果','');for(const source of step.sources){const detail=el('details','research-source-step');detail.append(el('summary','',source.name+' · '+source.status+(source.count!==null?' · '+source.count+' 条记录':'')));if(source.query)detail.append(el('p','research-source-query',source.query));if(source.error)detail.append(el('p','research-source-error',source.error+(source.httpStatus!==null?' · HTTP '+source.httpStatus:'')));sources.append(detail)}}
  if(step.tools?.length){const detail=el('details','research-source-step');detail.append(el('summary','','工具调用记录'));const tools=el('ul','research-process-tools');for(const tool of step.tools)tools.append(el('li','',tool.label+'（'+tool.name+'） · '+tool.count+' 次记录'));detail.append(tools);item.append(detail)}
  if(step.key==='citations'){const sources=(Array.isArray(citations)?citations:[]).filter(c=>c&&typeof c.title==='string'&&typeof c.url==='string'&&safeURL(c.url));if(sources.length){const detail=el('details','research-source-step');detail.append(el('summary','','查看关联来源'));const links=el('ul','research-process-links');for(const source of sources){const entry=el('li');entry.append(webLink(source.title,source.url));links.append(entry)}detail.append(links);item.append(detail)}}
 }
 return list;
}
function researchProcessLiveList(steps){
 const list=el('ol','research-live-list'),active=steps.findLastIndex(step=>step.state==='running');
 const labels={done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认',waiting:'等待回执'};
 if(!steps.length)steps=[{label:'等待处理回执…',state:'waiting',summary:''}];
 steps.forEach((step,index)=>{
  const state=step.state==='running'&&index!==active?'waiting':step.state,item=el('li','research-live-step is-'+state),mark=el('span','research-live-mark',state==='done'?'✓':['failed','partial','cancelled'].includes(state)?'!':state==='unknown'?'?':'');mark.setAttribute('aria-hidden','true');
  const copy=el('div','research-live-copy');copy.append(el('span','',step.label+(labels[step.state]&&step.key?' · '+labels[step.state]:'')));
  if(step.summary)copy.append(el('small','',step.summary));
  const queries=researchProcessQueries(step.queries);if(queries)copy.append(queries);
  if(step.sources?.length)copy.append(el('small','',step.sources.map(source=>source.name+' · '+source.status+(source.count!==null?' '+source.count+' 条记录':'')).join('；')));
  item.append(mark,copy);list.append(item);
 });return list;
}
function researchProcessPanel(process,{live=false,citations=[],key=''}={}){
 const p=process?.version===1?process:null;if(!p&&!live)return null;
 const labels={running:'进行中',complete:'已完成',empty:'查询完成，无可用结果',partial:'部分完成',failed:'检索未完成',error:'未完成',interrupted:'已中断，结果未确认',unknown:'结果未确认',cancelled:'已取消'};
 const jobStatus=p?.search?.agentJob?.status,status=jobStatus==='unknown'?'结果未确认':jobStatus==='failed'?'检索未完成':jobStatus==='cancelled'?'已取消':p?labels[p.status]||'状态未确认':'等待回执';
 const seconds=live&&researchLiveStarted>0?Math.max(0,Math.round((Date.now()-researchLiveStarted)/1000)):null;
 const duration=seconds!==null?'已用 '+seconds+' 秒':Number.isFinite(p?.durationMs)&&p.durationMs>=0?(p.durationMs/1000).toFixed(1)+' 秒':'';
 const box=researchStep('',live);box.classList.add('research-process-panel',live?'research-live':'research-process');
 const head=box.querySelector('summary');
 if(live){head.classList.add('research-live-head');const state=el('span','',status==='进行中'?'处理中':status);state.setAttribute('role','status');state.setAttribute('aria-live','polite');state.setAttribute('aria-atomic','true');head.append(state);if(duration)head.append(el('span','',' · '+duration))}
 else head.textContent='处理过程 · '+status+(duration?' · '+duration:'');
 const steps=researchProcessSteps(p,live);
 if(live)box.append(researchProcessLiveList(steps));
 else{const body=el('div','research-step-body');if(steps.length)body.append(researchProcessList(steps,citations));else body.append(el('p','','暂无可展示的过程记录。'));box.append(body)}
 if(key){box.dataset.researchKey=key;head.id='research-process-'+key;box.querySelectorAll('details').forEach((detail,index)=>{detail.dataset.researchKey=key+':'+index;detail.querySelector('summary').id='research-process-'+key+':'+index})}
 return box;
}
function researchLiveView(){return researchProcessPanel(researchLive,{live:true,key:'live:'+(researchRetry?.requestId||researchLiveStarted)})}
async function pollResearchProgress(epoch,owner,requestId,id){
 const current=()=>researchPending&&researchRequestCurrent(epoch,owner,requestId,id);
 if(!current())return;
 const key=JSON.stringify([epoch,owner,requestId,id]);if(researchProgressPolls.has(key))return;
 researchProgressPolls.add(key);
 try{const result=await api('/api/research/conversations/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!current())return;if(adoptResearchResult(result,epoch,owner,requestId,id))return;if(result.conversation?.id===id&&result.conversation.pending?.requestId===requestId)researchLive=result.conversation.pending.process||null}catch{}
 finally{researchProgressPolls.delete(key)}
 if(current()&&view==='subscriptions'){
  const live=document.querySelector('#researchThread .research-live');
  if(live&&!live.contains(document.activeElement)){
   const updated=researchLiveView();
   updated.open=live.open;
   live.replaceWith(updated);
  }
 }
}
function researchRequestCurrent(epoch,owner,requestId,id){
 return researchCurrent(epoch,owner)&&(!researchConversation||researchConversation.id===id)
  &&(researchRetry?.requestId||researchConversation?.pending?.requestId)===requestId;
}
function stopResearchObservation(){
 const observer=researchObserver;researchObserver=null;
 if(observer)clearTimeout(observer.timer);
 // Stop local observation only. Never cancel or resubmit the existing job.
}
function adoptResearchResult(result,epoch,owner,requestId,id){
 if(!researchRequestCurrent(epoch,owner,requestId,id))return false;
 const conversation=result?.conversation,turn=Array.isArray(conversation?.turns)?conversation.turns.find(t=>t?.requestId===requestId):null;
 if(conversation?.id!==id||!Array.isArray(conversation.turns)||conversation.pending||!turn||!['complete','error'].includes(turn.status))return false;
 const retry=researchRetry;
 if(turn.status==='error'&&retry&&!researchQuestion){researchQuestion=retry.rawQuestion??retry.question;researchFile=retry.file??null}
 researchConversation=conversation;researchSetSession(result.session||null);researchPlan=result.plan||result.session?.plan||null;
 researchHistory=[{id,title:conversation.title,updatedAt:conversation.updatedAt},...researchHistory.filter(c=>c.id!==id)];
 // Recovery can finish while an attachment upload/provider change is pending.
 // Only release the original research send's lock, never that unrelated work.
 if(researchStage==='responding'){researchPending=false;researchStage=''}
 researchLive=null;researchRetry=null;researchUncertainId='';researchError='';researchMode='auto';researchScrollToEnd=true;
 stopResearchObservation();rememberResearchConversation();researchRefresh();return true;
}
function startResearchObservation(epoch,owner,requestId,id){
 if(!researchRequestCurrent(epoch,owner,requestId,id))return;
 if(researchObserver?.epoch===epoch&&researchObserver.owner===owner&&researchObserver.requestId===requestId&&researchObserver.id===id)return;
 stopResearchObservation();
 const observer={epoch,owner,requestId,id,deadline:Date.now()+RESEARCH_OBSERVE_MS,attempts:0,timer:null};researchObserver=observer;
 observer.timer=setTimeout(()=>void observeResearchResult(observer),0);
}
async function observeResearchResult(observer){
 const {epoch,owner,requestId,id}=observer;
 const current=()=>researchObserver===observer&&researchRequestCurrent(epoch,owner,requestId,id);
 if(!current()){if(researchObserver===observer)stopResearchObservation();return}
 const paused=()=>{if(current()){stopResearchObservation();researchError='恢复已暂停';researchRefresh()}};
 if(Date.now()>=observer.deadline){paused();return}
 const options=()=>({cache:'no-store',signal:AbortSignal.timeout(Math.max(1,Math.min(15000,observer.deadline-Date.now())))});
 try{
  // A fresh revision is required for every recovery attempt. These reads never
  // dispatch a search/model call, even when the original HTTP request was lost.
  let result=await api('/api/research/conversations/'+encodeURIComponent(id),options());
  if(!current())return;if(Date.now()>=observer.deadline){paused();return}
  if(adoptResearchResult(result,epoch,owner,requestId,id))return;
  const conversation=result.conversation;
  if(conversation?.id!==id||!Array.isArray(conversation.turns)||conversation.pending?.requestId!==requestId){stopResearchObservation();researchError='对话状态已变化，请刷新结果';researchRefresh();return}
  researchConversation=conversation;researchLive=conversation.pending.process||null;rememberResearchConversation();
  if(!researchPending&&researchPendingIsStale()){
   result=await api('/api/research/conversations/'+encodeURIComponent(id)+'/recover',{...options(),method:'POST',body:JSON.stringify({revision:conversation.revision,requestId})});
   if(!current())return;if(Date.now()>=observer.deadline){paused();return}
   if(adoptResearchResult(result,epoch,owner,requestId,id))return;
   if(result.conversation?.id===id&&result.conversation.pending?.requestId===requestId){researchConversation=result.conversation;researchLive=result.conversation.pending.process||null}
  }
  researchError='';researchRefresh();
 }catch{
  // A lost/contended recovery response is safe to observe again. Its next step
  // is another conversation GET, never another /chat or sidecar submission.
 }finally{
  if(current()){
   if(Date.now()>=observer.deadline)paused();
   else{const delay=Math.min(15000,3000*2**Math.min(observer.attempts++,3));observer.timer=setTimeout(()=>void observeResearchResult(observer),Math.min(delay,observer.deadline-Date.now()))}
  }
  else if(researchObserver===observer)stopResearchObservation();
 }
}
function researchBulbIcon(){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','research-followups-icon');svg.setAttribute('aria-hidden','true');const path=document.createElementNS(ns,'path');path.setAttribute('d','M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z');svg.append(path);return svg}
const researchSourceNames={pubmed:'PubMed',europepmc:'Europe PMC',arxiv:'arXiv',crossref:'Crossref',openalex:'OpenAlex'};
function researchStorageKey(){return 'knowhow-research-conversation-v1:'+String(sessionUser?.id||'')}
function rememberResearchConversation(){if(!sessionUser?.id)return;try{if(researchUncertainId||researchConversation?.id)localStorage.setItem(researchStorageKey(),researchUncertainId||researchConversation.id);else localStorage.removeItem(researchStorageKey())}catch{}}
function researchCurrent(epoch,owner){return epoch===researchEpoch&&!sessionExpired&&owner===sessionUser?.id}
function resetResearch(){draftProjectChat=null;projectPage='';researchSends.clear();researchComposerDrafts.clear();stopResearchObservation();researchProgressPolls.clear();researchLive=null;researchLiveStarted=0;researchEpoch++;researchProviderLoad++;researchQuestion='';researchPlan=null;researchSession=null;researchSelection.clear();researchTypes={};researchPending=false;researchError='';researchTopic='';researchCollection='';researchRelation='补充';researchConsent=false;researchStage='';researchFile=null;researchMenu='';researchProviders=null;researchProviderLoading=false;researchConversation=null;researchHistory=[];researchInitialized=false;researchLoading=false;researchMode='auto';researchAnswerStyle='auto';researchFocus.clear();researchRetry=null;researchUncertainId='';researchPapersOpen=false;researchScrollToEnd=false;researchOwner=sessionUser?.id||null;$('#researchHistoryPanel')?.replaceChildren();$('#researchThread')?.replaceChildren();$('#researchForm')?.replaceChildren();$('#researchResults')?.replaceChildren();$('#researchPlan')?.replaceChildren()}
function researchRefresh(){
 if(view!=='subscriptions')return;
 const scroller=$('#researchScroll'),paperScroll=$('#researchPapers'),scroll=scroller?.scrollTop||0,paperTop=paperScroll?.scrollTop||0,expanded=new Map([...document.querySelectorAll('[data-research-key]')].map(node=>[node.dataset.researchKey,node.open]));
 const selector='#researchThread .research-bubble,#researchThread .research-answer-text p,#researchThread .research-answer-text h3',nodes=[...document.querySelectorAll(selector)],top=scroller?.getBoundingClientRect().top||0,anchorIndex=nodes.findIndex(node=>node.getBoundingClientRect().bottom>top+1),anchorOffset=anchorIndex>=0?nodes[anchorIndex].getBoundingClientRect().top-top:null;
 const focused=document.activeElement,focusId=focused?.id,selection=focused?.selectionStart,jump=researchScrollToEnd;render();
 for(const node of document.querySelectorAll('[data-research-key]'))if(expanded.has(node.dataset.researchKey)){node.open=expanded.get(node.dataset.researchKey);if(node.classList.contains('research-process-panel'))node.classList.add('is-restored')}
 if(!jump){const next=$('#researchScroll'),anchor=[...document.querySelectorAll(selector)][anchorIndex];if(next){next.scrollTop=scroll;if(anchor&&anchorOffset!==null)next.scrollTop+=anchor.getBoundingClientRect().top-next.getBoundingClientRect().top-anchorOffset}}
 if($('#researchPapers'))$('#researchPapers').scrollTop=paperTop;
 if(focusId){const next=document.getElementById(focusId);if(next&&!next.disabled){next.focus({preventScroll:true});if(typeof selection==='number')next.setSelectionRange?.(selection,selection)}}
}
function researchSetSession(session){if(researchSession?.id!==session?.id){researchSelection.clear();researchTypes={};researchFocus.clear();researchConsent=false}researchSession=session}
function newResearchConversation(){if(researchNavigationBlocked())return;draftProjectChat=null;leaveCurrentResearch();researchLoading=false;stopResearchObservation();researchEpoch++;researchConversation=null;researchSetSession(null);researchPapersOpen=false;researchPlan=null;researchError='';researchQuestion='';researchFile=null;researchMode='auto';researchAnswerStyle='auto';researchRetry=null;researchUncertainId='';rememberResearchConversation();researchRefresh()}
function researchFromTopic(topic){if(researchNavigationBlocked())return;if(researchOwner!==(sessionUser?.id||null))resetResearch();newResearchConversation();researchInitialized=true;researchQuestion=topic.question||topic.title;researchTopic=topic.id;$('#editor')?.close();view='subscriptions';render()}
function subscriptions(p){renderResearch(p)}
function researchField(parent,label,tag,value,id){const wrapper=el('label','research-field',label),input=el(tag);input.value=value??'';input.id=id;input.setAttribute('aria-label',label);wrapper.append(input);parent.append(wrapper);return input}
function researchBubble(text,file=''){const row=el('div','research-user');if(file)row.append(el('div','research-file research-file-sent',file));row.append(el('div','research-bubble',text));return row}
function renderResearchSidebar(){
 let panel=$('#researchHistoryPanel');if(!panel){panel=el('section','research-history-panel');panel.id='researchHistoryPanel';panel.setAttribute('aria-label','对话记录');$('.sidebar-scroll')?.prepend(panel)}panel.replaceChildren();
 const fresh=iconRow(icons.notes,'新对话',newResearchConversation,'research-new-chat');fresh.disabled=researchNavigationBlocked();panel.append(fresh);
 const head=el('div','research-history-head');head.append(el('span','','最近对话'));const refresh=btn('↻',()=>void loadResearchHistory(false),'icon-button');refresh.setAttribute('aria-label','刷新对话记录');refresh.disabled=researchPending||researchLoading;head.append(refresh);panel.append(head);
 const list=el('div','research-history-list');list.setAttribute('role','list');const rows=researchHistory.slice();if(researchConversation?.id&&!rows.some(c=>c.id===researchConversation.id))rows.unshift(researchConversation);
 for(const c of rows){const row=el('div','research-history-row');row.setAttribute('role','listitem');const open=btn(c.title||'新对话',()=>void restoreResearchConversation(c.id),'research-history-item'+(c.id===researchConversation?.id?' active':''));open.title=c.title||'新对话';open.setAttribute('aria-current',c.id===researchConversation?.id?'page':'false');open.disabled=researchNavigationBlocked();row.append(open);list.append(row)}
 if(!rows.length)list.append(el('p','research-history-empty',researchLoading?'正在读取…':'还没有对话'));panel.append(list);
}
function researchSourceText(value){return String(value||'').replace(/<\/?[a-z][^>]*>/gi,' ').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,entity=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '})[entity]).replace(/\s+/g,' ').trim()}
function researchCitationTargets(source,mention){
 if(!source||!mention||!Array.isArray(mention.contextIds)||!mention.contextIds.length)return [];
 const targets=[...new Set(mention.contextIds)].map(id=>source.researchPassages?.get(id));
 return targets.every(Boolean)?targets:[];
}
function researchCitationMentions(text,mentions){
 const numbers=[...String(text||'').matchAll(/\[(\d+)\]/g)].map(match=>Number(match[1]));
 if(!Array.isArray(mentions)||mentions.length!==numbers.length||mentions.some((mention,i)=>!mention||mention.number!==numbers[i]||!Array.isArray(mention.contextIds)||!mention.contextIds.length||mention.contextIds.some(id=>typeof id!=='string'||!/^pqac-[A-Za-z0-9_-]{1,120}$/.test(id))))return [];
 return mentions;
}
function researchOpenCitation(source,mention,origin){
 const scope=source.closest('.research-turn')||source;
 scope.querySelectorAll('.research-evidence-passage.is-current').forEach(node=>node.classList.remove('is-current'));
 scope.querySelectorAll('.research-evidence').forEach(node=>{if(node.researchMappingNote)node.researchMappingNote.textContent=node.researchDefaultMappingNote;if(node.researchReturnButton)node.researchReturnButton.hidden=true});
 source.open=true;source.closest('.research-answer-sources')?.setAttribute('open','');
 const targets=researchCitationTargets(source,mention);
 targets.forEach(target=>{target.open=true;target.classList.add('is-current')});
 source.researchMappingNote.textContent=targets.length?'引用原文':'文献来源';
 source.researchCitationOrigin=origin;source.researchReturnButton.hidden=false;
 const target=targets[0]||source,behavior=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
 target.scrollIntoView({behavior,block:'center'});target.querySelector('summary')?.focus({preventScroll:true});
}
function researchAnswerBody(text,evidence,citationMentions=[]){
 const body=el('div','research-answer-text'),mentions=researchCitationMentions(text,citationMentions);let occurrence=0;
 for(const source of evidence.values()){source.researchDefaultMappingNote='';source.researchMappingNote.textContent=source.researchDefaultMappingNote}
 const inline=(host,value)=>String(value).split(/(\[\d+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g).forEach(part=>{
  const match=part.match(/^\[(\d+)\]$/),mention=match?mentions[occurrence++]:null,source=match&&evidence.get(match[1]);
  if(source){const mapped=researchCitationTargets(source,mention).length>0,button=btn(part,()=>researchOpenCitation(source,mention,button),'research-citation');button.setAttribute('aria-label',(mapped?'定位引用 ':'查看引用 ')+match[1]+(mapped?' 的原文':''));button.title=mapped?'查看引用原文':'查看文献来源';host.append(button)}
  else if(part.startsWith('**')&&part.endsWith('**')){const node=el('strong');inline(node,part.slice(2,-2));host.append(node)}
  else if(part.startsWith('*')&&part.endsWith('*')){const node=el('em');inline(node,part.slice(1,-1));host.append(node)}
  else if(part.startsWith('`')&&part.endsWith('`')){occurrence+=[...part.matchAll(/\[\d+\]/g)].length;host.append(el('code','',part.slice(1,-1)))}
  else host.append(document.createTextNode(part));
 });
 for(const line of String(text||'本轮未生成回答。').split('\n')){if(!line.trim())continue;const heading=line.match(/^#{1,6}\s+(.+)$/),bullet=line.match(/^[-*]\s+(.+)$/);const node=el(heading?'h3':'p',bullet?'research-answer-bullet':'');inline(node,heading?heading[1]:bullet?bullet[1]:line);body.append(node)}return body;
}
function researchStep(label,open=false){const step=el('details','research-step');step.open=open;step.append(el('summary','',label));return step}
function researchProcessView(turn){return researchProcessPanel(turn.process,{citations:turn.answer?.citations||[],key:'turn:'+turn.id})}
function researchCitation(citation,terms=[]){const detail=el('details','research-evidence'),label=el('summary','research-evidence-head');label.append(el('span','research-evidence-number',String(citation.number)),hitEl('span','research-evidence-title',citation.title||'文献来源',terms));detail.append(label);detail.researchPassages=new Map();
 const body=el('div','research-evidence-body'),authors=String(citation.authors||'').split('; ').filter(Boolean),meta=[authors.length>3?authors.slice(0,3).join(', ')+' 等':authors.join(', '),citation.journal,String(citation.year||'').slice(0,4)].filter(Boolean);if(meta.length)body.append(el('p','research-evidence-meta',meta.join(' · ')));
 const tags=el('div','research-tags'),level={fulltext_passages:'原文',abstract:'摘要',metadata:'书目信息',web_page:'网页原文摘录',web_headline:'新闻标题',web_metadata:'项目资料',web_snippet:'搜索摘要'}[citation.evidenceLevel];if(citation.source)tags.append(el('span','research-tag',researchSourceNames[String(citation.source).toLowerCase()]||citation.source));if(level)tags.append(el('span','research-tag'+(citation.evidenceLevel==='metadata'?'':' is-good'),level));if(tags.childNodes.length)body.append(tags);
 const mapping=el('p','research-evidence-mapping-note');mapping.setAttribute('aria-live','polite');detail.researchMappingNote=mapping;body.append(mapping);
 const passages=Array.isArray(citation.passages)?citation.passages:[];
 for(const passage of passages){if(!passage||typeof passage.excerpt!=='string'||!passage.excerpt.trim())continue;
  const fragment=el('details','research-evidence-passage'),head=el('summary','research-evidence-passage-head'),kind=passage.evidenceLevel==='abstract'?'摘要':'原文';
  head.append(el('span','research-evidence-passage-kind',kind),el('span','research-evidence-passage-section',passage.section||''),el('span','research-evidence-passage-current','当前引用'));fragment.append(head);
  if(passage.extractionNote==='PDF text extraction; equations, tables and reading order may be incomplete.')fragment.append(el('p','research-evidence-extraction-note','PDF 文字提取，公式、表格和阅读顺序可能不完整。'));
  fragment.append(hitEl('p','research-evidence-passage-text',passage.excerpt,terms));
  if(typeof passage.contextId==='string'&&/^pqac-[A-Za-z0-9_-]{1,120}$/.test(passage.contextId)){fragment.dataset.contextId=passage.contextId;detail.researchPassages.set(passage.contextId,detail.researchPassages.has(passage.contextId)?null:fragment)}
  body.append(fragment);
 }
 if(citation.webDate)body.append(el('p','research-evidence-meta',citation.webDate));
 if(citation.webExcerpt)body.append(hitEl('p','research-evidence-passage-text',citation.webExcerpt,terms));
 if(citation.quote){const quote=el('blockquote','research-evidence-quote');quote.append(el('span','research-evidence-quote-label','引用原文'),hitEl('p','',citation.quote,terms));body.append(quote)}
 if(citation.abstract){const abstract=el('details','research-evidence-abstract');abstract.append(el('summary','','摘要'),hitEl('p','',researchSourceText(citation.abstract),terms));body.append(abstract)}
 const links=el('div','research-evidence-links');if(citation.doi)links.append(el('span','research-evidence-doi','DOI '+citation.doi));if(citation.url||citation.doi)links.append(webLink('查看来源 ↗',citation.url||'https://doi.org/'+citation.doi));const back=btn('返回正文引用',()=>{const origin=detail.researchCitationOrigin;if(!origin?.isConnected)return;origin.scrollIntoView({behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});origin.focus({preventScroll:true})},'research-evidence-return');back.hidden=true;detail.researchReturnButton=back;links.append(back);body.append(links);detail.append(body);return detail}
function selectResearchFollowup(turnId,text,context){
 if(busy||sessionExpired||researchPending||researchLoading||researchUncertainId||researchConversation?.pending||!researchCurrent(context.epoch,context.owner)||researchConversation?.id!==context.conversationId)return false;
 const turn=researchConversation?.turns?.at(-1);if(turn?.id!==turnId||turn.status!=='complete'||!turn.answer?.followUps?.some(value=>typeof value==='string'&&value.trim()===text))return false;
 if(researchQuestion.trim()&&researchQuestion.trim()!==text){notify('输入框中已有草稿，请先发送或清空');$('#researchQuestion')?.focus();return false}
 researchQuestion=text;researchMode='auto';researchRefresh();$('#researchQuestion')?.focus({preventScroll:true});return true
}
function researchTurnView(turn){const box=el('article','research-turn');box.append(researchBubble(turn.question,turn.fileName));if(turn.answer?.silent===true){box.dataset.turnId=turn.id;const process=researchProcessView(turn);if(process)box.append(process);return box}const reply=el('div','research-reply'),answer=turn.answer||{},citations=Array.isArray(answer.citations)?answer.citations:[],evidence=new Map();
 const byline=el('div','research-assistant-label');const mark=el('img','research-assistant-avatar kh-logo');mark.src='/knowhow-logo.png';mark.alt='';mark.width=22;mark.height=22;byline.append(mark,el('span','','KnowHow'));reply.append(byline);const process=researchProcessView(turn);if(process)reply.append(process);
 const terms=evidenceSearchTerms(turn.question,[],[...(turn.plan?.blocks||[]).flat(),...(turn.process?.search?.plan?.blocks||[]).flat()]);citations.forEach(c=>evidence.set(String(c.number),researchCitation(c,terms)));reply.append(researchAnswerBody(answer.text,evidence,answer.citationMentions));
 if(citations.length){const sources=el('details','research-answer-sources');const head=el('summary','research-sources-toggle');head.append(el('span','',(turn.action==='web'?'网页来源':'参考文献')+` (${citations.length})`),el('span','research-sources-chevron','⌄'));sources.append(head);for(const source of evidence.values())sources.append(source);reply.append(sources)}
 if(turn.status==='complete'&&turn.id===researchConversation?.turns?.at(-1)?.id&&Array.isArray(answer.followUps)&&answer.followUps.length){const context={conversationId:researchConversation.id,epoch:researchEpoch,owner:sessionUser?.id},follow=el('div','research-followups'),list=el('div','research-followup-list'),toggle=el('button','research-followups-head');toggle.type='button';toggle.setAttribute('aria-expanded',String(researchFollowupsOpen));toggle.append(researchBulbIcon(),el('span','','后续问题'),el('span','research-followups-chevron',researchFollowupsOpen?'⌃':'⌄'));toggle.onclick=()=>{researchFollowupsOpen=!researchFollowupsOpen;researchRefresh()};list.hidden=!researchFollowupsOpen;[...new Set(answer.followUps.filter(text=>typeof text==='string'&&text.trim()&&!/[<>]|\[\d+\]/.test(text)&&text.trim().length<=180).map(text=>text.trim()))].slice(0,3).forEach(text=>{const button=btn(text,()=>selectResearchFollowup(turn.id,text,context),'research-followup');button.prepend(el('span','research-followup-arrow','↳'));button.disabled=busy||sessionExpired||researchPending||researchLoading||Boolean(researchUncertainId||researchConversation?.pending);list.append(button)});if(list.childNodes.length){follow.append(toggle,list);reply.append(follow)}}
 if(turn.status==='complete'&&answer.text){
  const sources=citations.map(c=>{
   const url=safeURL(c.url)||safeURL(c.landingUrl)||(c.doi?'https://doi.org/'+encodeURI(c.doi):'');
   const passages=[...new Set([c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].filter(Boolean))];
   return ['['+c.number+'] '+c.title,url,...passages.map(p=>'> '+p.split('\n').join('\n> '))].filter(Boolean).join('\n\n');
  });
  reply.append(researchNoteAction(['# '+turn.question,answer.text,...sources].join('\n\n'),'answer-'+turn.id),btn('保存到研究项目',()=>saveProjectAnswer(turn,citations),'text-btn'));
 }
 box.append(reply);box.dataset.turnId=turn.id;box.querySelectorAll('details').forEach((node,index)=>node.dataset.researchKey=turn.id+':'+index);return box}
function answerStylePicker(){
 const choices=[['auto','自动'],['direct','直接回答'],['teach','教学讲解'],['research','研究分析'],['execute','执行协作']];
 const wrap=el('div','research-menu-wrap answer-style-picker');
 const trigger=btn('',()=>{},'research-model research-mode');
 trigger.id='researchAnswerStyle';
 trigger.disabled=researchPending||researchLoading;
 trigger.setAttribute('aria-haspopup','menu');
 trigger.setAttribute('aria-controls','researchAnswerStyleMenu');
 trigger.setAttribute('aria-expanded','false');
 const menu=el('div','answer-style-menu');
 menu.id='researchAnswerStyleMenu';
 menu.setAttribute('popover','auto');menu.setAttribute('role','menu');menu.setAttribute('aria-label','回答方式');
 const items=choices.map(([value,label])=>{
  const item=btn(label,()=>{researchAnswerStyle=value;sync();menu.hidePopover();trigger.focus()},'answer-style-item');
  item.setAttribute('role','menuitemradio');item.tabIndex=-1;menu.append(item);return item;
 });
 function sync(){
  const index=choices.findIndex(([value])=>value===researchAnswerStyle);
  trigger.textContent=choices[index][1];trigger.setAttribute('aria-label','回答方式，当前为'+choices[index][1]);
  items.forEach((item,i)=>item.setAttribute('aria-checked',String(i===index)));
 }
 function position(){
  const anchor=trigger.getBoundingClientRect(),gap=6,edge=8;
  const above=anchor.top-gap-edge,below=innerHeight-anchor.bottom-gap-edge;
  const up=above>=menu.scrollHeight||above>=below;
  menu.style.maxHeight=Math.max(0,up?above:below)+'px';
  menu.style.top=(up?Math.max(edge,anchor.top-gap-menu.offsetHeight):anchor.bottom+gap)+'px';
  menu.style.left=Math.max(edge,Math.min(anchor.right-menu.offsetWidth,document.documentElement.clientWidth-menu.offsetWidth-edge))+'px';
 }
 function open(){
  menu.showPopover();position();menu.querySelector('[aria-checked="true"]').focus({preventScroll:true});
 }
 trigger.onclick=null;trigger.popoverTargetElement=menu;trigger.popoverTargetAction='toggle';
 menu.addEventListener('toggle',e=>{if(e.newState==='open'&&menu.matches(':popover-open')){position();menu.querySelector('[aria-checked="true"]').focus({preventScroll:true})}});
 trigger.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open()}};
 menu.onkeydown=e=>{
  const index=items.indexOf(document.activeElement);
  if(e.key==='Escape'||e.key==='Tab'){
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation()}
   menu.hidePopover();trigger.focus();return;
  }
  const next={ArrowDown:(index+1)%items.length,ArrowUp:(index+items.length-1)%items.length,Home:0,End:items.length-1}[e.key];
  if(next!==undefined){e.preventDefault();items[next].focus()}
 };
 let events=null,observer=null;
 function cleanup(){events?.abort();observer?.disconnect();events=observer=null}
 menu.addEventListener('beforetoggle',e=>{
  const opened=e.newState==='open';trigger.setAttribute('aria-expanded',String(opened));cleanup();
  if(opened){
   events=new AbortController();window.addEventListener('resize',position,{signal:events.signal});
   document.addEventListener('scroll',position,{capture:true,signal:events.signal});
   observer=new MutationObserver(()=>{if(!wrap.isConnected)cleanup()});
   observer.observe(document.querySelector('#content'),{childList:true,subtree:true});
  }
 });
 sync();wrap.append(trigger,menu);return wrap;
}

function renderResearch(p){
 if(researchOwner!==(sessionUser?.id||null))resetResearch();p.classList.add('research-page');
 renderResearchSidebar();
 const toolbar=el('div','research-toolbar'),heading=el('div'),toggle=btn('☰',()=>$('#menuToggle')?.click(),'icon-button research-sidebar-toggle');toggle.setAttribute('aria-label','展开对话记录');heading.append(el('h2','',researchConversation?.title||'新对话'));toolbar.append(toggle,heading);
 if(researchSession){const papersButton=btn('文献 · '+(researchSession.candidates?.length||0),()=>{researchPapersOpen=!researchPapersOpen;researchRefresh();if(researchPapersOpen)$('#researchPapers')?.focus({preventScroll:true})},'research-papers-toggle');papersButton.setAttribute('aria-expanded',String(researchPapersOpen));toolbar.append(papersButton)}p.append(toolbar);
 const workspace=el('div','research-workspace'+(researchPapersOpen&&researchSession?' papers-open':'')),scroll=el('div','research-scroll'),thread=el('div','research-thread');scroll.id='researchScroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','对话消息');thread.id='researchThread';thread.setAttribute('aria-busy',String(researchPending||researchLoading));
 if(!researchConversation?.turns?.length&&!researchPending&&!researchLoading){const hero=el('div','research-hero');hero.append(el('h2','','你想研究什么问题？'));thread.append(hero)}
 for(const turn of researchConversation?.turns||[])thread.append(researchTurnView(turn));
 if(researchPending&&researchStage==='responding')thread.append(researchBubble(researchRetry?.question||researchQuestion,researchRetry?.file?.name||''));
 if(researchPending&&researchStage==='responding')thread.append(researchLiveView());else if(researchPending||researchLoading){const status=el('p','research-status',researchLoading?'正在恢复对话…':researchStage==='reading'?'正在提取附件文字…':researchStage==='importing'?'正在入库…':researchMode==='search'?'正在检索并整理文献…':'正在回复…');status.setAttribute('role','status');status.setAttribute('aria-live','polite');thread.append(status)}
 if(researchConversation?.pending&&!researchPending){const pending=el('div');const refreshPending=btn('刷新结果',()=>void restoreResearchConversation(researchConversation.id),'outline');refreshPending.disabled=researchLoading;pending.append(el('p','hint',researchObserver?'正在恢复结果…':'正在处理上一条消息'),refreshPending);if(researchObserver&&researchConversation.pending.process)pending.append(researchProcessPanel(researchConversation.pending.process,{live:true,key:'pending:'+researchConversation.pending.requestId}));if(researchPendingIsStale()){const recover=btn('恢复结果',()=>void recoverResearchPending(),'outline');recover.disabled=researchLoading||Boolean(researchObserver);pending.append(recover)}thread.append(pending)}
 if(researchError){const error=el('div','research-error');error.setAttribute('role','alert');error.append(el('p','',researchError));const settings=btn('管理 AI 服务',()=>window.openSettingsPanel?.('ai'),'text-btn');error.append(settings);if(researchUncertainId||researchConversation?.id)error.append(btn('刷新结果',()=>void restoreResearchConversation(researchUncertainId||researchConversation.id),'text-btn'));thread.append(error)}
 scroll.append(thread);workspace.append(scroll);
 if(researchSession&&researchPapersOpen){const papers=el('aside','research-papers');papers.id='researchPapers';papers.tabIndex=-1;papers.setAttribute('aria-label','本次文献');const paperHead=el('div','research-papers-head'),close=btn('×',()=>{researchPapersOpen=false;researchRefresh()},'icon-button');close.setAttribute('aria-label','关闭文献面板');paperHead.append(el('strong','',`文献 · ${researchSession.candidates?.length||0} 篇`),close);papers.append(paperHead);renderResearchResults(papers);papers.querySelectorAll('details').forEach((node,index)=>node.dataset.researchKey='papers:'+researchSession.id+':'+index);workspace.append(papers)}

 p.append(workspace);
 const dock=el('div','research-dock'),form=el('section','composer research-composer');form.id='researchForm';const question=el('textarea','research-query');question.id='researchQuestion';question.value=researchQuestion;question.rows=1;question.maxLength=2000;question.placeholder=researchStage==='responding'?'输入下一条消息':'发送消息';question.setAttribute('aria-label','研究问题');question.disabled=researchNavigationBlocked()||researchLoading;question.oninput=()=>{researchQuestion=question.value;researchMode='auto';const go=$('#aiResearchSearch');if(go)go.disabled=researchPending||!(researchQuestion.trim()||researchFile)};question.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault?.();aiResearchSearch()}};form.append(question);
 if(researchStage==='reading')form.prepend(el('div','research-file research-status','正在读取文件…'));
 if(researchFile){const chip=el('div','research-file');chip.append(el('span','research-file-icon',/\.pdf$/i.test(researchFile.name)?'PDF':'TXT'),el('span','research-file-name',researchFile.name));const x=btn('×',()=>{researchFile=null;researchRefresh()},'icon-button');x.setAttribute('aria-label','移除文件 '+researchFile.name);x.disabled=researchPending;chip.append(x);form.prepend(chip)}
 const bar=el('div','composer-actions research-bar'),addWrap=el('div','research-menu-wrap'),add=btn('＋',()=>{researchMenu=researchMenu==='add'?'':'add';researchRefresh()},'icon-button research-add');add.id='researchAdd';add.setAttribute('aria-label','添加');add.setAttribute('aria-expanded',String(researchMenu==='add'));add.disabled=researchPending;addWrap.append(add);
 const picker=el('input');picker.type='file';picker.hidden=true;picker.accept='.pdf,.txt,.md,.tex,.bib,application/pdf,text/plain,text/markdown';picker.id='researchFileInput';picker.onchange=()=>{const file=picker.files?.[0];picker.value='';if(file)attachResearchFile(file)};addWrap.append(picker);
 if(researchMenu==='add'){const menu=el('div','research-menu');const up=btn('',()=>{researchMenu='';researchRefresh();$('#researchFileInput')?.click?.()},'research-menu-item');up.id='researchUpload';append(up,el('span','research-menu-glyph','⎘'),el('span','','上传文件'));menu.append(up);addWrap.append(menu)}
 const modelWrap=el('div','research-menu-wrap research-model-wrap'),active=researchProviders?.find(p=>p.active),model=btn(active?active.model:'选择模型',()=>{researchMenu=researchMenu==='model'?'':'model';if(researchMenu==='model')loadResearchProviders();researchRefresh()},'research-model');model.id='researchModel';model.setAttribute('aria-label','AI 模型');model.setAttribute('aria-expanded',String(researchMenu==='model'));model.disabled=researchPending;modelWrap.append(model);
 if(researchMenu==='model'){const menu=el('div','research-menu');if(!researchProviders)menu.append(el('p','hint','正在读取…'));else{researchProviders.filter(p=>p.hasKey).forEach(p=>{const item=btn('',()=>switchResearchProvider(p),'research-menu-item'+(p.active?' active':''));append(item,el('span','research-menu-label',p.model),el('span','research-menu-value',p.name+(p.active?' ✓':'')));menu.append(item)});if(!researchProviders.some(p=>p.hasKey))menu.append(el('p','hint','还没有可用的 AI 服务'))}const manage=btn('管理 AI 服务…',()=>{researchMenu='';researchRefresh();window.openSettingsPanel?.('ai')},'research-menu-item research-menu-manage');menu.append(manage);modelWrap.append(menu)}
 const answerStyle=answerStylePicker();
 const go=btn(researchPending?'…':'↑',()=>aiResearchSearch(),'send-button');go.id='aiResearchSearch';go.setAttribute('aria-label','发送消息并使用配置的模型');go.disabled=researchPending||!(researchQuestion.trim()||researchFile);append(bar,addWrap,modelWrap,answerStyle,go);form.append(bar);
 if(researchConversation?.attachment&&!researchFile){const attachment=researchConversation.attachment;form.prepend(el('p','research-focus-summary','附件：'+(attachment.fileName||attachment.name||'文字摘录')))}
 if(researchFocus.size){const focus=el('div','research-focus-summary'),chip=el('span','research-focus-chip'),clear=btn('×',()=>{researchFocus.clear();researchRefresh()},'icon-button');clear.setAttribute('aria-label','取消关注全部文献');chip.append(el('span','',`关注 ${researchFocus.size} 篇文献`),clear);focus.append(chip);form.prepend(focus)}
 go.disabled=researchPending||researchLoading||!(researchQuestion.trim()||researchFile);dock.append(form);p.append(dock);if(!researchProviders&&!researchProviderLoading)void loadResearchProviders();
 if(researchScrollToEnd){researchScrollToEnd=false;requestAnimationFrame(()=>{if(view==='subscriptions'){const scroller=$('#researchScroll');if(scroller){const last=$('#researchThread')?.querySelector('.research-turn:last-of-type');scroller.scrollTop=researchPending||!last?scroller.scrollHeight:last.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop-20;if(!researchPending&&!researchLoading)$('#researchQuestion')?.focus({preventScroll:true})}}})}
 if(!researchInitialized&&!sessionExpired){researchInitialized=true;void loadResearchHistory(true)}
}
async function loadResearchHistory(restore=false){if(researchLoading||researchPending||sessionExpired)return;const epoch=researchEpoch,owner=sessionUser?.id;researchLoading=true;researchRefresh();let saved='';try{const result=await api('/api/research/conversations',{cache:'no-store'});if(!researchCurrent(epoch,owner))return;if(!Array.isArray(result.conversations))throw Error('对话列表响应不完整');researchHistory=result.conversations;if(restore&&!researchConversation){try{saved=localStorage.getItem(researchStorageKey())||''}catch{}}}catch(error){if(researchCurrent(epoch,owner))researchError='读取历史失败：'+error.message}finally{if(researchCurrent(epoch,owner)){researchLoading=false;researchRefresh()}}if(saved&&researchCurrent(epoch,owner))await restoreResearchConversation(saved)}
async function restoreResearchConversation(id){
 if(researchNavigationBlocked()||sessionExpired)return;
 if(researchStage==='responding'&&id===(researchConversation?.id||'chat-'+researchRetry?.requestId))return;
 leaveCurrentResearch();
 stopResearchObservation();const epoch=++researchEpoch,owner=sessionUser?.id,keepDraft=id===researchUncertainId||id===researchConversation?.id;
 researchLoading=true;researchError='';researchRefresh();let restored=false;
 try{
  let result;
  try{result=await api('/api/research/conversations/'+encodeURIComponent(id),{cache:'no-store'})}
  catch(error){
   const send=researchSends.get(id);
   if(error.status!==404||!send)throw error;
   result=await send;
  }
  if(!researchCurrent(epoch,owner))return;if(result.conversation?.id!==id||!Array.isArray(result.conversation.turns))throw Error('对话响应不完整');
  if(!keepDraft){researchQuestion=researchComposerDrafts.get(id)||'';researchFile=null;researchAnswerStyle='auto';researchFocus.clear()}
  researchConversation=result.conversation;researchMode='auto';researchSetSession(result.session||null);researchPlan=result.session?.plan||null;researchScrollToEnd=true;
  const retry=researchRetry,recovered=retry&&result.conversation.turns.find(t=>t.requestId===retry.requestId);
  if(recovered?.status==='error'&&!researchQuestion){researchQuestion=retry.rawQuestion??retry.question;researchFile=retry.file??null}
  if(retry?.requestId!==result.conversation.pending?.requestId)researchRetry=null;
  researchUncertainId='';rememberResearchConversation();restored=true;
 }catch(error){if(researchCurrent(epoch,owner)){researchError='无法恢复对话：'+error.message+'。可新建对话继续。';if(error.status===404){researchUncertainId='';researchRetry=null;if(researchConversation?.id===id){researchConversation=null;researchSetSession(null);researchPlan=null}rememberResearchConversation()}}}
 finally{if(researchCurrent(epoch,owner)){researchLoading=false;if(restored&&researchConversation?.pending)startResearchObservation(epoch,owner,researchConversation.pending.requestId,id);researchRefresh()}}
}
function researchPendingIsStale(){const pending=researchConversation?.pending;if(/^[a-f0-9]{64}$/.test(pending?.process?.search?.agentJob?.jobId||''))return true;const started=pending?.startedAt;const time=typeof started==='number'?started:Date.parse(started);return Number.isFinite(time)&&Date.now()-time>=RESEARCH_PENDING_TTL_MS}
async function recoverResearchPending(){
 if(researchPending||researchLoading||researchObserver||sessionExpired||!researchPendingIsStale())return;
 const epoch=researchEpoch,owner=sessionUser?.id,conversation=researchConversation,requestId=conversation.pending.requestId,id=conversation.id;
 researchLoading=true;researchError='';researchRefresh();let waiting=false;
 try{
  const result=await api('/api/research/conversations/'+encodeURIComponent(id)+'/recover',{method:'POST',signal:AbortSignal.timeout(20000),body:JSON.stringify({revision:conversation.revision,requestId})});
  if(!researchRequestCurrent(epoch,owner,requestId,id))return;
  if(adoptResearchResult(result,epoch,owner,requestId,id))return;
  if(result.conversation?.id!==id||!Array.isArray(result.conversation.turns)||result.conversation.pending?.requestId!==requestId)throw Error('恢复响应不完整，请重新读取对话确认');
  researchConversation=result.conversation;researchLive=result.conversation.pending.process||null;researchUncertainId='';rememberResearchConversation();waiting=true;
 }catch(error){if(researchRequestCurrent(epoch,owner,requestId,id)){researchError='恢复结果尚未确认：'+error.message+' 请重新读取对话。';waiting=true}}
 finally{if(researchCurrent(epoch,owner)){researchLoading=false;if(waiting)startResearchObservation(epoch,owner,requestId,id);researchRefresh()}}
}
async function loadResearchProviders(){const n=++researchProviderLoad,epoch=researchEpoch,owner=sessionUser?.id;researchProviderLoading=true;try{const config=await readProviderConfig();if(n!==researchProviderLoad||!researchCurrent(epoch,owner))return;researchProviders=config.secureStorage?config.providers:[]}catch{if(n===researchProviderLoad&&researchCurrent(epoch,owner))researchProviders=[]}finally{if(n===researchProviderLoad){researchProviderLoading=false;researchRefresh()}}}
async function switchResearchProvider(p){researchMenu='';if(p.active||researchPending||researchLoading){researchRefresh();return}const epoch=researchEpoch,owner=sessionUser?.id;researchPending=true;researchRefresh();try{await api('/api/providers/activate',{method:'POST',body:JSON.stringify({id:p.id})});if(!researchCurrent(epoch,owner))return;researchProviders=null;await loadResearchProviders()}catch(e){if(researchCurrent(epoch,owner))notify(e.message,true)}finally{if(researchCurrent(epoch,owner)){researchPending=false;researchRefresh()}}}
async function attachResearchFile(file){if(researchPending||researchLoading||sessionExpired)return;if(file.size>20*1024*1024){notify('文件超过 20 MB',true);return}const epoch=researchEpoch,owner=sessionUser?.id;researchPending=true;researchStage='reading';researchRefresh();try{const result=await api('/api/research/file-text',{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':'application/octet-stream'}});if(!researchCurrent(epoch,owner))return;if(!result?.text)throw Error('文件中没有可提取的文字');researchFile={name:result.name||file.name,text:result.text}}catch(e){if(researchCurrent(epoch,owner))notify(e.message,true)}finally{if(researchCurrent(epoch,owner)){researchPending=false;researchStage='';researchRefresh()}}}
async function aiResearchSearch(){if(researchPending||researchLoading||busy||sessionExpired)return;if(!researchQuestion.trim()&&!researchFile){researchError='请先输入消息';researchRefresh();return}if(researchUncertainId){researchError='请先刷新本轮结果';researchRefresh();return}if(researchConversation?.pending){researchError='上一条消息仍在处理';researchRefresh();return}
 const epoch=researchEpoch,owner=sessionUser?.id,file=researchFile,question=researchQuestion.trim()||(file?'请介绍附件中的研究问题，并建议相关文献方向。':'');const provider=researchProviders?.find(p=>p.active&&p.hasKey);if(!provider){researchError='请先选择模型';researchRefresh();return}
 const payload={...projectRequest(),question,mode:researchMode,answerStyle:researchAnswerStyle,candidateIds:[...researchFocus].slice(0,8),confirmed:true,...providerSnapshot(provider),...(researchConversation?{conversationId:researchConversation.id,revision:researchConversation.revision}:{}),...(file?{context:file.text,fileName:file.name}:{})};const fingerprint=JSON.stringify(payload);const requestId=researchRetry?.fingerprint===fingerprint?researchRetry.requestId:crypto.randomUUID();researchRetry={fingerprint,requestId,question,rawQuestion:researchQuestion.trim(),file};try{localStorage.setItem(researchStorageKey(),researchConversation?.id||'chat-'+requestId)}catch{}stopResearchObservation();researchQuestion='';researchFile=null;
 const sendingId=researchConversation?.id||'chat-'+requestId;
 researchComposerDrafts.delete(sendingId);
 if(!researchHistory.some(row=>row.id===sendingId))researchHistory.unshift({id:sendingId,title:question.slice(0,80)});
 researchPending=true;researchError='';researchStage='responding';researchMenu='';researchScrollToEnd=true;researchLive=null;researchLiveStarted=Date.now();researchRefresh();
 const liveId=researchConversation?.id||'chat-'+requestId,liveTimer=setInterval(()=>{if(!researchPending||!researchRequestCurrent(epoch,owner,requestId,liveId)){clearInterval(liveTimer);return}void pollResearchProgress(epoch,owner,requestId,liveId)},2500);
 let knownFailure=false,pendingSend;
 try{
  pendingSend=api('/api/research/chat',{method:'POST',body:JSON.stringify({...payload,requestId})});
  researchSends.set(liveId,pendingSend);
  const result=await pendingSend;
  if(!researchRequestCurrent(epoch,owner,requestId,liveId))return;
  if(!adoptResearchResult(result,epoch,owner,requestId,liveId))throw Error('对话响应不完整，请重新读取后再发送');
 }catch(error){if(researchRequestCurrent(epoch,owner,requestId,liveId)){if(!error.status||error.status>=500||[408,409].includes(error.status)){researchUncertainId=liveId;rememberResearchConversation();researchError='连接中断，正在恢复结果…'}else{knownFailure=true;researchError=error.message}}}
 finally{
  clearInterval(liveTimer);
  if(researchSends.get(liveId)===pendingSend)researchSends.delete(liveId);
  // A polling response may already have completed this turn and enabled the
  // next one. The older POST must not clear that newer turn's state or timer.
  if(researchRequestCurrent(epoch,owner,requestId,liveId)){
   researchLive=null;researchPending=false;researchStage='';researchScrollToEnd=true;
   if(knownFailure){if(!researchQuestion){researchQuestion=question;researchFile=file}researchRetry=null}else if(researchUncertainId===liveId)startResearchObservation(epoch,owner,requestId,liveId);
   researchRefresh();
  }
 }
}
function renderResearchPlan(p){
 const step=researchStep((researchPlan.method==='ai_assisted'?'已生成检索策略':'已制定检索计划')+` · ${(researchPlan.blocks||[]).length} 个概念`);step.id='researchPlan';const body=el('div','research-step-body');
 if(researchPlan.intent)body.append(el('p','research-intent',researchPlan.intent));
 const concepts=el('div','research-concepts');(researchPlan.blocks||[]).forEach((b,i)=>{if(i)concepts.append(el('span','research-and','AND'));const c=el('div','research-concept');c.append(el('strong','',researchPlan.concepts?.[i]||b[0]),el('span','',b.join(' · ')));concepts.append(c)});body.append(concepts);
 body.append(el('p','hint',[{biomedicine:'生物医学',computer_science:'计算机',interdisciplinary:'交叉领域'}[researchPlan.field]||'',(researchPlan.sources||[]).map(s=>researchSourceNames[s]||s).join(' · '),researchPlan.yearFrom||researchPlan.yearTo?(researchPlan.yearFrom||'不限')+' – '+(researchPlan.yearTo||'至今'):''].filter(Boolean).join('　')));
 step.append(body);p.append(step);
}
function researchDuplicate(c){const doi=doiKey(c.doi||c.provenance?.identifiers?.doi),pmid=String(c.pmid||c.provenance?.identifiers?.pmid||'');return state.items.some(item=>Boolean(doi&&doiKey(item.doi||item.provenance?.identifiers?.doi)===doi||pmid&&String(item.pmid||item.provenance?.identifiers?.pmid||'')===pmid))}
function researchChosen(){return (researchSession?.candidates||[]).filter(c=>researchSelection.has(c.id)&&!researchDuplicate(c))}
function researchImportReady(){return !researchPending&&!researchLoading&&!busy&&researchConsent&&researchChosen().length>0&&researchChosen().every(c=>['article','review'].includes(researchTypes[c.id]))}
function renderResearchResults(p){
 const session=researchSession,panel=el('section','panel research-results');panel.id='researchResults';const candidates=session.candidates||[];
 const sources=[...(Array.isArray(session.sources)?session.sources:Object.entries(session.sources||{}).map(([source,v])=>({source,...v}))),...(Array.isArray(session.agentSources)?session.agentSources:[])];const failures=sources.filter(s=>['error','failed','unavailable','partial'].includes(s.status));const completed=sources.some(s=>['ok','empty','complete','partial'].includes(s.status));
 if(!candidates.length)panel.append(el('p','',!completed&&sources.length?'本次检索未完成，请重试或更换来源。':failures.length?'可用来源没有匹配结果；部分来源未完成。':'没有匹配结果。请调整关键词组或年份。'));;
 const actions=el('div','research-import');const destination=el('div','research-options'),collectionSelect=researchField(destination,'收藏集（可选）','select',researchCollection,'researchCollection');collectionSelect.add(new Option('不加入收藏集',''));state.collections.forEach(c=>collectionSelect.add(new Option(c.name,c.id)));collectionSelect.value=researchCollection;collectionSelect.onchange=()=>{researchCollection=collectionSelect.value;researchConsent=false;researchRefresh()};const topic=researchField(destination,'知识域（可选）','select',researchTopic,'researchTopic');topic.add(new Option('不关联知识域',''));state.topics.forEach(t=>topic.add(new Option(t.title,t.id)));topic.value=researchTopic;topic.onchange=()=>{researchTopic=topic.value;researchConsent=false;researchRefresh()};if(researchTopic){const relation=researchField(destination,'关联类型','select',researchRelation,'researchRelation');for(const name of ['补充','挑战','迁移','前置'])relation.add(new Option(name,name));relation.value=researchRelation;relation.onchange=()=>{researchRelation=relation.value;researchConsent=false;researchRefresh()}}actions.append(destination);
 const consentLabel=el('label','review-choice'),consent=el('input');consent.type='checkbox';consent.checked=researchConsent;consent.disabled=researchPending;consent.setAttribute('aria-label','确认入库所选文献');const count=el('span'),importButton=btn('入库所选',importResearchSelection,'primary');importButton.id='importResearch';const update=()=>{count.textContent=`已选 ${researchChosen().length} 条`;setReviewDisabled(importButton,!researchImportReady())};consent.onchange=()=>{researchConsent=consent.checked;update()};append(consentLabel,consent,el('span','','确认文献类型和入库位置'));append(actions,consentLabel,count,importButton);
 const list=el('div','research-result-list');candidates.slice(0,60).forEach((c,index)=>{const terms=evidenceSearchTerms(session.plan?.question,c.rank?.matchedTerms||[],(session.plan?.blocks||[]).flat());const row=el('article','research-candidate'),heading=el('label','review-choice'),check=el('input');check.type='checkbox';check.checked=researchSelection.has(c.id);check.disabled=researchPending||researchDuplicate(c);check.setAttribute('aria-label','选择文献 '+c.title);check.onchange=()=>{if(check.checked)researchSelection.add(c.id);else researchSelection.delete(c.id);researchConsent=false;researchRefresh()};append(heading,check,hitEl('strong','',`[${index+1}] ${c.title}`,terms));const tags=el('div','research-tags'),tag=(label,kind='',title='')=>{const node=el('span','research-tag'+(kind?' '+kind:''),label);if(title)node.title=title;tags.append(node)};
 tag(researchSourceNames[c.source]||c.source);const kind=c.source==='arXiv'?'预印本':c.type==='review'?'综述':c.type==='article'?'论文':'';if(kind)tag(kind);
 if(c.rank?.concepts)tag(`概念 ${c.rank.matchedConcepts}/${c.rank.concepts}`,c.rank.matchedConcepts===c.rank.concepts?'is-good':'','检索概念覆盖');if(c.citedBy!=null)tag(`被引 ${c.citedBy}`);
 if(c.agent)tag('AI 判定相关','is-good',c.agent.reason||'');if(c.passages?.length)tag('附原文','is-good');if(c.via)tag(c.via.kind==='reference'?'参考文献扩展':'被引扩展','',c.via.seedTitle?'来自：'+c.via.seedTitle:'');
 row.append(heading,el('p','review-metadata',[c.journal,c.date||c.year].filter(Boolean).join(' · ')),tags,el('p','review-authors',Array.isArray(c.authors)?c.authors.join(', '):c.authors||'作者未提供'));if(c.abstract)row.append(hitEl('p','research-candidate-snippet',searchHitSnippet(terms,researchSourceText(c.abstract))||researchSourceText(c.abstract),terms));
 const detail=el('details','research-abstract');detail.append(el('summary','','摘要与来源'),hitEl('p','',researchSourceText(c.abstract)||'暂无摘要',terms));if(c.doi)detail.append(el('p','','DOI：'+c.doi));if(c.pmid)detail.append(el('p','','PMID：'+c.pmid));if(c.url||c.doi)detail.append(link('查看原文 ↗',c.url||'https://doi.org/'+c.doi));if(c.rank?.matchedTerms?.length)detail.append(hitEl('p','hint','匹配词：'+c.rank.matchedTerms.join('、'),terms));if(c.agent?.reason)detail.append(el('p','hint','AI 判定理由：'+c.agent.reason));if(c.via?.seedTitle)detail.append(el('p','hint',`来自：${c.via.seedTitle}${c.via.section?'（'+c.via.section+'）':''}`));for(const passage of c.passages||[])detail.append(el('p','hint','原文'+(passage.section?'（'+passage.section+'）':'')+'：'+passage.excerpt.slice(0,600)+(passage.excerpt.length>600?'…':'')));row.append(detail);
 const focusActions=el('div','research-paper-actions'),focus=btn(researchFocus.has(c.id)?'✓ 正在关注':'关注此文献',()=>{if(researchFocus.has(c.id))researchFocus.delete(c.id);else if(researchFocus.size<8)researchFocus.add(c.id);else{notify('每轮最多关注 8 篇文献',true);return}researchRefresh()},'outline');focus.disabled=researchPending||researchLoading;focus.setAttribute('aria-pressed',String(researchFocus.has(c.id)));const ask=btn('介绍这篇',()=>{researchFocus=new Set([c.id]);researchMode='answer';researchQuestion='请介绍这篇文献的研究问题、方法和主要发现。';researchRefresh();$('#researchQuestion')?.focus()},'text-btn');ask.disabled=researchPending||researchLoading;focusActions.append(focus,ask,oaControl(c));row.append(focusActions);
 if(researchDuplicate(c))row.append(el('span','pill','已在资料库'));else if(researchSelection.has(c.id)){const type=researchField(row,'文献类型','select',researchTypes[c.id]||'','researchType_'+c.id);type.add(new Option('选择类型',''));type.add(new Option('研究论文','article'));type.add(new Option('综述','review'));type.value=researchTypes[c.id]||'';type.disabled=researchPending;type.onchange=()=>{researchTypes[c.id]=type.value;researchConsent=false;consent.checked=false;update()}}list.append(row)});panel.append(list);if(researchChosen().length)panel.append(actions);update();p.append(panel);
}
async function importResearchSelection(){
 if(!researchImportReady()||sessionExpired)return;
 const session=researchSession,chosen=researchChosen(),previewRevision=revision,epoch=researchEpoch,owner=sessionUser?.id;let committed=false;
 const current=()=>epoch===researchEpoch&&!sessionExpired&&sessionUser?.id===owner;
 researchPending=true;researchStage='importing';researchConsent=false;lock(true);researchRefresh();
 try{
  const result=await api('/api/research/import',{method:'POST',body:JSON.stringify({sessionId:session.id,candidateIds:chosen.map(c=>c.id),revision:previewRevision,confirmed:true,typeConfirmations:Object.fromEntries(chosen.map(c=>[c.id,researchTypes[c.id]])),...(researchTopic?{topicId:researchTopic,relation:researchRelation}:{}),...(researchCollection?{collectionId:researchCollection}:{})})});
  if(!current())return;committed=true;
  if(!result.state||result.revision===undefined)throw Error('入库响应不完整');
  const verified=await api('/api/state',{cache:'no-store'});
  if(!current())return;
  if(verified.revision!==result.revision||JSON.stringify(verified.state)!==JSON.stringify(result.state))throw Error('云端读回与入库结果不一致');
  state=verified.state;revision=verified.revision;queueImportedOriginals(chosen);researchSelection.clear();researchTypes={};
  notify(`已入库 ${result.result?.added||0} 条${result.result?.skipped?'，跳过 '+result.result.skipped+' 条重复文献':''}`);
 }catch(error){if(current()){researchError=(committed?'入库已提交，但尚未验证：':'')+error.message+' 请刷新资料库后重新核对并确认。';researchSelection.clear();researchTypes={}}}
 finally{lock(false);if(current()){researchPending=false;researchStage='';render()}}
}

const topJournalFields={cns:'CNS',bioinformatics:'生物信息学','medical-ai':'医学人工智能','computer-science':'计算机科学'};
let topJournalField='bioinformatics',topJournalDays=30,topJournalLoading=false,topJournalResult=null,topJournalError='';
function topJournalCandidateMeta(item){return [item.journal,item.date,item.authors].filter(Boolean).join(' · ')}
function topJournalItem(candidate,fieldLabel){return {id:uid(),title:candidate.title||'未命名文献',authors:String(candidate.authors||''),date:String(candidate.date||''),type:'journal-article',doi:String(candidate.doi||''),url:String(candidate.url||''),abstract:String(candidate.abstract||''),journal:String(candidate.journal||''),note:'',tags:fieldLabel?[fieldLabel]:[],collectionIds:collection!=='all'&&collection!==TRASH?[collection]:[],links:[],attachments:[],versions:[],provenance:{source:'top-journal',retrievedAt:new Date().toISOString()},ai:{status:'not_connected'}}}
function importTopJournalCandidate(candidate){
 if(busy||sessionExpired||!state)return;
 const doi=String(candidate.doi||'').toLowerCase(),duplicate=state.items.find(item=>doi&&String(item.doi||'').toLowerCase()===doi);
 if(duplicate){selected=duplicate.id;selectedAttachment=null;render();notify('该文献已在资料库中');return}
 const fieldLabel=topJournalFields[topJournalField]||topJournalField,item=topJournalItem(candidate,fieldLabel);
 const next=clone(state);next.items.unshift(item);selected=item.id;selectedAttachment=null;void mutate(next,'已加入资料库').then(saved=>{if(saved)queueImportedOriginals([candidate])});
}
async function syncAutoBulletin({force=false}={}){
 if(!state||busy||sessionExpired||autoBulletinBusy)return false;
 const config=autoBulletinConfig();if(!config.enabled&&!force)return false;
 const today=new Date().toISOString().slice(0,10);if(!force&&config.lastRun===today)return false;
 autoBulletinBusy=true;let added=0;
 try{
  const label=topJournalFields[config.field]||config.field;
  const result=await api('/api/top-journals/latest',{method:'POST',body:JSON.stringify({field:config.field,days:config.days,rows:5})});
  const next=clone(state),seen=new Set(next.items.map(item=>String(item.doi||'').toLowerCase()).filter(Boolean));let topAdded=0;
  for(const candidate of (result.items||[]).slice(0,30)){const doi=String(candidate.doi||'').toLowerCase();if(!doi||seen.has(doi))continue;next.items.unshift(topJournalItem(candidate,label));seen.add(doi);topAdded++}
  if(topAdded&&await mutate(next,`前沿简报自动更新 ${topAdded} 条`)){added+=topAdded;queueImportedOriginals(next.items.slice(0,topAdded))}
  for(const source of (state.wechatTracking?.sources||config.feeds)){
   if(!force&&source.lastAttempt?.slice(0,10)===today)continue;
   const response=await api('/api/wechat/sync',{method:'POST',body:JSON.stringify({url:source.url})});
   if(workspaceResponseCanAdvance(response)){state=response.state;revision=response.revision}
  }
  if(added)render();
  config.lastRun=today;saveAutoBulletin();notify(added?`前沿简报自动更新 ${added} 条`:'前沿简报已是最新');return true;
 }catch(error){if(!force)notify('前沿简报自动更新失败：'+error.message,true);return false}finally{autoBulletinBusy=false}
}
function topJournalPanel(){
 const section=el('section','panel top-journal-panel');section.append(el('h2','','领域顶刊最新'));
 const toolbar=el('div','top-journal-toolbar'),field=el('select'),days=el('select'),refresh=btn('获取最新',()=>void loadTopJournals(),'primary');
 field.setAttribute('aria-label','领域');for(const [key,label] of Object.entries(topJournalFields))field.add(new Option(label,key));field.value=topJournalField;
 days.setAttribute('aria-label','时间范围');[7,30,90].forEach(value=>days.add(new Option(`最近 ${value} 天`,String(value))));days.value=String(topJournalDays);
 refresh.disabled=topJournalLoading;field.disabled=topJournalLoading;days.disabled=topJournalLoading;
 field.onchange=()=>{topJournalField=field.value;topJournalResult=null;topJournalError='';paint()};
 days.onchange=()=>{topJournalDays=Number(days.value);topJournalResult=null;topJournalError='';paint()};
 toolbar.append(field,days,refresh);section.append(toolbar);
 const status=el('p','hint top-journal-status'),list=el('div','top-journal-list');section.append(status,list);
 const paint=()=>{
  refresh.disabled=topJournalLoading;field.disabled=topJournalLoading;days.disabled=topJournalLoading;list.replaceChildren();
  if(topJournalLoading){status.textContent='正在获取领域顶刊最新文章…';return}
  if(topJournalError){status.textContent=topJournalError;return}
  if(!topJournalResult){status.textContent='选择领域和时间范围后获取最新文章';return}
  status.textContent=`${topJournalResult.label||topJournalFields[topJournalField]} · ${topJournalResult.count||0} 条`+(topJournalResult.warnings?.length?` · ${topJournalResult.warnings.length} 个来源暂不可用`:'');
  if(!topJournalResult.items?.length){list.append(el('p','hint','该时间范围内没有获取到文章'));return}
  for(const candidate of topJournalResult.items){const card=el('article','top-journal-card');const title=el('strong','top-journal-title',candidate.title||'未命名');card.append(title,el('p','hint',topJournalCandidateMeta(candidate)));if(candidate.doi)card.append(link('DOI '+candidate.doi,candidate.url));const actions=el('div','top-journal-actions');const exists=state.items.some(item=>candidate.doi&&String(item.doi||'').toLowerCase()===String(candidate.doi).toLowerCase());actions.append(btn(exists?'已在资料库':'加入资料库',()=>exists?null:importTopJournalCandidate(candidate),exists?'text-btn':'outline'));actions.append(oaControl(candidate));card.append(actions);list.append(card)}
 };
 const loadTopJournals=async()=>{
  if(topJournalLoading||busy||sessionExpired)return;topJournalLoading=true;topJournalError='';paint();
  try{const result=await api('/api/top-journals/latest',{method:'POST',body:JSON.stringify({field:topJournalField,days:topJournalDays,rows:5})});if(sessionExpired)return;topJournalResult=result}
  catch(error){topJournalError=error.message||'获取失败'}finally{topJournalLoading=false;paint()}
 };
 paint();return section
}
const wechatFields={bioinformatics:'生物信息学','medical-ai':'医学人工智能','computer-science':'计算机科学'};
let wechatFeedResult=null,wechatFeedLoading=false,wechatFeedError='';
async function wechatAction(action,input){
 const owner=sessionUser?.id,epoch=sessionEpoch;
 try{
  const result=await api('/api/wechat/'+action,{method:'POST',body:JSON.stringify(input)});
  if(!sessionRequestCurrent(epoch,owner)||sessionExpired)return false;
  if(workspaceResponseCanAdvance(result)){state=result.state;revision=result.revision}
  render();return true;
 }catch(e){if(sessionRequestCurrent(epoch,owner))notify(e.message,true);return false}
}
function wechatDomains(parent,current=[]){
 const group=el('fieldset','wide');group.append(el('legend','','关联研究项目'));
 const boxes=[];
 for(const t of projectTopics()){const label=el('label'),input=el('input');input.type='checkbox';input.value=t.id;input.checked=current.includes(t.id);label.append(input,document.createTextNode(t.title));group.append(label);boxes.push(input)}
 if(boxes.length)parent.append(group);
 return ()=>boxes.filter(x=>x.checked).map(x=>x.value);
}
function editWechatSource(source){
 let domains;
 openEditor(source?'编辑内容源':'添加 RSS / Atom 内容源',async f=>{
  if(await wechatAction('source',{id:source?.id,url:f.get('url'),interest:f.get('interest'),domains:domains()}))$('#editor').close();
 });
 const url=field('url','Feed 地址',source?.url,'url',true);url.required=true;url.readOnly=Boolean(source);
 field('interest','关注词（用逗号分隔）',source?.interest,'text',true);
 domains=wechatDomains($('#fields'),source?.domains);
}
function renderWechat(p){
 const box=state.wechatTracking||{sources:autoBulletinConfig().feeds,entries:[]};
 const actions=el('div','panel-actions');actions.append(btn('添加内容源',()=>editWechatSource(null),'primary'),btn('导入文章链接',()=>{
  openEditor('将文章放入收件箱',async f=>{if(await wechatAction('article',{url:f.get('url')}))$('#editor').close()});
  field('url','公众号原文链接','','url',true).required=true;
 },'outline'));p.append(title('内容源追踪','',actions));
 const sources=block(p,'内容源');
 for(const source of box.sources){
  const card=el('article','panel');card.append(el('h3','',source.name||source.url),el('p','',source.status||'等待首次检测'));
  const info=[source.format,source.lastSuccess?'上次成功 '+new Date(source.lastSuccess).toLocaleString():null,source.lastAdded!=null?'本次新增 '+source.lastAdded+' 篇':null,source.failures?'连续失败 '+source.failures+' 次':null];
  card.append(el('p','hint',info.filter(Boolean).join(' · ')));
  const refresh=btn('检查更新',async()=>{refresh.disabled=true;try{await wechatAction('sync',{url:source.url})}finally{refresh.disabled=false}},'text-btn');
  card.append(refresh,btn('编辑',()=>editWechatSource(source),'text-btn'),btn('移除来源',()=>wechatAction('remove-source',{id:source.id,url:source.url}),'text-btn'));sources.append(card);
 }
 const inbox=block(p,'公众号收件箱'),filter=el('select');filter.setAttribute('aria-label','收件箱状态');
 for(const status of ['待处理','重要更新','可能相关','待读','已保存','已忽略','疑似转载','全部'])filter.add(new Option(status,status));
 const list=el('div','wechat-feed-list');inbox.append(filter,list);
 function draw(){list.replaceChildren();
  for(const e of box.entries.filter(e=>filter.value==='全部'||(filter.value==='待处理'?!['已保存','已忽略','疑似转载'].includes(e.status):e.status===filter.value))){
   const row=el('article','panel');row.append(el('h3','',e.title),el('p','hint',[e.account,e.date,e.kind,e.status].filter(Boolean).join(' · ')));
   if(e.summary)row.append(el('p','',e.summary));row.append(el('p','',e.reason));
   const projects=state.topics.filter(t=>e.domains.includes(t.id));if(projects.length)row.append(el('p','hint',projects.map(t=>t.title).join(' · ')));
   if(e.refs.length){const refs=block(row,'原始来源线索');for(const r of e.refs)if(safeURL(r.url))refs.append(link(r.label,r.url))}
   if(safeURL(e.url))row.append(link('查看原文',e.url));
   if(e.status!=='已保存')row.append(btn('确认入库',()=>{
    let domains;openEditor('保存文章线索',async()=>{if(await wechatAction('review',{id:e.id,decision:'save',domains:domains()}))$('#editor').close()});
    $('#fields').append(el('p','wide',e.title));domains=wechatDomains($('#fields'),e.domains);
   },'outline'));
   if(!['已保存','已忽略'].includes(e.status))row.append(btn('忽略',()=>wechatAction('review',{id:e.id,decision:'ignore'}),'text-btn'));
   list.append(row);
  }
  if(!list.childNodes.length)list.append(el('p','hint','暂无此状态的文章'));
 }
 filter.onchange=draw;draw();
}
function legacySubscriptions(p){p.append(topJournalPanel());p.append(append(el('div','panel-actions'),btn('＋ 新建检索',()=>subscriptionEditor(),'primary')));if(!state.subscriptions.length)p.append(empty('还没有检索配置',''));state.subscriptions.forEach(s=>{const c=el('article','panel subscription-card');append(c,el('h2','',s.name),el('p','',[s.journalIssn,s.query].filter(Boolean).join(' · ')));c.append(el('p','hint',`${s.fromDate||'不限'} 至 ${s.untilDate||'至今'}`));const a=el('div','panel-actions');append(a,btn(searchActionLabel(s),()=>runSearch(s.id),'primary'),btn('编辑配置',()=>subscriptionEditor(s)));c.append(a);p.append(c)});mountDiscovery(p)}

function subscriptionEditor(s=null){if(!state||busy)return;openEditor(s?'编辑检索':'新建检索',async f=>{const n=clone(state);const v={...(s||{}),id:s?.id||uid(),name:f.get('name').trim(),query:f.get('query').trim(),journalIssn:f.get('journalIssn').trim(),fromDate:f.get('fromDate'),untilDate:f.get('untilDate'),typePolicy:f.get('typePolicy'),cadence:f.get('cadence'),enabled:false,lastRun:s?.lastRun||null};if(!v.name||(!v.query&&!v.journalIssn))throw Error('请填写名称，以及关键词或期刊 ISSN');if(v.untilDate&&v.fromDate>v.untilDate)throw Error('结束日期不能早于起始日期');if(s)n.subscriptions[n.subscriptions.findIndex(x=>x.id===s.id)]=v;else n.subscriptions.push(v);if(await mutate(n)){selectDiscoverySource(v.id);$('#editor').close();render()}});field('name','名称',s?.name,'text',true).required=true;const presets=el('label','','期刊'),preset=el('select');preset.setAttribute('aria-label','期刊预设');[['自定义 / 不限',''],['Nature','0028-0836'],['Science','0036-8075']].forEach(([name,value])=>preset.add(new Option(name,value)));preset.value=['0028-0836','0036-8075'].includes(s?.journalIssn)?s.journalIssn:'';presets.append(preset);$('#fields').append(presets);const issn=field('journalIssn','ISSN',s?.journalIssn);preset.onchange=()=>{issn.value=preset.value};field('query','关键词',s?.query,'text',true);field('fromDate','起始日期',s?.fromDate||new Date(Date.now()-30*864e5).toISOString().slice(0,10),'date').required=true;field('untilDate','结束日期',s?.untilDate||'','date');const policyLabel=el('label','','文献范围'),policy=el('select');policy.name='typePolicy';policy.add(new Option('全部类型',''));policy.add(new Option('研究论文 / 综述','article_review'));policy.value=s?(s.typePolicy||''):'article_review';policyLabel.append(policy);$('#fields').append(policyLabel);const l=el('label','','计划频率（未连接）'),select=el('select');select.name='cadence';select.add(new Option('每天','daily'));select.add(new Option('每周','weekly'));select.value=s?.cadence||'weekly';l.append(select);$('#fields').append(l)}
async function runSearch(id){
 if(busy||!state)return;const sub=state.subscriptions.find(item=>item.id===id);if(!sub)return;
 const retryAt=sub.searchProgress?.retryAt;if(retryAt&&Date.parse(retryAt)>Date.now()){notify('请在 '+formatAITime(retryAt)+' 后重试',true);return}
 selectDiscoverySource(id);if(discoveryData&&$('#discoveryPanel'))renderDiscovery();lock(true);
 try{const d=await api('/api/search',{method:'POST',body:JSON.stringify({subscriptionId:id})});if(!d.state||d.revision===undefined||!d.result)throw Error('检索响应不完整，请刷新核实');state=d.state;revision=d.revision;render();const result=d.result,status=result.status==='error'?'检索暂未完成':result.continuation||result.complete===false||result.truncated?'本批候选已保存，可继续检索':'检索完成';notify(`${status}：待审核新增 ${result.added||0} 条，更新 ${result.updated||0} 条${result.error?.message?'。'+result.error.message:''}`,result.status==='error')}
 catch(e){if(!sessionExpired){try{const latest=await api('/api/state');if(latest.state&&latest.revision!==undefined){state=latest.state;revision=latest.revision;render()}}catch{}}notify(e.message,true)}
 finally{lock(false)}
}
function doiKey(v){return String(v||'').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase()}
$('#editForm').onsubmit=async e=>{e.preventDefault();if(busy||typeof editing!=='function')return;try{await editing(new FormData(e.target))}catch(err){notify(err.message,true);alert(err.message)}};
$('#closeEditor').onclick=()=>{if(!busy)$('#editor').close()};$('#cancelEditor').onclick=()=>{if(busy)return;if(editorReturn)editorReturn();else $('#editor').close()};$('#editor').addEventListener('cancel',e=>{if(busy)e.preventDefault();else if(editorReturn){e.preventDefault();editorReturn()}});
$('#addCollection').onclick=()=>{if(!state||busy)return;collectionEdit('create')};
$('#quickCreate').onclick=()=>newLibraryItem();
$('#railSettings')&&($('#railSettings').onclick=()=>window.openSettingsPanel?.());
let searchIndex=0;
function searchMatches(q){const terms=searchTerms(q);if(!terms.length||!state)return [];return [...liveItems().filter(x=>libraryItemMatches(x,terms)).map(x=>({kind:'item',id:x.id,title:x.title,meta:[x.authors,x.date].filter(Boolean).join(' · '),hit:searchHitSnippet(hiddenSearchTerms(terms,x.title,x.authors),x.title,x.authors,librarySearchFields(x))})),...state.topics.filter(t=>matchesSearchTerms(terms,t.title,t.note,t.question)).map(t=>({kind:'topic',id:t.id,title:t.title,meta:'知识域',hit:searchHitSnippet(hiddenSearchTerms(terms,t.title),t.title,t.note,t.question)}))].slice(0,30)}
function openSearchResult(r){$('#searchDialog').close();if(r.kind==='topic'){view='map';selectNetworkTopic(r.id)}else revealLibraryItem(r.id)}
function renderSearch(){const box=$('#searchResults');if(!box)return;box.replaceChildren();const q=$('#searchInput').value,recent=!q.trim(),results=recent?liveItems().slice(0,6).map(x=>({kind:'item',id:x.id,title:x.title,meta:[x.authors,x.date].filter(Boolean).join(' · ')})):searchMatches(q);searchIndex=Math.max(0,Math.min(searchIndex,Math.max(results.length-1,0)));if(recent){if(results.length)box.append(el('div','search-section','最近'))}else if(!results.length){box.append(el('p','search-empty','没有找到匹配的资料'));return}results.forEach((r,i)=>box.append(searchRow(r,i,searchTerms(q))))}
function searchRow(r,i,terms=[]){const b=btn('',()=>openSearchResult(r),'search-row'+(i===searchIndex?' active':''));b.setAttribute('role','option');b.setAttribute('aria-selected',String(i===searchIndex));const icon=el('span','row-icon');icon.innerHTML=icons[r.kind==='topic'?'topics':'library'];const text=el('span','search-text');append(text,hitEl('span','search-title',r.title,terms),r.meta?hitEl('span','search-meta',r.meta,terms):null,r.hit?hitEl('span','search-hit-context',r.hit,terms):null);append(b,icon,text);b._result=r;return b}
function openSearch(){if(!state)return;const d=$('#searchDialog'),input=$('#searchInput');input.value='';searchIndex=0;renderSearch();if(!d.open)d.showModal();input.focus()}
$('#quickSearch').onclick=openSearch;
$('#searchInput').oninput=()=>{searchIndex=0;renderSearch()};
$('#searchInput').addEventListener('keydown',e=>{const rows=[...$('#searchResults').children].filter(x=>x._result);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!rows.length)return;searchIndex=(searchIndex+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;renderSearch()}else if(e.key==='Enter'&&rows[searchIndex]){e.preventDefault();openSearchResult(rows[searchIndex]._result)}});
$('#searchDialog').addEventListener('click',e=>{if(e.target===$('#searchDialog'))$('#searchDialog').close()});
function modeShortcut(e){if(!e.altKey||e.metaKey||e.ctrlKey||!/^[1-9]$/.test(e.key)||!Object.keys(modes)[Number(e.key)-1]||document.querySelector('dialog[open]'))return false;e.preventDefault();setMode(Object.keys(modes)[Number(e.key)-1]);return true}
document.addEventListener('keydown',e=>{if(modeShortcut(e))return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){e.preventDefault();$('#quickSearch').click()}});
$('#homeButton').onclick=()=>{view='library';collection='all';query='';tag='';selected=null;render()};
$('#composer').onsubmit=e=>{e.preventDefault();if(!$('#composerInput').value.trim())return;notify('AI 对话尚未接入')};
$('#composerAdd').onclick=()=>newLibraryItem();
let providerConfig=null,providerDraft=null,providerLoading=false,providerLoadSequence=0,aiConfirmation=null;
const unsavedAIResults=new Map();
const providerPresets={openai:{name:'OpenAI',baseUrl:'https://api.openai.com/v1',model:'gpt-4.1-mini'},deepseek:{name:'DeepSeek',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-chat'},custom:{name:'',baseUrl:'',model:''}};
function disableControl(control,disabled){if(!control)return;control.dataset.uiDisabled=String(disabled);control.disabled=busy||disabled}
function providerBase(value){try{const u=new URL(String(value).trim());if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;return u.href.replace(/\/+$/,'')}catch{return null}}
function providerSnapshot(provider){return {expectedProviderId:provider.id,expectedBaseUrl:provider.baseUrl,expectedModel:provider.model}}
function providerMessage(message,error=false){notify(message,error)}
async function readProviderConfig(signal){const data=await api('/api/providers',{signal});if(!Array.isArray(data.providers)||typeof data.secureStorage!=='boolean')throw Error('AI 服务配置响应不完整，请刷新后重试');return {secureStorage:data.secureStorage,providers:data.providers.map(p=>({id:String(p.id||''),name:String(p.name||''),baseUrl:String(p.baseUrl||''),model:String(p.model||''),protocol:'openai',hasKey:p.hasKey===true,active:p.active===true}))}}
function renderProviderPanel(){const area=$('#providerContent');if(!area)return;area.replaceChildren();disableControl($('#addProvider'),providerLoading||!providerConfig);if(providerLoading){area.append(el('p','hint','正在读取服务配置…'));return}if(!providerConfig)return;
 if(!providerConfig.secureStorage)area.append(el('p','notice-box provider-security','密钥存储未连接'));
 
 const cards=el('div','provider-list');providerConfig.providers.forEach(p=>{const card=el('article','provider-card'+(p.active?' is-active':''));const head=el('div','provider-card-head');append(head,el('h3','',p.name||'未命名服务'),el('span','pill',p.active?'当前使用':'备用配置'));append(card,head,el('p','provider-model',p.model||'未填写模型'),el('p','provider-endpoint',p.baseUrl));if(!p.hasKey)card.append(el('p','hint','未配置密钥'));const actions=el('div','provider-card-actions');const activate=btn(p.active?'已启用':'启用',()=>activateProvider(p),'outline');activate.setAttribute('aria-label',(p.active?'已启用 ':'启用 ')+p.name);disableControl(activate,p.active||!p.hasKey||!providerConfig.secureStorage);const edit=btn('编辑',()=>openProviderEditor(p),'text-btn');edit.setAttribute('aria-label','编辑 '+p.name);const test=btn('测试连接',()=>testProvider(p),'text-btn');test.setAttribute('aria-label','测试连接 '+p.name);disableControl(test,!p.hasKey||!providerConfig.secureStorage);append(actions,activate,edit,test);if(sessionUser?.role==='owner'){const diagnose=btn('网络诊断',()=>diagnoseProviderNetwork(p),'text-btn');diagnose.setAttribute('aria-label','网络诊断 '+p.name+'（不调用模型）');actions.append(diagnose)}card.append(actions);cards.append(card)});area.append(cards);const footer=el('div','provider-footer');append(footer,btn('刷新',()=>loadProviderList(),'text-btn'));area.append(footer)
}
async function loadProviderList(){const sequence=++providerLoadSequence;providerLoading=true;renderProviderPanel();try{const config=await readProviderConfig();if(sequence!==providerLoadSequence)return;providerConfig=config;providerLoading=false;renderProviderPanel()}catch(e){if(sequence!==providerLoadSequence)return;providerConfig=null;providerLoading=false;renderProviderPanel();providerMessage(e.message,true);$('#providerContent')?.append(btn('重新读取',()=>loadProviderList(),'outline'))}}
let analysisTemplate=null,templateLoading=false,templateLoadSequence=0,templateDialog=null,templateDraft=null;
function validateAnalysisTemplate(data){if(!data||data.revision===undefined||typeof data.text!=='string'||typeof data.defaultText!=='string'||typeof data.hash!=='string'||!data.hash||!['default','custom'].includes(data.source)||!Number.isInteger(data.maxChars)||data.maxChars<1||!data.fixedRules||!['system','schema','transport','dataScope'].every(key=>typeof data.fixedRules[key]==='string'))throw Error('提示词响应不完整，请重新读取');return data}
function appendFixedAIRules(parent,rules){const details=el('details','ai-input-preview');details.append(el('summary','','默认指令与规则'));for(const [key,label]of [['system','默认系统指令'],['schema','默认输出格式'],['transport','传输规则'],['dataScope','资料范围']])append(details,el('h3','',label),el('pre','ai-prompt-text',rules[key]));parent.append(details)}
function renderAnalysisTemplate(){let panel=$('#analysisTemplatePanel');if(!panel){const host=document.querySelector('[data-panel="ai"]');if(!host)return;panel=el('section','analysis-template-panel');panel.id='analysisTemplatePanel';panel.setAttribute('aria-label','提示词');host.append(panel)}panel.replaceChildren();const head=el('div','settings-section-head');head.append(el('h3','','提示词'));panel.append(head);if(templateLoading){panel.append(el('p','hint','正在读取模板…'));return}if(!analysisTemplate){panel.append(btn('重新读取',()=>loadAnalysisTemplate()));return}head.append(btn('查看',openAnalysisTemplateViewer,'outline'));appendFixedAIRules(panel,analysisTemplate.fixedRules);panel.append(btn('刷新',()=>loadAnalysisTemplate(),'text-btn'))}
async function loadAnalysisTemplate(){if(templateDraft)return;const sequence=++templateLoadSequence;templateLoading=true;renderAnalysisTemplate();try{const data=validateAnalysisTemplate(await api('/api/ai/template',{cache:'no-store'}));if(sequence!==templateLoadSequence)return;analysisTemplate=data}catch(error){if(sequence!==templateLoadSequence)return;analysisTemplate=null;notify(error.message,true)}finally{if(sequence===templateLoadSequence){templateLoading=false;renderAnalysisTemplate()}}}
function closeAnalysisTemplateEditor(){if(busy)return false;if(templateDraft&&templateDraft.input.value!==templateDraft.original&&!confirm('放弃未保存的模板修改？'))return false;templateDraft=null;closeTemplateDialog(templateDialog);return true}
function createTemplateDialog({title,labelText,text,maxChars,code=false,readonly=false,onClose,existingDialog}){const dialog=existingDialog||el('dialog','analysis-template-dialog');dialog.replaceChildren();dialog.setAttribute('aria-label',title);const heading=el('div','modal-head'),close=btn('×',onClose,'icon-button');close.setAttribute('aria-label',readonly?'关闭模板预览':'关闭模板编辑');append(heading,el('h2','',title),close);dialog.append(heading);const label=el('label','analysis-template-label',labelText),input=el('textarea','analysis-template-input');input.value=text;input.maxLength=maxChars;input.spellcheck=false;input.rows=code?20:18;input.readOnly=readonly;if(code){input.wrap='off';input.className+=' request-template-input'}input.setAttribute('aria-label',labelText);label.append(input);dialog.append(label);if(!existingDialog)dialog.addEventListener('cancel',event=>{event.preventDefault();onClose()});return {dialog,input}}
function showTemplateDialog(dialog,input){if(!dialog.open){const settings=$('#settings');if(settings?.open){dialog.returnToSettings=true;settings.close()}document.body.append(dialog);dialog.showModal()}input.focus()}
function closeTemplateDialog(dialog){if(!dialog)return;dialog.close();if(dialog.returnToSettings){dialog.returnToSettings=false;$('#settings')?.showModal()}}
function openAnalysisTemplateViewer(){if(busy||!analysisTemplate||templateLoading||templateDraft)return;const {dialog,input}=createTemplateDialog({title:'提示词',labelText:'提示词',text:analysisTemplate.text,maxChars:analysisTemplate.maxChars,code:false,readonly:true,onClose:closeAnalysisTemplateEditor,existingDialog:templateDialog});templateDialog=dialog;const actions=el('div','modal-actions');append(actions,btn('关闭',closeAnalysisTemplateEditor),btn('编辑',openAnalysisTemplateEditor,'primary'));dialog.append(actions);showTemplateDialog(dialog,input)}
function cancelAnalysisTemplateEdit(){if(busy)return;templateDraft=null;openAnalysisTemplateViewer()}
function openAnalysisTemplateEditor(){if(busy||!analysisTemplate||templateLoading||templateDraft)return;const {dialog,input}=createTemplateDialog({title:'提示词',labelText:'提示词',text:analysisTemplate.text,maxChars:analysisTemplate.maxChars,code:false,onClose:closeAnalysisTemplateEditor,existingDialog:templateDialog});templateDialog=dialog;templateDraft={input,original:analysisTemplate.text,revision:analysisTemplate.revision};const actions=el('div','modal-actions');append(actions,btn('恢复默认',()=>saveAnalysisTemplate('reset'),'text-btn'),btn('取消',cancelAnalysisTemplateEdit),btn('保存',()=>saveAnalysisTemplate('save'),'primary'));dialog.append(actions);showTemplateDialog(dialog,input)}
async function saveAnalysisTemplate(action){if(busy||!templateDraft)return;if(action==='reset'&&!confirm('恢复默认模板并保存？未保存的修改将被替换。'))return;const draft=templateDraft,text=draft.input.value;if(action==='save'&&(!text.trim()||text.length>analysisTemplate.maxChars)){notify('请填写有效的提示词',true);return}lock(true);draft.input.disabled=true;try{const saved=validateAnalysisTemplate(await api('/api/ai/template',{method:'PUT',body:JSON.stringify({revision:draft.revision,action,...(action==='save'?{text}:{})})}));const verified=validateAnalysisTemplate(await api('/api/ai/template',{cache:'no-store'}));if(verified.hash!==saved.hash||verified.text!==saved.text)throw Error('模板已提交，但读回结果发生变化，请重新读取核实');const workspace=await api('/api/state',{cache:'no-store'});if(!workspace.state||workspace.revision===undefined||workspace.revision!==verified.revision)throw Error('模板已提交，但资料库已变化，请重新读取核实');analysisTemplate=verified;state=workspace.state;revision=workspace.revision;templateDraft=null;lock(false);openAnalysisTemplateViewer();renderAnalysisTemplate();render();await loadRequestTemplate();notify(action==='reset'?'已恢复默认模板':'提示词已保存')}catch(error){notify(error.message,true)}finally{draft.input.disabled=false;lock(false)}}
let requestTemplate=null,requestTemplateLoading=false,requestTemplateLoadSequence=0,requestTemplateDialog=null,requestTemplateDraft=null;
function validateRequestTemplate(data){if(!data||data.revision===undefined||typeof data.text!=='string'||typeof data.defaultText!=='string'||typeof data.hash!=='string'||!data.hash||!['default','custom'].includes(data.source)||!Number.isInteger(data.maxChars)||data.maxChars<1)throw Error('请求模板响应不完整，请重新读取');return data}
function renderRequestTemplate(){let panel=$('#requestTemplatePanel');if(!panel){const host=document.querySelector('[data-panel="ai"]');if(!host)return;panel=el('section','analysis-template-panel');panel.id='requestTemplatePanel';panel.setAttribute('aria-label','请求模板');host.append(panel)}panel.replaceChildren();const head=el('div','settings-section-head');head.append(el('h3','','请求模板'));panel.append(head);if(requestTemplateLoading){panel.append(el('p','hint','正在读取模板…'));return}if(!requestTemplate){panel.append(btn('重新读取',()=>loadRequestTemplate()));return}head.append(btn('查看',openRequestTemplateViewer,'outline'));panel.append(btn('刷新',()=>loadRequestTemplate(),'text-btn'))}
async function loadRequestTemplate(){if(requestTemplateDraft)return;const sequence=++requestTemplateLoadSequence;requestTemplateLoading=true;renderRequestTemplate();try{const data=validateRequestTemplate(await api('/api/ai/request-template',{cache:'no-store'}));if(sequence!==requestTemplateLoadSequence)return;requestTemplate=data}catch(error){if(sequence!==requestTemplateLoadSequence)return;requestTemplate=null;notify(error.message,true)}finally{if(sequence===requestTemplateLoadSequence){requestTemplateLoading=false;renderRequestTemplate()}}}
function closeRequestTemplateEditor(){if(busy)return false;if(requestTemplateDraft&&requestTemplateDraft.input.value!==requestTemplateDraft.original&&!confirm('放弃未保存的模板修改？'))return false;requestTemplateDraft=null;closeTemplateDialog(requestTemplateDialog);return true}
function openRequestTemplateViewer(){if(busy||!requestTemplate||requestTemplateLoading||requestTemplateDraft)return;const {dialog,input}=createTemplateDialog({title:'请求模板',labelText:'请求代码',text:requestTemplate.text,maxChars:requestTemplate.maxChars,code:true,readonly:true,onClose:closeRequestTemplateEditor,existingDialog:requestTemplateDialog});requestTemplateDialog=dialog;const actions=el('div','modal-actions');append(actions,btn('关闭',closeRequestTemplateEditor),btn('编辑',openRequestTemplateEditor,'primary'));dialog.append(actions);showTemplateDialog(dialog,input)}
function cancelRequestTemplateEdit(){if(busy)return;requestTemplateDraft=null;openRequestTemplateViewer()}
function openRequestTemplateEditor(){if(busy||!requestTemplate||requestTemplateLoading||requestTemplateDraft)return;const {dialog,input}=createTemplateDialog({title:'请求模板',labelText:'请求代码',text:requestTemplate.text,maxChars:requestTemplate.maxChars,code:true,onClose:closeRequestTemplateEditor,existingDialog:requestTemplateDialog});requestTemplateDialog=dialog;requestTemplateDraft={input,original:requestTemplate.text,revision:requestTemplate.revision};const actions=el('div','modal-actions');append(actions,btn('恢复默认',()=>saveRequestTemplate('reset'),'text-btn'),btn('取消',cancelRequestTemplateEdit),btn('保存',()=>saveRequestTemplate('save'),'primary'));dialog.append(actions);showTemplateDialog(dialog,input)}
async function saveRequestTemplate(action){if(busy||!requestTemplateDraft)return;if(action==='reset'&&!confirm('恢复默认模板并保存？未保存的修改将被替换。'))return;const draft=requestTemplateDraft,text=draft.input.value;if(action==='save'&&(!text.trim()||text.length>requestTemplate.maxChars)){notify('请填写有效的请求代码',true);return}lock(true);draft.input.disabled=true;try{const saved=validateRequestTemplate(await api('/api/ai/request-template',{method:'PUT',body:JSON.stringify({revision:draft.revision,action,...(action==='save'?{text}:{})})}));const verified=validateRequestTemplate(await api('/api/ai/request-template',{cache:'no-store'}));if(verified.hash!==saved.hash||verified.text!==saved.text)throw Error('模板已提交，但读回结果发生变化，请重新读取核实');const workspace=await api('/api/state',{cache:'no-store'});if(!workspace.state||workspace.revision===undefined||workspace.revision!==verified.revision)throw Error('模板已提交，但资料库已变化，请重新读取核实');requestTemplate=verified;state=workspace.state;revision=workspace.revision;requestTemplateDraft=null;lock(false);openRequestTemplateViewer();renderRequestTemplate();render();await loadAnalysisTemplate();notify(action==='reset'?'已恢复默认模板':'请求模板已保存')}catch(error){notify(error.message,true)}finally{draft.input.disabled=false;lock(false)}}
if(window.addEventListener)window.addEventListener('beforeunload',event=>{if((templateDraft&&templateDraft.input.value!==templateDraft.original)||(requestTemplateDraft&&requestTemplateDraft.input.value!==requestTemplateDraft.original)){event.preventDefault();event.returnValue=''}});

window.loadAIProviders=()=>Promise.all([loadProviderList(),loadRequestTemplate(),loadAnalysisTemplate()]);
function providerDraftRules(){if(!$('#providerEditor')?.open)return;const secure=providerConfig?.secureStorage===true;const changed=Boolean(providerDraft)&&providerBase($('#providerBaseUrl').value)!==providerBase(providerDraft.baseUrl);const needsKey=!providerDraft?.hasKey||changed;const key=$('#providerKey');key.required=needsKey;disableControl(key,!secure);disableControl($('#saveProvider'),!secure);$('#providerSecurityNotice').hidden=secure;$('#providerSecurityNotice').textContent='密钥存储未连接';$('#providerKeyHint').textContent='';$('#providerKeyHint').hidden=!$('#providerKeyHint').textContent;key.placeholder=providerDraft?.hasKey&&!changed?'已配置':'API Key'}
function applyProviderPreset(value){const preset=providerPresets[value]||providerPresets.custom;$('#providerName').value=preset.name;$('#providerBaseUrl').value=preset.baseUrl;$('#providerModel').value=preset.model;$('#providerKey').value='';providerDraftRules()}
function openProviderEditor(provider=null){if(busy||providerLoading||!providerConfig)return;providerDraft=provider?{...provider}:null;$('#providerTitle').textContent=provider?'编辑 AI 服务':'添加 AI 服务';$('#providerFormError').hidden=true;$('#providerKey').value='';if(provider){$('#providerName').value=provider.name;$('#providerBaseUrl').value=provider.baseUrl;$('#providerModel').value=provider.model;$('#providerPreset').value=Object.entries(providerPresets).find(([name,p])=>name!=='custom'&&providerBase(p.baseUrl)===providerBase(provider.baseUrl))?.[0]||'custom'}else{$('#providerPreset').value='openai';applyProviderPreset('openai')}$('#providerEditor').showModal();providerDraftRules();$('#providerName').focus()}
function clearProviderDraft(){if($('#providerKey'))$('#providerKey').value='';providerDraft=null;$('#providerFormError').hidden=true}
async function saveProviderConfig(event){event.preventDefault();if(busy)return;const error=$('#providerFormError');error.hidden=true;try{if(!providerConfig?.secureStorage)throw Error('安全密钥存储尚未配置，当前无法保存 API Key');const name=$('#providerName').value.trim(),baseUrl=providerBase($('#providerBaseUrl').value),model=$('#providerModel').value.trim(),apiKey=$('#providerKey').value.trim();if(!name||!model)throw Error('请填写显示名称和模型 ID');if(!baseUrl)throw Error('请输入有效的 HTTPS API 基础地址，不要包含账号、密码、查询参数或片段');if(/\/chat\/completions$/i.test(baseUrl))throw Error('请填写 API 基础地址，不要包含 /chat/completions');if((!providerDraft?.hasKey||baseUrl!==providerBase(providerDraft.baseUrl))&&!apiKey)throw Error('添加服务或更改 API 地址时，必须填写新的 API Key');const payload={...(providerDraft?{id:providerDraft.id}:{}),name,baseUrl,model,protocol:'openai',...(apiKey?{apiKey}:{})};lock(true);await api('/api/providers',{method:'POST',body:JSON.stringify(payload)});$('#providerKey').value='';$('#providerEditor').close();clearProviderDraft();await loadProviderList();if(providerConfig)providerMessage('配置已保存')}catch(e){notify(e.message,true)}finally{lock(false);providerDraftRules()}}
async function activateProvider(provider){if(busy||!providerConfig?.secureStorage||!provider.hasKey)return;lock(true);try{await api('/api/providers/activate',{method:'POST',body:JSON.stringify({id:provider.id})});await loadProviderList();if(providerConfig?.providers.some(p=>p.id===provider.id&&p.active))providerMessage(`已切换为 ${provider.name} · ${provider.model}`);else if(providerConfig)providerMessage('切换请求已提交，但未能核实当前服务，请刷新查看。',true)}catch(e){providerMessage(e.message,true)}finally{lock(false)}}
function confirmAIAction(title,content,action){if(aiConfirmation)return Promise.resolve(false);const dialog=$('#aiConfirm');if(!dialog){notify('确认对话框暂不可用，请刷新后重试',true);return Promise.resolve(false)}$('#aiConfirmTitle').textContent=title;$('#aiConfirmContent').replaceChildren(...content);$('#acceptAIConfirm').textContent=action;dialog.showModal();$('#cancelAIConfirm').focus();return new Promise(resolve=>{aiConfirmation=resolve})}
function finishAIConfirmation(confirmed){const resolve=aiConfirmation;aiConfirmation=null;$('#aiConfirm').close();resolve?.(confirmed)}
function providerConsentDetails(provider){const metadata=el('dl','ai-consent-metadata');[['服务',provider.name],['目标地址',provider.baseUrl],['模型',provider.model]].forEach(([label,value])=>append(metadata,el('dt','',label),el('dd','',value)));return metadata}
async function diagnoseProviderNetwork(provider){
 if(busy||sessionUser?.role!=='owner')return;
 lock(true);notify('正在检查公网 DNS…');renderProviderPanel();
 try{
  const result=await api('/api/providers/diagnose',{method:'POST',body:JSON.stringify({id:provider.id})});
  if(result.version!==1||!Array.isArray(result.attempts)||result.attempts.length>4)throw Error('网络诊断响应无效');
  const reasons={request_setup:'请求初始化失败',fetch:'网络请求异常',http:'HTTP 错误',json:'响应不是有效 JSON',schema:'DNS 响应结构无效',dns_status:'DNS 返回错误',nxdomain:'域名不存在',unsafe_address:'非公网地址，已拒绝',timeout:'请求超时',public_address:'公网地址通过',no_address:'此地址族没有记录'};
  const lines=result.attempts.map(a=>`${a.resolver==='cloudflare'?'Cloudflare':a.resolver==='google'?'Google':'未知解析器'} ${a.family==='A'?'A':a.family==='AAAA'?'AAAA':'?'}：${reasons[a.reason]||'未知结果'}${Number.isInteger(a.httpStatus)?' / HTTP '+a.httpStatus:''}${Number.isInteger(a.dnsStatus)?' / DNS '+a.dnsStatus:''}${['Error','TypeError','SyntaxError','TimeoutError','AbortError','RangeError','Other'].includes(a.exception)?' / '+a.exception:''}`);
  notify((result.ok?'DNS 验证通过，尚未验证模型连接。':'DNS 验证未通过。')+' '+lines.join('；'),!result.ok);
 }catch(e){notify(e.message,true)}finally{renderProviderPanel();lock(false)}
}
async function testProvider(provider){if(busy||!providerConfig?.secureStorage||!provider.hasKey)return;const confirmed=await confirmAIAction('测试服务连接',[el('p','','将向下列服务发送固定测试文本：'),el('p','ai-test-text','Reply with OK.'),providerConsentDetails(provider),el('p','notice-box',`测试最多请求 ${new URL(provider.baseUrl).origin==='https://api.deepseek.com'?64:16} 个输出 token。${new URL(provider.baseUrl).origin==='https://api.deepseek.com'?'本次连接测试关闭思考模式。':''}`)],'确认并测试');if(!confirmed||busy)return;lock(true);notify('正在测试连接…');renderProviderPanel();try{await api('/api/providers/test',{method:'POST',body:JSON.stringify({id:provider.id,confirmed:true,...providerSnapshot(provider)})});notify('连接成功')}catch(e){notify(e.message,true)}finally{renderProviderPanel();lock(false)}}
function renderAIContent(parent,ai){
 const r=ai.review,keys=[['question','研究问题'],['method','方法'],['conclusions','核心发现'],['contribution','贡献'],['limitations','简评']];
 const validReading=r?.reading&&['值得精读','按需阅读','无法判断'].includes(r.reading.verdict)&&typeof r.reading.reason==='string'&&r.reading.reason.trim()&&r.reading.reason.length<=3000;
 const valid=r?.schemaVersion===1&&keys.every(([k])=>typeof r[k]==='string'&&r[k].trim()&&r[k].length<=3000)&&(r.reading===undefined||validReading);
 if(valid){for(const [key,label]of keys){const group=el('div','ai-review-section');append(group,el('h3','',label),el('p','ai-result',r[key]));parent.append(group)}if(validReading){const reading=el('div','ai-review-section');append(reading,el('h3','','精读建议 · '+r.reading.verdict),el('p','ai-result',r.reading.reason));parent.append(reading)}}
 else parent.append(el('p','ai-result',typeof ai.result==='string'?ai.result:JSON.stringify(ai.result??'',null,2)));
}
const aiMetadataLabels=[['title','标题'],['authors','作者'],['date','发表日期'],['type','类型'],['doi','DOI'],['url','原文链接'],['abstract','摘要']];
function appendAIMetadata(parent,input){for(const [key,label]of aiMetadataLabels)append(parent,el('h3','',label),el('p','',input[key]||'（未填写）'))}
function aiAttachmentScope(a){if(a.mode==='pdf_text')return `PDF 提取文字${Number.isInteger(a.pages)?' · '+a.pages+' 页':''}${Number.isInteger(a.textChars)?' · '+a.textChars+' 字符':''}`;if(a.mode==='text')return `文本内容${Number.isInteger(a.textChars)?' · '+a.textChars+' 字符':''}`;if(a.mode==='image')return '原始图片内容（视觉输入）';return '历史记录未注明读取方式'}
function appendAIAttachments(parent,attachments,provenance=false){for(const a of attachments){const group=el('div','ai-review-section');append(group,el('h3','',a.name||'附件'),el('p','',`${a.mime||'类型未记录'} · ${Number.isSafeInteger(a.size)?a.size+' bytes':'大小未记录'}\n${aiAttachmentScope(a)}${provenance?'\n提取版本：'+(a.extractionVersion||'未记录')+'\nSHA-256：'+(a.sha256||'未记录'):''}`));parent.append(group)}}
function validateAIPreparation(prepared,item,expectedRevision,provider){if(!prepared?.requestProvider||!provider||['id','baseUrl','model'].some(key=>typeof prepared.requestProvider[key]!=='string'||prepared.requestProvider[key]!==provider[key]))throw Error('AI 服务已变化，请重新准备并确认');if(!prepared||typeof prepared.requestPreview!=='string'||!prepared.requestPreview||typeof prepared.requestTemplateHash!=='string'||!prepared.requestTemplateHash||!prepared.requestLimits||!Number.isInteger(prepared.requestLimits.maxTokens)||prepared.requestLimits.maxTokens<1||typeof prepared.requestLimits.model!=='string'||!prepared.requestLimits.model||typeof prepared.requestLimits.thinking!=='string'||typeof prepared.promptPreview!=='string'||typeof prepared.templateHash!=='string'||!prepared.templateHash||!prepared.fixedRules||!['system','schema','transport','dataScope'].every(key=>typeof prepared.fixedRules[key]==='string')||prepared.revision!==expectedRevision||typeof prepared.inputFingerprint!=='string'||!prepared.inputFingerprint||!prepared.metadata||!aiMetadataLabels.every(([key])=>typeof prepared.metadata[key]==='string')||!Array.isArray(prepared.attachments)||typeof prepared.abstractTruncated!=='boolean')throw Error('资料准备响应不完整，请刷新后重试');const ids=prepared.attachments.map(a=>a?.id);if(new Set(ids).size!==ids.length||JSON.stringify([...ids].sort())!==JSON.stringify((item.attachments||[]).map(a=>a.id).sort())||prepared.attachments.some(a=>typeof a.id!=='string'||typeof a.name!=='string'||typeof a.mime!=='string'||!Number.isSafeInteger(a.size)||a.size<0||!['pdf_text','text','image'].includes(a.mode)||typeof a.extractionVersion!=='string'||typeof a.sha256!=='string'||!a.sha256))throw Error('附件准备响应不完整，未发送资料；请刷新后重试');return prepared}
function renderItemAI(parent,item){const section=block(parent,'AI 解析');const ai=item.ai||{};if(ai.status==='stale')section.append(el('span','pill','需更新'));if(unsavedAIResults.has(item.id)){const recovery=el('div','ai-unsaved-reminder notice-box');append(recovery,el('p','hint','有一次解析结果未保存。'),btn('查看未保存的解析',()=>showUnsavedAI(item.id),'outline'));section.append(recovery)}if(ai.result!==undefined&&ai.result!==null&&ai.result!==''){renderAIContent(section,ai)}
 if(item.aiHistory?.length){const history=el('details','ai-provenance');history.append(el('summary','',`历史解析（${item.aiHistory.length}）`));for(const h of item.aiHistory){const version=el('details','ai-history-version');version.append(el('summary','',formatAITime(h.ai.at||h.capturedAt)));renderAIContent(version,h.ai);history.append(version)}section.append(history)}
 const actions=el('div','ai-item-actions');append(actions,btn(ai.result?'重新解析':'AI 解析',()=>runItemAI(item.id),'outline'),btn('管理 AI 服务',()=>window.openSettingsPanel?.('ai'),'text-btn'));section.append(actions)}
function formatAITime(value){if(!value)return'未记录';const date=new Date(value);return Number.isNaN(date.getTime())?String(value):date.toLocaleString('zh-CN',{hour12:false})}
async function runItemAI(itemId){
 if(libraryDrafts.get(itemId)?.dirty){notify('请先保存当前修改，再解析条目。',true);return}
 if(busy||aiConfirmation||!state)return;const item=state.items.find(x=>x.id===itemId);if(!item)return;
 const previewRevision=revision;lock(true);let provider,prepared;
 try{providerConfig=await readProviderConfig();if(!providerConfig.secureStorage)throw Error('安全密钥存储尚未配置。请先到「设置 → AI 服务」完成配置。');provider=providerConfig.providers.find(p=>p.active);if(!provider?.hasKey)throw Error('尚未启用可用的 AI 服务。请先到「设置 → AI 服务」添加并启用一个服务。');prepared=validateAIPreparation(await api('/api/ai/prepare',{method:'POST',body:JSON.stringify({itemId,expectedRevision:previewRevision})}),item,previewRevision,provider)}catch(e){notify(e.message,true);return}finally{lock(false)}
 const preview=el('details','ai-input-preview');preview.append(el('summary','','查看将发送的条目属性'));appendAIMetadata(preview,prepared.metadata);if(prepared.abstractTruncated)preview.append(el('p','hint','摘要仅发送以上前 20,000 个字符'));
 const prompt=el('details','ai-input-preview');append(prompt,el('summary','','查看实际发送的提示词'),el('pre','ai-prompt-text',prepared.promptPreview));appendFixedAIRules(prompt,prepared.fixedRules);
 const requestCode=el('details','ai-input-preview');append(requestCode,el('summary','','查看实际提交的代码'),el('pre','ai-prompt-text',prepared.requestPreview));
 const attachments=el('div','ai-attachment-consent');if(prepared.attachments.length){attachments.append(el('h3','',`本次发送 ${prepared.attachments.length} 个附件${prepared.attachments.some(a=>a.mode==='image')?'（含 '+prepared.attachments.filter(a=>a.mode==='image').length+' 张图片）':''}`));appendAIAttachments(attachments,prepared.attachments)}
 const confirmed=await confirmAIAction(item.ai?.result?'重新解析这条资料？':'解析这条资料？',[el('p','','将发送标题、作者、发表日期、类型、DOI、原文链接和摘要'+(!prepared.attachments.length?'。':'，以及下列附件内容。')),providerConsentDetails({...provider,model:prepared.requestLimits.model}),requestCode,preview,prompt,attachments,el('p','notice-box','最多请求 '+prepared.requestLimits.maxTokens.toLocaleString('en-US')+' 个输出 token。'+(prepared.requestLimits.thinking==='enabled'?'本次开启思考模式。':prepared.requestLimits.thinking==='disabled'?'本次关闭思考模式。':'思考模式使用服务商默认值。'))],'确认并解析');
 if(!confirmed||busy)return;if(sessionExpired||revision!==previewRevision){notify('资料或登录状态已变化，请重新准备并确认解析',true);return}lock(true);notify('正在进行 AI 解析，请稍候…');
 try{const data=await api('/api/ai',{method:'POST',body:JSON.stringify({itemId,confirmed:true,expectedRevision:prepared.revision,expectedInputFingerprint:prepared.inputFingerprint,expectedTemplateHash:prepared.templateHash,expectedRequestTemplateHash:prepared.requestTemplateHash,expectedAttachmentIds:prepared.attachments.map(a=>a.id),...providerSnapshot(prepared.requestProvider)})});if(!data.state||data.revision===undefined||(!data.unsavedAI&&!data.state.items?.find(x=>x.id===itemId)?.ai?.result))throw Error('AI 解析响应不完整，请刷新');state=data.state;revision=data.revision;if(data.unsavedAI){unsavedAIResults.set(itemId,{ai:data.unsavedAI,warning:data.warning||'解析结果未保存，请复制结果。'});render();showUnsavedAI(itemId);notify('解析结果未保存，请在弹窗中复制。',true)}else{render();notify('AI 解析已保存')}}catch(e){notify(e.message,true)}finally{lock(false)}}
function showUnsavedAI(itemId){const pending=unsavedAIResults.get(itemId);if(!pending)return;const ai=pending.ai;$('#aiUnsavedWarning').textContent=pending.warning;$('#aiUnsavedResult').value=typeof ai.result==='string'?ai.result:JSON.stringify(ai.result??'',null,2);$('#aiUnsavedMeta').textContent=`来源：${ai.source||'标题、作者与摘要'} · 服务：${typeof ai.provider==='string'?ai.provider:ai.provider?.name||'未记录'} · 模型：${ai.model||'未记录'} · 时间：${formatAITime(ai.at)}`;if(!$('#aiUnsaved').open)$('#aiUnsaved').showModal()}
function initProviderUI(){if(!$('#providerForm'))return;$('#closeAIUnsaved').onclick=$('#dismissAIUnsaved').onclick=()=>$('#aiUnsaved').close();$('#selectAIUnsaved').onclick=()=>{$('#aiUnsavedResult').focus();$('#aiUnsavedResult').select()};$('#addProvider').onclick=()=>openProviderEditor();disableControl($('#addProvider'),true);$('#providerForm').onsubmit=saveProviderConfig;$('#providerPreset').onchange=e=>applyProviderPreset(e.target.value);$('#providerBaseUrl').oninput=providerDraftRules;$('#providerBaseUrl').onchange=()=>{$('#providerKey').value='';providerDraftRules()};$('#closeProvider').onclick=$('#cancelProvider').onclick=()=>{if(!busy){$('#providerKey').value='';$('#providerEditor').close();clearProviderDraft()}};$('#providerEditor').addEventListener('cancel',e=>{if(busy)e.preventDefault();else clearProviderDraft()});$('#providerEditor').addEventListener('close',clearProviderDraft);$('#acceptAIConfirm').onclick=()=>finishAIConfirmation(true);$('#cancelAIConfirm').onclick=$('#closeAIConfirm').onclick=()=>finishAIConfirmation(false);$('#aiConfirm').addEventListener('cancel',()=>finishAIConfirmation(false));$('#aiConfirm').addEventListener('close',()=>{if(aiConfirmation)finishAIConfirmation(false)})}
initProviderUI();

function clearPendingInvite(){try{sessionStorage.removeItem('zhiyu-pending-invite-v1')}catch{}try{const url=new URL(location.href),fragment=new URLSearchParams(url.hash.slice(1));if(fragment.has('invite')||url.searchParams.has('invite')){fragment.delete('invite');url.searchParams.delete('invite');url.hash=fragment.toString();history.replaceState(null,'',url.pathname+url.search+url.hash)}}catch{}}
const signOut=$('#signOut');if(signOut)signOut.addEventListener('click',async e=>{e.preventDefault();if(busy){notify('请等待当前操作结束后再退出',true);return}if((document.querySelector('dialog[open]')||canvasHasUnsavedDrafts())&&!confirm('退出后未保存的内容会丢失。确定退出？'))return;closeAttachmentPreview();lock(true);try{await api('/api/auth/sign-out',{method:'POST',body:JSON.stringify({})},true);canvasDrafts.clear();canvasEdgeDrafts.clear();clearPendingInvite();clearWebReader();window.top.location.href=signOut.href}catch(error){notify(error.message||'退出未完成，请重试',true)}finally{lock(false)}});

let invitationBusy=false,invitationRequest=0;
function invitationMessage(text,error=false){const node=$('#invitationMessage');if(node)node.hidden=true;if(text)notify(text,error)}
function invitationLock(value){invitationBusy=value;const dialog=$('#invitations');dialog?.setAttribute('aria-busy',String(value));document.querySelectorAll('#invitations button,#invitations input').forEach(node=>{node.disabled=value});if($('#createInvitation'))$('#createInvitation').textContent=value?'请稍候…':'创建邀请链接'}
function hideInvitationLink(){const field=$('#invitationUrl');if(field)field.value='';if($('#invitationResult'))$('#invitationResult').hidden=true}
function invitationStatus(invitation){if(invitation.revokedAt||invitation.status==='revoked')return'已撤销';if(invitation.usedAt||invitation.redeemedAt||invitation.status==='used'||invitation.status==='redeemed')return'已使用';const expires=new Date(invitation.expiresAt).getTime();if(invitation.status==='expired'||(Number.isFinite(expires)&&expires<=Date.now()))return'已过期';return'待接受'}
function renderInvitations(invitations){const list=$('#invitationList');list.replaceChildren();if(!invitations.length){list.append(el('p','invitation-list-empty','暂无邀请'));return}invitations.forEach(invitation=>{const row=el('div','invitation-record'),info=el('div','invitation-record-info'),status=invitationStatus(invitation);append(info,el('div','invitation-record-email',invitation.email),el('p','hint',status+' · '+formatAITime(invitation.expiresAt)+' 到期'));row.append(info);if(status==='待接受')row.append(btn('撤销',()=>revokeInvitation(invitation),'outline'));list.append(row)})}
async function loadInvitations(){if(invitationBusy||sessionUser?.role!=='owner')return;const request=++invitationRequest;invitationLock(true);try{const data=await api('/api/invitations');if(request!==invitationRequest)return;if(!Array.isArray(data.invitations))throw Error('无法读取邀请记录，请重试');renderInvitations(data.invitations)}catch(error){if(request===invitationRequest)invitationMessage(error.message,true)}finally{if(request===invitationRequest)invitationLock(false)}}
function openInvitations(){if(busy||sessionUser?.role!=='owner')return;$('#accountMenu').hidden=true;$('#accountButton').setAttribute('aria-expanded','false');$('#settings').close();invitationMessage('');hideInvitationLink();$('#invitationForm').reset();$('#invitations').showModal();loadInvitations()}
async function createInvitation(event){event.preventDefault();if(busy||invitationBusy||sessionUser?.role!=='owner')return;if(!$('#invitationForm').reportValidity())return;const email=$('#invitationEmail').value.trim();if(!$('#invitationConfirm').checked)return;invitationMessage('');hideInvitationLink();invitationLock(true);let created=false;try{const data=await api('/api/invitations',{method:'POST',body:JSON.stringify({email,confirmed:true})});const url=new URL(data.url,location.origin);if(url.origin!==location.origin||url.protocol!==location.protocol||!new URLSearchParams(url.hash.slice(1)).get('invite'))throw Error('邀请链接格式异常，请刷新记录。');$('#invitationUrl').value=url.href;$('#invitationExpiry').textContent='有效期至 '+formatAITime(data.expiresAt);$('#invitationResult').hidden=false;$('#invitationConfirm').checked=false;invitationMessage('邀请链接已创建');created=true}catch(error){invitationMessage(error.message,true)}finally{invitationLock(false)}if(created)await loadInvitations()}
async function revokeInvitation(invitation){if(busy||invitationBusy||sessionUser?.role!=='owner')return;if(!confirm('撤销发送给 '+invitation.email+' 的邀请？该链接将无法再使用。'))return;invitationMessage('');invitationLock(true);let revoked=false;try{await api('/api/invitations/revoke',{method:'POST',body:JSON.stringify({id:invitation.id})});hideInvitationLink();invitationMessage('邀请已撤销');revoked=true}catch(error){invitationMessage(error.message,true)}finally{invitationLock(false)}if(revoked)await loadInvitations()}
function initInvitations(){if(!$('#invitationForm'))return;$('#openInvitations').onclick=$('#settingsInvitations').onclick=openInvitations;$('#invitationForm').onsubmit=createInvitation;$('#refreshInvitations').onclick=()=>{invitationMessage('');loadInvitations()};$('#closeInvitations').onclick=()=>{if(!invitationBusy)$('#invitations').close()};$('#invitations').addEventListener('cancel',event=>{if(invitationBusy)event.preventDefault()});$('#invitations').addEventListener('close',()=>{hideInvitationLink();$('#invitationForm').reset();invitationMessage('')});$('#dismissInvitation').onclick=hideInvitationLink;$('#invitationEmail').oninput=()=>{$('#invitationConfirm').checked=false};$('#copyInvitation').onclick=async()=>{const input=$('#invitationUrl');if(!input.value)return;try{await navigator.clipboard.writeText(input.value);invitationMessage('邀请链接已复制')}catch{input.focus();input.select();invitationMessage('请复制已选中的邀请链接')}}}
initInvitations();
let accountLoginMethods=null,accountMethodsLoading=false,accountMethodsRequest=0,accountLinkDraft=null,accountLinkBusy=false;
function accountMethodsMessage(message,error=false){const node=$('#loginMethodsMessage');if(node)node.hidden=true;if(message)notify(message,error)}
function clearAccountLinkPasswords(){for(const id of ['accountLinkPassword','accountLinkRepeat']){const node=$('#'+id);if(node)node.value=''}if($('#accountLinkConfirm'))$('#accountLinkConfirm').checked=false}
function clearAccountLinkDraft(){clearAccountLinkPasswords();accountLinkDraft=null;for(const id of ['accountLinkEmail','accountLinkCandidateEmail']){const node=$('#'+id);if(node){node.value='';node.textContent=''}}if($('#accountLinkError'))$('#accountLinkError').hidden=true}
function renderAccountLoginMethods(){
 const area=$('#loginMethodsContent');if(!area)return;area.replaceChildren();disableControl($('#refreshLoginMethods'),accountMethodsLoading||accountLinkBusy);
 if(accountMethodsLoading){area.append(el('p','hint','正在读取登录方式…'));return}
 if(!accountLoginMethods)return;
 const linked=new Set(accountLoginMethods.methods.map(method=>method.provider));
 for(const provider of ['chatgpt','password']){
  const method=accountLoginMethods.methods.find(item=>item.provider===provider),row=el('div','account-login-method'),info=el('div');
  append(info,el('span','',provider==='password'?'邮箱和密码':'ChatGPT'));if(method?.email)info.append(el('p','hint',method.email));
  append(row,info,el('span','pill',method?'已关联':'未关联'));area.append(row);
 }
 const actions=el('div','account-login-actions');
 if(accountLoginMethods.currentMethod==='chatgpt'&&!linked.has('password'))actions.append(btn('添加邮箱和密码',()=>openAccountLink('password'),'outline'));
 if(accountLoginMethods.currentMethod==='password'&&!linked.has('chatgpt')){
  if(accountLoginMethods.chatgptCandidate)actions.append(btn('关联 ChatGPT',()=>openAccountLink('chatgpt'),'outline'));
  else{const signIn=el('a','outline','关联 ChatGPT');signIn.id='linkChatgptSignIn';signIn.href=accountLoginMethods.chatgptSignInPath;signIn.target='_top';signIn.onclick=event=>{if(busy||accountLinkBusy||sessionExpired)event.preventDefault()};actions.append(signIn)}
 }
 if(actions.children.length)area.append(actions);
}
async function loadAccountLoginMethods(){
 if(!$('#loginMethodsContent')||!sessionUser||sessionExpired||accountLinkBusy)return false;
 const request=++accountMethodsRequest;accountMethodsLoading=true;accountLoginMethods=null;accountMethodsMessage('');renderAccountLoginMethods();
 try{
  const data=await api('/api/account/login-methods',{cache:'no-store'});
  if(request!==accountMethodsRequest)return false;
  if(!Array.isArray(data.methods)||!data.methods.every(method=>['chatgpt','password'].includes(method.provider)&&typeof method.email==='string')||!['chatgpt','password'].includes(data.currentMethod)||typeof data.email!=='string'||!data.email||typeof data.passwordAccountExists!=='boolean'||data.chatgptSignInPath!=='/signin-with-chatgpt?return_to=%2F%23link-chatgpt'||(data.chatgptCandidate!==null&&(!data.chatgptCandidate||typeof data.chatgptCandidate.subject!=='string'||!data.chatgptCandidate.subject||typeof data.chatgptCandidate.email!=='string'||!data.chatgptCandidate.email)))throw Error('登录方式响应不完整，请刷新后重试');
  accountLoginMethods=data;return true;
 }catch(error){if(request===accountMethodsRequest)accountMethodsMessage(error.message,true);return false}
 finally{if(request===accountMethodsRequest){accountMethodsLoading=false;renderAccountLoginMethods()}}
}
function openAccountLink(provider){
 if(!['password','chatgpt'].includes(provider)||busy||accountLinkBusy||accountMethodsLoading||sessionExpired||!accountLoginMethods||!sessionUser||accountLoginMethods.methods.some(method=>method.provider===provider))return;
 const data=accountLoginMethods;if(provider==='password'&&data.currentMethod!=='chatgpt'||provider==='chatgpt'&&(data.currentMethod!=='password'||!data.chatgptCandidate))return;
 clearAccountLinkDraft();accountLinkDraft={provider,memberId:sessionUser.id,email:data.email,passwordAccountExists:data.passwordAccountExists,chatgptCandidate:provider==='chatgpt'?{...data.chatgptCandidate}:null};
 const passwordLink=provider==='password',newPassword=passwordLink&&!data.passwordAccountExists;
 $('#accountLinkTitle').textContent=passwordLink?'添加邮箱和密码':'关联 ChatGPT';
 $('#accountLinkEmail').value=data.email;
 $('#accountLinkIntro').textContent=passwordLink?(newPassword?'为当前账户设置密码，以后可使用此邮箱和密码登录。':'此邮箱已有密码账户。请输入该账户的现有密码。'):'请核对待关联的 ChatGPT 账户，并输入当前邮箱账户的密码验证身份。';
 $('#accountLinkPasswordLabel').textContent=newPassword?'设置密码':passwordLink?'现有密码':'当前邮箱账户的密码';
 $('#accountLinkPasswordHint').textContent=newPassword?'使用 12–128 个字符。':'密码只用于此次身份验证。';
 $('#accountLinkPassword').minLength=newPassword?12:1;$('#accountLinkPassword').autocomplete=newPassword?'new-password':'current-password';
 $('#accountLinkRepeatField').hidden=!passwordLink;$('#accountLinkRepeat').required=passwordLink;$('#accountLinkRepeat').minLength=newPassword?12:1;$('#accountLinkRepeat').autocomplete=newPassword?'new-password':'current-password';
 $('#accountLinkCandidate').hidden=passwordLink;$('#accountLinkCandidateEmail').textContent=passwordLink?'':data.chatgptCandidate.email;
 $('#accountLinkConfirmText').textContent=passwordLink?'我确认启用此邮箱和密码登录':'我确认将上方 ChatGPT 账户关联到当前账户';
 $('#submitAccountLink').textContent=passwordLink?'确认启用':'确认关联';$('#accountLink').showModal();$('#accountLinkPassword').focus();
}
function accountLinkLock(value){accountLinkBusy=value;lock(value);$('#accountLink')?.setAttribute('aria-busy',String(value));document.querySelectorAll('#accountLink input,#accountLink button').forEach(node=>node.disabled=value);disableControl($('#refreshLoginMethods'),value||accountMethodsLoading)}
async function submitAccountLink(event){
 event.preventDefault();if(busy||accountLinkBusy)return;
 const draft=accountLinkDraft;if(!draft){clearAccountLinkPasswords();return}
 const errorNode=$('#accountLinkError');errorNode.hidden=true;let submitted=false,saved=false;
 try{
  if(sessionExpired||!sessionUser||sessionUser.id!==draft.memberId)throw Error('当前账户已变化，请重新登录后再关联');
  const password=$('#accountLinkPassword').value,repeat=$('#accountLinkRepeat').value;
  if(!password||password.length>128||(draft.provider==='password'&&!draft.passwordAccountExists&&password.length<12))throw Error(draft.provider==='password'&&!draft.passwordAccountExists?'密码需为 12–128 个字符':'请输入有效的现有密码');
  if(draft.provider==='password'&&password!==repeat)throw Error('两次输入的密码不一致，请重新填写');
  if(!$('#accountLinkConfirm').checked)throw Error('请先确认关联后的登录方式和资料库');
  const payload={password,confirmed:true,...(draft.provider==='chatgpt'?{expectedChatgptId:draft.chatgptCandidate.subject}:{})};
  clearAccountLinkPasswords();accountLinkLock(true);submitted=true;
  await api('/api/account/link-'+draft.provider,{method:'POST',body:JSON.stringify(payload)});saved=true;
  await checkSession();
  $('#accountLink').close();clearAccountLinkDraft();
 }catch(error){const prefix=saved?'关联已提交，请刷新确认。':'';notify(prefix+(prefix?' ':'')+error.message,true)}
 finally{clearAccountLinkPasswords();if(submitted)accountLinkLock(false)}
 if(saved&&!sessionExpired&&!accountLinkDraft){const verified=await loadAccountLoginMethods();if(verified&&accountLoginMethods.methods.some(method=>method.provider===draft.provider))accountMethodsMessage('登录方式已关联，可访问当前同一份资料库');else accountMethodsMessage('关联已提交，请刷新查看。',true)}
}
async function handleAccountLinkReturn(){
 if(typeof location==='undefined'||location.hash!=='#link-chatgpt'||!sessionUser||sessionExpired||!window.openSettingsPanel)return;
 window.openSettingsPanel('account');try{history.replaceState(null,'',location.pathname+location.search)}catch{}
 if(await loadAccountLoginMethods()){if(accountLoginMethods.currentMethod==='password'&&accountLoginMethods.chatgptCandidate&&!accountLoginMethods.methods.some(method=>method.provider==='chatgpt'))openAccountLink('chatgpt');else if(accountLoginMethods.methods.some(method=>method.provider==='chatgpt'))accountMethodsMessage('ChatGPT 登录方式已关联')}
}
function initAccountLinking(){
 if(!$('#accountLinkForm'))return;
 $('#accountLinkForm').onsubmit=submitAccountLink;
 $('#closeAccountLink').onclick=$('#cancelAccountLink').onclick=()=>{if(!accountLinkBusy){clearAccountLinkDraft();$('#accountLink').close()}};
 $('#accountLink').addEventListener('cancel',event=>{if(accountLinkBusy)event.preventDefault();else clearAccountLinkDraft()});
 $('#accountLink').addEventListener('close',clearAccountLinkDraft);
 $('#accountLinkPassword').oninput=$('#accountLinkRepeat').oninput=()=>{$('#accountLinkConfirm').checked=false};
 $('#refreshLoginMethods').onclick=()=>{if(!busy)loadAccountLoginMethods()};
 document.querySelector('[data-setting="account"]')?.addEventListener('click',()=>loadAccountLoginMethods());
 $('#openSettings')?.addEventListener('click',()=>loadAccountLoginMethods());
 document.addEventListener('DOMContentLoaded',()=>{if(!busy&&!accountLinkBusy)return handleAccountLinkReturn()});
 window.addEventListener?.('hashchange',()=>{if(!busy&&!accountLinkBusy)handleAccountLinkReturn()});
}
initAccountLinking();

let discoveryData=null,discoverySelection=new Set(),discoveryQuery='',discoverySource='',discoveryType='',discoveryJournal='',discoveryFrom='',discoveryUntil='',discoveryLoad=0;
function selectDiscoverySource(id){discoverySource=id;discoverySelection.clear();discoveryQuery='';discoveryType='';discoveryJournal='';discoveryFrom='';discoveryUntil=''}
function discoveryDuplicate(candidate){return Boolean(candidate.doi&&state.items.some(item=>doiKey(item.doi)===doiKey(candidate.doi)))}
function candidateImportable(candidate){const policy=candidate.typePolicy;return !discoveryDuplicate(candidate)&&(policy!=='article_review'||(candidate.typeConfirmation?.source==='user'&&['article','review'].includes(candidate.typeConfirmation.type)))}
function discoveryHighlightTerms(candidate){const sub=state?.subscriptions.find(x=>x.id===candidate.subscriptionId);return discoveryQuery.trim()?oneSearchPhrase(discoveryQuery):evidenceSearchTerms(sub?.query)}
function discoveryMatches(candidate){return (!discoverySource||candidate.subscriptionId===discoverySource)&&(!discoveryType||candidate.type===discoveryType)&&(!discoveryJournal||candidate.journal===discoveryJournal)&&(!discoveryFrom||(candidate.date&&candidate.date>=discoveryFrom))&&(!discoveryUntil||(candidate.date&&candidate.date<=discoveryUntil))&&(!discoveryQuery||[candidate.title,candidate.authors,candidate.abstract,candidate.doi,candidate.journal].join(' ').toLowerCase().includes(discoveryQuery.toLowerCase()))}
function setReviewDisabled(button,disabled){button.dataset.uiDisabled=String(disabled);button.disabled=busy||disabled}
function mountDiscovery(parent){const panel=el('section','panel discovery-panel');panel.id='discoveryPanel';panel.setAttribute('aria-label','检索结果待审核');parent.append(panel);panel.append(el('h2','','待审核'),el('p','','正在读取候选文献…'));loadDiscovery(panel)}
async function loadDiscovery(panel=$('#discoveryPanel')){if(!panel)return;const request=++discoveryLoad;discoverySelection.clear();try{const data=await api('/api/discovery',{cache:'no-store'});if(request!==discoveryLoad||panel!==$('#discoveryPanel'))return;if(!Array.isArray(data.candidates)||data.revision===undefined)throw Error('待审核数据不完整，请重试');discoveryData=data;renderDiscovery(panel)}catch(error){if(request!==discoveryLoad||panel!==$('#discoveryPanel'))return;panel.replaceChildren(el('h2','','待审核'),el('p','','读取失败'),btn('重试',()=>loadDiscovery(panel)));notify(error.message,true)}}
function renderDiscovery(panel=$('#discoveryPanel')){
 if(!panel||!discoveryData)return;panel.replaceChildren();const candidates=discoveryData.candidates,header=el('div','review-heading');append(header,el('h2','','待审核'),btn('刷新',()=>loadDiscovery(panel),'text-btn'));panel.append(header);
 const filters=el('div','toolbar review-filters'),search=el('input');search.type='search';search.placeholder='标题、作者、摘要或 DOI';search.setAttribute('aria-label','筛选待审核文献');search.value=discoveryQuery;
 const source=el('select');source.setAttribute('aria-label','筛选检索配置');source.add(new Option('全部检索配置',''));for(const sub of state.subscriptions)source.add(new Option(sub.name,sub.id));source.value=discoverySource;
 const type=el('select');type.setAttribute('aria-label','筛选文献类型');type.add(new Option('全部类型',''));[...new Set(candidates.map(c=>c.type).filter(Boolean))].sort().forEach(value=>type.add(new Option(value,value)));type.value=discoveryType;
 const journal=el('select');journal.setAttribute('aria-label','筛选期刊');journal.add(new Option('全部期刊',''));[...new Set(candidates.map(c=>c.journal).filter(Boolean))].sort().forEach(value=>journal.add(new Option(value,value)));journal.value=discoveryJournal;
 const from=el('input'),until=el('input');from.type=until.type='date';from.setAttribute('aria-label','筛选起始日期');until.setAttribute('aria-label','筛选结束日期');from.value=discoveryFrom;until.value=discoveryUntil;
 const results=el('div','review-results'),actions=el('div','review-actions'),count=el('span'),importButton=btn('导入所选',()=>importDiscovery(),'primary');importButton.id='importDiscovery';const dismissButton=btn('移除所选候选',dismissDiscovery,'outline');dismissButton.id='dismissDiscovery';const enrichButton=btn('核实所选',enrichDiscovery);enrichButton.id='enrichDiscovery';enrichButton.title='一次最多核实 5 条';
 const updateSelection=()=>{const needsType=candidates.some(c=>discoverySelection.has(c.id)&&!candidateImportable(c));count.textContent=`已选 ${discoverySelection.size} 条${needsType?' · 请在详情中确认文献类型':''}`;setReviewDisabled(importButton,!discoverySelection.size||candidates.some(c=>discoverySelection.has(c.id)&&!candidateImportable(c)));setReviewDisabled(dismissButton,!discoverySelection.size);setReviewDisabled(enrichButton,!discoverySelection.size||discoverySelection.size>5)};
 function draw(){results.replaceChildren();const visible=candidates.filter(discoveryMatches);results.append(el('p','',`${visible.length} 条候选文献`));if(!visible.length)results.append(el('p','','暂无匹配结果'));visible.forEach(candidate=>{const terms=discoveryHighlightTerms(candidate);const row=el('article','review-candidate'),heading=el('label','review-choice'),check=el('input');check.type='checkbox';check.checked=discoverySelection.has(candidate.id);check.disabled=discoveryDuplicate(candidate);check.setAttribute('aria-label','选择 '+candidate.title);check.onchange=()=>{if(check.checked){if(discoverySelection.size>=100){check.checked=false;notify('一次最多导入 100 条，请分批审核',true);return}discoverySelection.add(candidate.id)}else discoverySelection.delete(candidate.id);updateSelection()};append(heading,check,hitEl('strong','',candidate.title,terms));row.append(heading,hitEl('p','review-metadata',[candidate.journal||'期刊未提供',candidate.date||'日期未提供',candidate.type||'类型未提供'].join(' · '),terms),hitEl('p','review-authors',candidate.authors||'作者未提供',terms));const remaining=hiddenSearchTerms(terms,candidate.title,candidate.authors,candidate.journal),hit=searchHitSnippet(remaining,candidate.title,candidate.abstract,candidate.doi);if(hit)row.append(hitEl('p','search-hit-context',hit,remaining));const foot=el('div','review-card-footer');append(foot,discoveryDuplicate(candidate)?el('span','pill','已在资料库'):null,btn('查看',()=>openCandidateDetail(candidate),'text-btn'));row.append(foot);results.append(row)});updateSelection()}
 const change=(node,apply,event='onchange')=>{node[event]=()=>{apply(node.value);discoverySelection.clear();draw()}};change(search,value=>discoveryQuery=value,'oninput');change(source,value=>discoverySource=value);change(type,value=>discoveryType=value);change(journal,value=>discoveryJournal=value);change(from,value=>discoveryFrom=value);change(until,value=>discoveryUntil=value);append(filters,search,source,journal,type,from,until);append(actions,count,enrichButton,dismissButton,importButton);append(panel,filters,actions,results);draw();
}
let candidateDetailDialog=null;
function openCandidateDetail(candidate){
 if(candidateDetailDialog)candidateDetailDialog.remove();const dialog=el('dialog','candidate-detail-dialog');candidateDetailDialog=dialog;dialog.id='candidateDetail';dialog.setAttribute('aria-label','文献详情');const head=el('div','modal-head');append(head,el('h2','','文献详情'),btn('×',()=>dialog.close(),'icon-button'));const terms=discoveryHighlightTerms(candidate);dialog.append(head,hitEl('h2','candidate-title',candidate.title,terms));const block=(title,text)=>{dialog.append(el('h3','',title),hitEl('p','',text||'未提供',terms))};block('作者',candidate.authors);block('期刊与日期',[candidate.journal,candidate.date,candidate.type].filter(Boolean).join(' · '));block('摘要',candidate.abstract);const typeActions=el('div','panel-actions');typeActions.hidden=candidate.typePolicy!=='article_review'||candidate.typeConfirmation?.source==='user';append(typeActions,btn('依据原文确认为研究论文',()=>confirmCandidateType(candidate,'article')),btn('依据原文确认为综述',()=>confirmCandidateType(candidate,'review')));dialog.append(typeActions);if(candidate.doi)dialog.append(link('原文 ↗','https://doi.org/'+candidate.doi));else if(candidate.url)dialog.append(link('原文 ↗',candidate.url));document.body.append(dialog);dialog.showModal();
}
async function confirmCandidateType(candidate,type){if(busy||!discoveryData)return;const name=type==='review'?'综述':'研究论文',warning=['excluded','conflict'].includes(candidate.evidence?.status)?'索引记录存在排除或冲突信息。':'';if(!confirm(`${warning}确认「${candidate.title}」属于${name}？`))return;lock(true);try{const result=await api('/api/discovery/confirm-type',{method:'POST',body:JSON.stringify({revision:discoveryData.revision,candidateIds:[candidate.id],type,confirmed:true})});if(!result.state||result.revision===undefined)throw Error('确认响应不完整，请刷新核实');state=result.state;revision=result.revision;candidateDetailDialog?.close();discoverySelection.clear();render();notify('已记录人工确认')}catch(error){notify(error.message,true);await loadDiscovery()}finally{lock(false)}}
async function enrichDiscovery(){if(busy||!discoveryData)return;const candidateIds=discoveryData.candidates.filter(c=>discoverySelection.has(c.id)&&discoveryMatches(c)).map(c=>c.id);if(!candidateIds.length)return;if(candidateIds.length>5){notify('一次最多核实 5 条',true);return}lock(true);try{const result=await api('/api/discovery/enrich',{method:'POST',body:JSON.stringify({revision:discoveryData.revision,candidateIds})});if(!result.state||result.revision===undefined)throw Error('核实响应不完整，请刷新核实');state=result.state;revision=result.revision;discoverySelection.clear();render();notify('核实记录已更新')}catch(error){notify(error.message,true);await loadDiscovery()}finally{lock(false)}}
async function importDiscovery(){if(busy||!discoveryData||!discoverySelection.size)return;const chosen=discoveryData.candidates.filter(c=>discoverySelection.has(c.id)&&discoveryMatches(c));if(chosen.some(c=>!candidateImportable(c))){notify('请先依据原文确认所选文献类型',true);return}const candidateIds=chosen.map(c=>c.id);if(!candidateIds.length)return;const previewRevision=discoveryData.revision;lock(true);try{const result=await api('/api/discovery/import',{method:'POST',body:JSON.stringify({revision:previewRevision,candidateIds})});if(!result.state||result.revision===undefined)throw Error('导入响应不完整，请刷新核实');state=result.state;revision=result.revision;queueImportedOriginals(chosen);discoverySelection.clear();render();notify(`已导入 ${result.result?.added??candidateIds.length} 条所选文献${result.result?.skipped?'，跳过 '+result.result.skipped+' 条重复记录':''}`)}catch(error){notify(error.message,true);await loadDiscovery()}finally{lock(false)}}
async function dismissDiscovery(){if(busy||!discoveryData||!discoverySelection.size)return;const candidateIds=discoveryData.candidates.filter(c=>discoverySelection.has(c.id)&&discoveryMatches(c)).map(c=>c.id);if(!candidateIds.length||!confirm(`确认从待审核中永久移除这 ${candidateIds.length} 条候选文献？`))return;const previewRevision=discoveryData.revision;lock(true);try{const result=await api('/api/discovery/dismiss',{method:'POST',body:JSON.stringify({revision:previewRevision,candidateIds})});if(!result.state||result.revision===undefined)throw Error('移除响应不完整，请刷新核实');state=result.state;revision=result.revision;discoverySelection.clear();render();notify(`已移除 ${result.result?.dismissed??candidateIds.length} 条候选文献`)}catch(error){notify(error.message,true);await loadDiscovery()}finally{lock(false)}}




window.addEventListener?.('beforeunload',e=>{if(noteDraft?.dirty||noteDraft?.error){e.preventDefault();e.returnValue=''}});
window.addEventListener?.('pagehide',()=>{canvasDispose?.();clearAccountLinkPasswords();clearWebReader();closeMacFilePicker()});
window.addEventListener?.('focus',()=>{if(state&&view==='web'){const status=$('#webPopupStatus');if(status)status.textContent=webWindowStatus()}});
if(window.addEventListener)window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});

window.addEventListener?.('beforeunload',event=>{if([...libraryDrafts.values()].some(d=>d.dirty)||canvasHasUnsavedDrafts()){event.preventDefault();event.returnValue=''}});

document.addEventListener('pointerdown',event=>{canvasKeyFocus=Boolean(event.target?.closest?.('.canvas-viewport'))},true);
document.addEventListener('keydown',event=>{
 if(!['library','map'].includes(view)||busy||sessionExpired)return;
 if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
 const active=document.activeElement, tag=active?.tagName;
 if(/^(INPUT|TEXTAREA|SELECT)$/.test(tag||'')||active?.isContentEditable||document.querySelector('dialog[open]'))return;
 const key=event.key.toLowerCase();
 if((key==='c'||key==='x')&&String(window.getSelection?.()||'').trim())return;
 if(key==='c'&&view==='library'){if(copyLibrarySelection(false))event.preventDefault()}
 else if(key==='x'&&view==='library'){if(copyLibrarySelection(true))event.preventDefault()}
 else if(key==='v'&&view==='library'){event.preventDefault();void pasteLibraryClipboard()}
 else if(key==='z'&&!event.shiftKey){event.preventDefault();void undoLibraryChange()}
 else if(key==='z'&&event.shiftKey){event.preventDefault();void redoLibraryChange()}
});

async function bootCanvasApplication(){let unavailable=false;try{projectModel=await import('./research-projects.e7cb68cd56bfe7ec.mjs')}catch{}try{canvasShapeModel=await import('./canvas-shapes.6c176a3588074814.mjs')}catch{unavailable=true}try{canvasGeometryModel=await import('./canvas-geometry.9ccea3988e156ca9.mjs')}catch{}await init();if(unavailable)notify('图形组件未加载，请刷新重试',true)}
void bootCanvasApplication();
