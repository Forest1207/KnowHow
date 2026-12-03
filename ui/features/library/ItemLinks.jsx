import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
import {normalizeItemLinks} from './item-links.mjs';
function LinkRow({entry,topics,actions}) {
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const node=ref.current;let composing=false,pending=false;
    const input=()=>actions.update(entry.key,'note',node.value);
    const change=()=>{if(composing)pending=true;else actions.publish()};
    const start=()=>{composing=true};const end=()=>{composing=false;input();if(pending){pending=false;actions.publish()}};
    node.addEventListener('input',input);node.addEventListener('change',change);node.addEventListener('compositionstart',start);node.addEventListener('compositionend',end);
    return ()=>{node.removeEventListener('input',input);node.removeEventListener('change',change);node.removeEventListener('compositionstart',start);node.removeEventListener('compositionend',end)};
  },[actions,entry.key]);
  return <div className="item-link-row" data-link-key={entry.key}>
    <select aria-label="关联研究项目" defaultValue={entry.value.topic} onChange={event=>{actions.update(entry.key,'topic',event.currentTarget.value);actions.publish()}}>
      {topics.map(topic=><option key={topic.id} value={topic.id}>{topic.title}</option>)}
      {entry.value.topic&&!topics.some(topic=>topic.id===entry.value.topic)&&<option value={entry.value.topic}>已移除的研究项目</option>}
    </select>
    <select aria-label="关联类型" defaultValue={entry.value.relation} onChange={event=>{actions.update(entry.key,'relation',event.currentTarget.value);actions.publish()}}>{['补充','挑战','迁移','前置'].map(value=><option key={value}>{value}</option>)}</select>
    <textarea ref={ref} aria-label="关联依据" placeholder="依据（选填）" maxLength={1000} rows={2} defaultValue={entry.value.note}/>
    <button type="button" className="text-btn" onClick={()=>actions.remove(entry.key)}>移除关联</button>
  </div>;
}
function ItemLinks({rows,topics,error,focus,actions}) {
  const ref=useRef(null),addRef=useRef(null);
  useLayoutEffect(()=>{if(focus!==null){if(focus.key===null)addRef.current?.focus();else ref.current.querySelector(`[data-link-key="${focus.key}"] select`)?.focus()}},[focus]);
  return <><h3>研究项目关联</h3><div ref={ref}>{rows.map(entry=><LinkRow key={entry.key} {...{entry,topics,actions}}/>)}</div>
    {error&&<p className="hint" role="alert">{error}</p>}
    <button ref={addRef} type="button" className="text-btn" disabled={!topics.length} data-ui-disabled={String(!topics.length)} onClick={actions.add}>＋ 添加关联</button>
  </>;
}
export function createItemLinkFields(host,links,target,onChange) {
  const section=host.el('section','wide item-links');section.setAttribute('aria-label','研究项目关联');(target||host.$('#fields')).append(section);
  const owner=host.session.user?.id,epoch=host.session.epoch;let serial=0,error='',disposed=false,focus=null;
  const make=value=>({key:serial++,value:{...value,topic:value.topic||host.workspace.data.topics[0]?.id||'',relation:value.relation||'补充',note:value.note||''}});
  let rows=links.map(make);
  const dialog=section.closest('dialog');let connected=section.isConnected;
  const observer=new section.ownerDocument.defaultView.MutationObserver(records=>{
    if(records.some(record=>Array.from(record.addedNodes).some(node=>node===section||node.contains(section))))connected=true;
    if(section.isConnected)connected=true;else if(connected)read.dispose();
  });
  observer.observe(section.ownerDocument.body,{childList:true,subtree:true});
  const closed=()=>{if(!dialog.open)read.dispose()};dialog?.addEventListener('close',closed);
  const current=()=>!disposed&&section.isConnected&&(!dialog||dialog.open)&&!host.session.expired&&owner===host.session.user?.id&&epoch===host.session.epoch;
  const read=()=>{if(!current())throw Error('编辑上下文已变化，请重新打开');return normalizeItemLinks(rows.map(row=>row.value),host.workspace.data.topics)};
  function render(){mountReact(section,<ItemLinks {...{rows,error,focus,actions}} topics={host.workspace.data.topics}/>)}
  function publish(){if(!current())return;try{read();error='';onChange?.()}catch(failure){error=failure.message}if(current())render()}
  const actions={publish,
    update:(key,field,value)=>{if(current()){const row=rows.find(row=>row.key===key);if(row)row.value[field]=value}},
    add:()=>{if(!current()||!host.workspace.data.topics.length)return;const row=make({});rows.push(row);focus={key:row.key};publish()},
    remove:key=>{if(!current())return;const index=rows.findIndex(row=>row.key===key);if(index<0)return;rows=rows.filter(row=>row.key!==key);focus={key:rows[Math.min(index,rows.length-1)]?.key??null};publish()}
  };
  read.dispose=()=>{if(disposed)return;disposed=true;observer.disconnect();dialog?.removeEventListener('close',closed);unmountReact(section)};render();return read;
}
