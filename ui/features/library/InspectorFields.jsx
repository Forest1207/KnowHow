import {useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';

function TextField({name,label,value,multiline,fullWidth,draft,actions}) {
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const node=ref.current;let composing=false,saveAfterComposition=false;
    const input=()=>{if(actions.current(node))actions.update(name,node.value)};
    const start=()=>{if(actions.current(node)){composing=true;draft.composing=true}};
    const end=()=>{
      if(!actions.current(node))return;
      composing=false;draft.composing=false;input();
      if(saveAfterComposition){saveAfterComposition=false;actions.save()}
    };
    const blur=()=>{if(!actions.current(node))return;if(composing)saveAfterComposition=true;else actions.save()};
    node.addEventListener('input',input);node.addEventListener('compositionstart',start);node.addEventListener('compositionend',end);node.addEventListener('blur',blur);
    return ()=>{
      node.removeEventListener('input',input);node.removeEventListener('compositionstart',start);node.removeEventListener('compositionend',end);node.removeEventListener('blur',blur);
      if(composing)draft.composing=false;
    };
  },[actions,draft,name]);
  const Control=multiline?'textarea':'input';
  return <>{!fullWidth&&label}<Control ref={ref} id={'libraryField-'+name} aria-label={label} defaultValue={value}/></>;
}
function TypeField({value,options,actions}) {
  return <>条目类型<select aria-label="条目类型" defaultValue={value} onChange={event=>{
    if(actions.current(event.currentTarget)){actions.update('type',event.currentTarget.value);actions.save()}
  }}>{options.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></>;
}
function CollectionFields({options,draft,actions}) {
  return <>{options.map(collection=><label className="check" key={collection.id}>
    <input type="checkbox" defaultChecked={(draft.item.collectionIds||[]).includes(collection.id)} onChange={event=>{
      if(!actions.current(event.currentTarget)||!actions.collectionExists(collection.id))return;
      const ids=new Set(draft.item.collectionIds||[]);event.currentTarget.checked?ids.add(collection.id):ids.delete(collection.id);
      actions.update('collectionIds',[...ids]);actions.save();
    }}/><span>{collection.name}</span>
  </label>)}</>;
}
export function createInspectorFields(host,draft) {
  let disposed=false;const containers=[];
  const actions={
    current:node=>!disposed&&node.isConnected&&!host.session.expired&&host.session.user?.id===draft.owner&&host.session.epoch===draft.epoch&&host.libraryDrafts.get(draft.item.id)===draft,
    update:(key,value)=>host.updateLibraryDraft(draft.item.id,key,key==='tags'?value.split(/[,，]/).map(tag=>tag.trim()).filter(Boolean):value,draft),
    collectionExists:id=>host.workspace.data?.collections.some(collection=>collection.id===id),
    save:()=>host.saveLibraryDraft(draft.item.id,draft)
  };
  function mount(container,element) {
    containers.push(container);
    // The existing inspector rail and new-draft focus read the fields synchronously.
    flushSync(()=>mountReact(container,element));
  }
  function field(parent,name,label,multiline=false) {
    const fullWidth=['abstract','note','tags'].includes(name),container=host.el('label','library-property'+(fullWidth?' library-property-full':''));
    parent.append(container);
    const item=draft.item,value=name==='tags'?(item.tags||[]).join(', '):name==='abstract'&&item.provenance?.source==='wechat'?host.notePlain(item.note||item.abstract).slice(0,300):item[name]||'';
    mount(container,<TextField {...{name,label,value,multiline,fullWidth,draft,actions}}/>);
    return container.querySelector('input,textarea');
  }
  function type(parent) {
    const item=draft.item,options=host.libraryItemTypes.map(pair=>[...pair]);
    if(!options.some(([key])=>key===item.type))options.unshift([item.type||'文献',host.itemDisplayType(item)]);
    const container=host.el('label','library-property');parent.append(container);
    mount(container,<TypeField value={item.type||'文献'} {...{options,actions}}/>);
  }
  function collections(parent) {
    const container=host.el('div','library-collection-options');container.setAttribute('role','group');container.setAttribute('aria-label','所属收藏集');parent.append(container);
    mount(container,<CollectionFields options={host.workspace.data.collections} {...{draft,actions}}/>);
  }
  function dispose(){disposed=true;for(const container of containers)unmountReact(container);containers.length=0}
  return {field,type,collections,dispose};
}
