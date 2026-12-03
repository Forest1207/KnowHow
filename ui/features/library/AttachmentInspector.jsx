import {Fragment,useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
const fileName=file=>file.name||file.filename||'附件';
export const attachmentDisplayTitle=file=>fileName(file).replace(/\.(pdf|png|jpe?g|md|markdown|txt)$/i,'')||fileName(file);
const dateText=value=>{const date=value&&new Date(value);return date&&Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{hour12:false}):'未提供'};
function Metadata({rows,className='metadata'}){return <dl className={className}>{rows.map(([label,value])=><Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>}
function AttachmentInformation({file,actions,movable}){
 const thumb=useRef(null),pages=useRef(null),link=useRef(null),linked=file.kind==='link',name=fileName(file),pdf=!linked&&/\.pdf$/i.test(name);
 useLayoutEffect(()=>{if(thumb.current)actions.mountThumbnail(thumb.current,pages.current);if(link.current){const node=link.current;actions.bindLink(node,file.url);return ()=>{node.onclick=null}}},[actions,file]);
 if(linked)return <><p className="library-attachment-url">{file.url}</p>{actions.safeURL(file.url)&&<a ref={link} className="text-btn" href={file.url} target="_blank" rel="noopener noreferrer">打开网页</a>}</>;
 const facts=[['大小',Number.isFinite(file.size)?Math.ceil(file.size/1024)+' KB':null],['类型',file.mime||file.type],['上传日期',file.createdAt?dateText(file.createdAt):null]].filter(([,value])=>value);
 return <><div ref={thumb} className="library-file-thumbnail" aria-label="文件首页预览"/>
  <dl className="metadata library-attachment-metadata"><dt>标题</dt><dd>{attachmentDisplayTitle(file)}</dd><dt>文件名</dt><dd>{name}</dd>{pdf&&<><dt>页数</dt><dd ref={pages}>读取中…</dd></>}<dt>修改日期</dt><dd>{dateText(file.updatedAt)}</dd><dt>已索引</dt><dd>未建立全文索引</dd></dl>
  <div className="library-attachment-actions"><button type="button" className="text-btn" onClick={actions.preview}>预览</button>{pdf&&<button type="button" className="text-btn" onClick={actions.identify}>检索文献信息</button>}{movable&&<button type="button" className="text-btn" onClick={actions.move}>移动…</button>}<button type="button" className="text-btn" onClick={actions.remove}>删除附件…</button><a className="text-btn" href={'/api/attachments/'+encodeURIComponent(file.id)} download={name} onClick={actions.download}>下载</a></div>
  <details className="library-file-facts"><summary>文件详情</summary><Metadata rows={facts}/></details>
 </>;
}
function GroupValues({group}){return group.values.length?group.values.map((value,index)=><p key={index} className="library-section-value">{value}</p>):<p className="hint">所属条目暂无{group.target}</p>}
export function createAttachmentInspectorController(runtime){
 let active=null;
 function dispose(){if(!active)return;const old=active;active=null;for(const root of old.roots)unmountReact(root)}
 function libraryAttachmentInspector(parent,item,file){
  dispose();
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch,scope={roots:[]};active=scope;
  const latest=()=>{
   if(active!==scope||!parent.isConnected||runtime.session.expired||runtime.session.user?.id!==owner||runtime.session.epoch!==epoch||runtime.route.view!=='library'||runtime.route.selected!==item.id||runtime.selectedAttachment!==file.id)return null;
   const record=runtime.workspace.data?.items.find(entry=>entry.id===item.id&&!entry.deletedAt),attachment=record?.attachments?.find(entry=>entry.id===file.id);
   return attachment?{item:record,file:attachment}:null;
  };
  const invoke=callback=>(...args)=>{const current=latest();if(current)return callback(current,...args)};
  function mount(parent,element,tag='div'){const root=runtime.el(tag,'library-attachment-component');parent.append(root);scope.roots.push(root);mountReact(root,element);return root}
  function section(label,open=false,cls=''){const node=runtime.el('details','library-info-section '+cls);node.open=open;node.append(runtime.el('summary','',label));parent.append(node);return node}
  parent.dataset.attachment='true';mount(parent,<h2 className="library-record-heading">{attachmentDisplayTitle(file)}</h2>);
  const actions={
   safeURL:runtime.safeURL,
   preview:invoke(({file})=>runtime.previewAttachment(file)),identify:invoke(({item,file})=>runtime.identifyAttachment(item,file)),move:invoke(({item,file})=>runtime.chooseAttachmentParent(item,file)),remove:invoke(({item,file})=>runtime.deleteLibraryAttachment(item,file)),
   download:event=>{if(!latest())event.preventDefault()},
   mountThumbnail:(host,pages)=>{if(latest())void runtime.mountLibraryAttachment(host,file,pages,()=>Boolean(latest()))},
   bindLink:(node,url)=>{runtime.routeToBrowser(node,url);const navigate=node.onclick;node.onclick=event=>{if(!latest()){event.preventDefault();return}return navigate?.call(node,event)}}
  };
  mount(section('附件信息',true,'library-attachment-information'),<AttachmentInformation file={file} actions={actions} movable={runtime.workspace.data.items.some(entry=>!entry.deletedAt&&entry.id!==item.id)}/>);
  const groups=[
   {label:'文库和分类',values:(item.collectionIds||[]).map(id=>runtime.workspace.data.collections.find(entry=>entry.id===id)?.name).filter(Boolean),target:'收藏集'},
   {label:(item.tags||[]).length+' 个标签',values:item.tags||[],target:'标签',field:'tags'},
   {label:(item.links||[]).length+' 个相关',values:(item.links||[]).map(relation=>runtime.workspace.data.topics.find(entry=>entry.id===relation.topic)?.title).filter(Boolean),target:'关联'}
  ];
  for(const group of groups){const detail=section(group.label),summary=detail.firstElementChild;summary.title=group.target==='关联'?'所属条目的研究项目关联':'所属条目的'+group.target;
   mount(summary,<button type="button" className="library-section-add" aria-label={'编辑所属条目的'+group.target} title={'编辑所属条目的'+group.target} onClick={event=>{event.preventDefault();event.stopPropagation();invoke(({item})=>runtime.openAttachmentParentSection(item,group.target,group.field))()}}>＋</button>,'span');
   mount(detail,<GroupValues group={group}/>);
  }
  parent.append(runtime.referencesSection(item,{open:true}));
  mount(parent,<button type="button" className="text-btn library-parent-return" onClick={invoke(()=>{runtime.selectedAttachment=null;runtime.renderLibraryResults()})}>‹ {item.title}</button>);
 }
 return {libraryAttachmentInspector,dispose};
}
