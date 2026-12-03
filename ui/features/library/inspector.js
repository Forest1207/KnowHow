import {createConflictReview} from './conflict-review.js';
import {disposeDraftStatus} from './DraftStatus.jsx';
import {createInspectorFields} from './InspectorFields.jsx';
// Explicit runtime ports keep this component independently testable.
export function createInspectorController(runtime){
let fields=null,saveStatus=null,conflictReview=null;
function disposeLibraryInspector(){fields?.dispose();fields=null;disposeDraftStatus(saveStatus);saveStatus=null;conflictReview?.dispose();conflictReview=null}
function libraryInspector(parent,original){
 disposeLibraryInspector();
 parent.append(runtime.el('h2','library-record-heading',original.title||'未命名条目'));const draft=runtime.libraryDraft(original),item=draft.item;fields=createInspectorFields(runtime,draft);const status=runtime.el('div','library-save-state');status.id='librarySaveState';status.dataset.itemId=item.id;status.hidden=true;saveStatus=status;parent.append(status);if(draft.review){const review=runtime.el('section','library-conflict');parent.append(review);conflictReview=createConflictReview(runtime,draft,review)}runtime.libraryDraftStatus(item.id);
 function section(name,open=true){const s=runtime.el('details','library-info-section');s.open=open;s.append(runtime.el('summary','',name));parent.append(s);return s}
 const info=section('信息');fields.type(info);for(const[key,label]of[['title','标题'],['authors','作者'],['journal','期刊'],['date','日期'],['doi','DOI'],['url','网址'],['version','版本']])fields.field(info,key,label,key==='title');
 const source=item.doi?'https://doi.org/'+item.doi:item.url;if(runtime.safeURL(source))info.append(runtime.link('原文 ↗',source));const infoMetrics=runtime.el('div','library-info-metrics');info.append(infoMetrics);void runtime.loadItemMetrics(item,infoMetrics);fields.field(section('摘要'),'abstract','摘要',true);fields.field(section('笔记'),'note','笔记',true);
 fields.field(section('标签'),'tags','标签');
 fields.collections(section('收藏集',false));
 const attachments=section('附件');attachments.id='libraryAttachmentSection';if(!draft.isNew)attachments.append(runtime.oaControl(original));for(const a of item.attachments||[]){const row=runtime.el('div','attachment'),download=runtime.el('a','',a.name||a.filename||'附件');download.href=a.kind==='link'?a.url:'/api/attachments/'+encodeURIComponent(a.id);if(a.kind==='link'){download.target='_blank';download.rel='noopener noreferrer';runtime.routeToBrowser(download,a.url)}else download.download=a.name||a.filename||'';row.append(download);if(a.kind!=='link'&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(a.name||a.filename||''))row.append(runtime.btn('预览',()=>runtime.previewAttachment(a),'text-btn'));if(a.kind!=='link'&&/\.pdf$/i.test(a.name||a.filename||''))row.append(runtime.btn('检索文献信息',()=>runtime.identifyAttachment(item,a),'text-btn'));attachments.append(row)}attachments.append(runtime.btn('添加附件',()=>runtime.openMacFilePicker(item),'outline'));if(runtime.workspace.data.items.some(x=>x.id===item.id)){const upload=runtime.el('input');upload.id='libraryFileUpload';upload.type='file';upload.hidden=true;upload.setAttribute('aria-label','上传附件');upload.onchange=async()=>{if(draft.dirty&&!await runtime.saveLibraryDraft(item.id,draft))return;await runtime.uploadAttachment(item.id,upload.files[0]);runtime.renderLibraryResults()};attachments.append(upload)}else{const upload=runtime.el('input');upload.type='file';upload.hidden=true;upload.disabled=true;upload.dataset.uiDisabled='true';upload.id='libraryDraftUpload';upload.setAttribute('aria-label','上传附件');upload.onchange=async()=>{if(draft.dirty&&!await runtime.saveLibraryDraft(item.id,draft))return;await runtime.uploadAttachment(item.id,upload.files[0]);runtime.renderLibraryResults()};attachments.append(upload)}
 const related=section('关联',false);let readLinks;const changed=()=>{runtime.updateLibraryDraft(item.id,'links',readLinks(),draft);runtime.saveLibraryDraft(item.id,draft)};readLinks=runtime.itemLinkFields(item.links||[],related,changed);
 parent.append(runtime.referencesSection(item));
 runtime.renderReadingContent(section('阅读',false),item);if(item.ai?.status&&item.ai.status!=='not_connected'){const analysis=section('AI 解析',false);runtime.renderItemAI(analysis,item)}else if(runtime.workspace.data.items.some(x=>x.id===item.id))runtime.renderItemAI(section('AI 解析',false),item);
 if(item.versions?.length){const versions=section('历史版本',false);item.versions.forEach(v=>versions.append(runtime.el('p','hint',typeof v==='string'?v:JSON.stringify(v))))}
 if(!runtime.workspace.data.items.some(x=>x.id===item.id)&&!item.title&&!item.authors&&!item.note&&!item.abstract)parent.append(runtime.btn('丢弃空白草稿',()=>{runtime.libraryDrafts.delete(item.id);runtime.route.selected=null;runtime.renderLibraryResults()},'text-btn'));
}
return {libraryInspector,disposeLibraryInspector};
}
