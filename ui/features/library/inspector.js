import {renderVersionHistory,disposeVersionHistory} from './ReadingContent.jsx';
import {createAttachmentList} from './attachment-list.js';
import {createConflictReview} from './conflict-review.js';
import {disposeDraftStatus} from './DraftStatus.jsx';
import {createInspectorFields} from './InspectorFields.jsx';
// Explicit runtime ports keep this component independently testable.
export function createInspectorController(runtime){
let fields=null,saveStatus=null,conflictReview=null,attachmentList=null,readLinks=null,metricsHost=null,disposeAI=null,oaBox=null,readingView=null,versionHost=null,heading=null;
function disposeLibraryInspector(){readingView?.dispose();readingView=null;disposeVersionHistory(versionHost);versionHost=null;heading=null;if(oaBox)runtime.disposeOriginalAccess(oaBox);oaBox=null;disposeAI?.();disposeAI=null;fields?.dispose();fields=null;disposeDraftStatus(saveStatus);saveStatus=null;conflictReview?.dispose();conflictReview=null;attachmentList?.dispose();attachmentList=null;readLinks?.dispose();readLinks=null;runtime.disposeItemMetrics(metricsHost);metricsHost=null}
function libraryInspector(parent,original){
 disposeLibraryInspector();
 heading=runtime.el('h2','library-record-heading',original.title||'未命名条目');parent.append(heading);const draft=runtime.libraryDraft(original),item=draft.item;fields=createInspectorFields(runtime,draft);const status=runtime.el('div','library-save-state');status.id='librarySaveState';status.dataset.itemId=item.id;status.hidden=true;saveStatus=status;parent.append(status);if(draft.review){const review=runtime.el('section','library-conflict');parent.append(review);conflictReview=createConflictReview(runtime,draft,review)}runtime.libraryDraftStatus(item.id);
 function section(name,open=true){const s=runtime.el('details','library-info-section');s.open=open;s.append(runtime.el('summary','',name));parent.append(s);return s}
 const info=section('信息');fields.type(info);for(const[key,label]of[['title','标题'],['authors','作者'],['journal','期刊'],['date','日期'],['doi','DOI'],['url','网址'],['version','版本']])fields.field(info,key,label,key==='title');
 const source=item.doi?'https://doi.org/'+item.doi:item.url;if(runtime.safeURL(source))info.append(runtime.link('原文 ↗',source));const infoMetrics=runtime.el('div','library-info-metrics');metricsHost=infoMetrics;info.append(infoMetrics);void runtime.loadItemMetrics(item,infoMetrics);fields.field(section('摘要'),'abstract','摘要',true);fields.field(section('笔记'),'note','笔记',true);
 fields.field(section('标签'),'tags','标签');
 fields.collections(section('收藏集',false));
 const attachments=section('附件');attachments.id='libraryAttachmentSection';if(!draft.isNew){oaBox=runtime.oaControl(original);attachments.append(oaBox)}const attachmentRows=runtime.el('div','library-attachment-list');attachments.append(attachmentRows);attachmentList=createAttachmentList(runtime,draft,attachmentRows);
 const related=section('关联',false);const changed=()=>{runtime.updateLibraryDraft(item.id,'links',readLinks(),draft);runtime.saveLibraryDraft(item.id,draft)};readLinks=runtime.itemLinkFields(item.links||[],related,changed);
 parent.append(runtime.referencesSection(item));
 readingView=runtime.renderReadingContent(section('阅读',false),item);if(item.ai?.status&&item.ai.status!=='not_connected'){const analysis=section('AI 解析',false);disposeAI=runtime.renderItemAI(analysis,item)}else if(runtime.workspace.data.items.some(x=>x.id===item.id))disposeAI=runtime.renderItemAI(section('AI 解析',false),item);
 if(item.versions?.length){const versions=section('历史版本',false);versionHost=runtime.el('div');versions.append(versionHost);renderVersionHistory(versionHost,item.versions)}
 if(!runtime.workspace.data.items.some(x=>x.id===item.id)&&!item.title&&!item.authors&&!item.note&&!item.abstract)parent.append(runtime.btn('丢弃空白草稿',()=>{runtime.libraryDrafts.delete(item.id);runtime.route.selected=null;runtime.renderLibraryResults()},'text-btn'));
}
function refreshInspectorMetrics(item){if(!item)return;if(metricsHost?.isConnected)void runtime.loadItemMetrics(item,metricsHost);const visible=runtime.libraryDrafts.get(item.id)?.item||item;readingView?.update(visible);if(heading?.isConnected)heading.textContent=visible.title||'未命名条目'}
return {libraryInspector,disposeLibraryInspector,refreshInspectorMetrics};
}
