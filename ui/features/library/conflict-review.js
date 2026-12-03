import {renderConflictReview,disposeConflictReview} from './ConflictReview.jsx';
const labels={title:'标题',authors:'作者',journal:'期刊',date:'日期',doi:'DOI',url:'网址',version:'版本',type:'条目类型',abstract:'摘要',note:'笔记',tags:'标签',collectionIds:'收藏集',links:'关联'};
const serialize=value=>JSON.stringify(value??'');
export function createConflictReview(host,draft,container) {
  let disposed=false,accepted=false;
  const id=draft.item.id,owner=host.session.user?.id,epoch=host.session.epoch,generation=draft.generation;
  const current=host.workspace.data.items.find(item=>item.id===id),remote=host.clone(current||null),local=host.clone(draft.item),keys=[...draft.changed];
  const alive=()=>!disposed&&!accepted&&container.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.selected===id&&host.libraryDrafts.get(id)===draft&&draft.review;
  const ready=()=>{
    if(!alive()||host.workspace.busy||!remote)return false;
    if(generation!==draft.generation||serialize(remote)!==serialize(host.workspace.data.items.find(item=>item.id===id))||serialize(local)!==serialize(draft.item)||serialize(keys)!==serialize([...draft.changed])) {
      draft.error='内容已变化，请重新核对后选择';host.libraryDraftStatus(id);return false;
    }
    return true;
  };
  const onLocal=()=>{
    if(!ready())return;
    accepted=true;draft.base=host.clone(remote);draft.error='';draft.review=false;
    const saving=host.saveLibraryDraft(id,draft);host.renderLibraryResults();return saving;
  };
  const onCloud=()=>{if(!ready())return;accepted=true;host.libraryDrafts.delete(id);host.renderLibraryResults()};
  renderConflictReview(container,{missing:!remote,rows:keys.map(key=>({key,label:labels[key]||key,remote:serialize(remote?.[key]),local:serialize(local[key])})),onLocal,onCloud});
  return {dispose(){disposed=true;disposeConflictReview(container)}};
}
