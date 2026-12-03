import {useLayoutEffect,useReducer,useRef,useState} from 'react';
import {mountReact} from '../../core/react-mount.jsx';

function Original({item,runtime,current}){
 const ref=useRef(null);
 useLayoutEffect(()=>{const control=runtime.oaControl(item);ref.current.append(control);return()=>{control.remove();queueMicrotask(()=>runtime.disposeOriginalAccess?.(control))}},[item,runtime]);
 return <span ref={ref} style={{display:'contents'}} onClickCapture={e=>{if(!current()){e.preventDefault();e.stopPropagation()}}}/>;
}
function Link({url,children,runtime,current}){return runtime.safeURL(url)?<a href={url} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!current())e.preventDefault()}}>{children}</a>:null}
function Section({title,text}){return typeof text==='string'&&text.trim()?<section className="bulletin-reading-section"><h4>{title}</h4><p>{text}</p></section>:null}
function Card({item,index,runtime,current}){
 const editorial=runtime.bulletinEditorial(item.note),review=item.ai?.status==='success'&&item.ai?.review?.schemaVersion===1?item.ai.review:null,labels=['中文摘要','核心发现','简评','适合读者'];
 return <article className="bulletin-card">
  <div className="bulletin-meta"><span className="bulletin-number">{String(index).padStart(2,'0')}</span><span>{[runtime.bulletinJournalOf(item),item.date,runtime.itemDisplayType(item)].filter(Boolean).join(' · ')}</span>{/preprint|posted-content|预印本/i.test(item.type||'')&&<span className="pill">预印本</span>}</div>
  <h3 className="bulletin-paper-title">{item.title}</h3>{item.authors&&<p className="bulletin-authors">{item.authors}</p>}
  {editorial&&labels.some(key=>editorial[key])?labels.map(label=><Section key={label} title={label} text={editorial[label]}/>):review?<>{[['研究问题',review.question],['方法',review.method],['核心发现',review.conclusions],['贡献',review.contribution],['简评',review.limitations],['阅读建议',review.reading?.reason]].map(([title,text])=><Section key={title} title={title} text={text}/>)}</>:<><Section title="原文摘要" text={item.abstract}/>{!item.abstract&&<p className="bulletin-missing">摘要未提供</p>}</>}
  <div className="bulletin-card-footer"><Original item={item} runtime={runtime} current={current}/><Link url={item.doi?'https://doi.org/'+item.doi:item.url} runtime={runtime} current={current}>原文 ↗</Link><button type="button" className="text-btn" onClick={()=>{if(!current()||!runtime.liveItems().some(record=>record.id===item.id))return;Object.assign(runtime.route,{view:'library',collection:'all',query:'',tag:'',selected:item.id,detailTab:'reading'});runtime.render()}}>资料与笔记</button></div>
 </article>;
}
function Bulletin({runtime,current}){
 const [,refresh]=useReducer(value=>value+1,0),[running,setRunning]=useState(false),[status,setStatus]=useState(''),inFlight=useRef(false);
 const auto=runtime.autoBulletinConfig(),change=action=>{if(current()){action();refresh()}};
 const save=(key,value)=>change(()=>{runtime.autoBulletinConfig()[key]=value;runtime.saveAutoBulletin();if(!inFlight.current)setStatus('')});
 async function run(){if(!current()||inFlight.current)return;inFlight.current=true;setRunning(true);setStatus('正在同步顶刊与公众号源…');try{const synced=await runtime.syncAutoBulletin({force:true});if(current()){setStatus(synced?'同步完成':'未完成同步，请重试');refresh()}}catch{if(current())setStatus('同步失败')}finally{inFlight.current=false;if(current())setRunning(false)}}
 const collections=runtime.workspace.data.collections;
 const selectedCollection=collections.some(c=>c.id===runtime.bulletinCollection)?runtime.bulletinCollection:'';
 const collectionItems=runtime.liveItems().filter(item=>!selectedCollection||(item.collectionIds||[]).includes(selectedCollection));
 const topics=[...new Set(collectionItems.filter(runtime.bulletinIsLiterature).map(runtime.bulletinTopicOf))].sort(),journals=[...new Set(collectionItems.filter(runtime.bulletinIsLiterature).map(runtime.bulletinJournalOf).filter(Boolean))].sort();
 const items=runtime.bulletinItems(collectionItems,runtime.bulletinPeriod,runtime.bulletinTopic,runtime.bulletinJournal),groups=new Map();
 for(const item of items){const topic=runtime.bulletinTopicOf(item);if(!groups.has(topic))groups.set(topic,[]);groups.get(topic).push(item)}
 const leads=(runtime.workspace.data.wechatTracking?.entries||[]).filter(e=>e.important&&!['已忽略','疑似转载'].includes(e.status)&&runtime.safeURL(e.url)).slice(0,8);
 return <>
  <div className="bulletin-header"><div className="bulletin-eyebrow">我的研究阅读</div><h1>前沿简报</h1></div>
  <div className="bulletin-auto"><label className="bulletin-auto-toggle"><input type="checkbox" checked={auto.enabled} aria-label="自动推送前沿简报" onChange={e=>save('enabled',e.currentTarget.checked)}/><span>自动同步</span></label><select aria-label="自动推送领域" value={auto.field} onChange={e=>save('field',e.currentTarget.value)}>{Object.entries(runtime.topJournalFields).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><select aria-label="自动推送时间范围" value={String(auto.days)} onChange={e=>save('days',Number(e.currentTarget.value))}>{[7,30,90].map(value=><option key={value} value={value}>最近 {value} 天</option>)}</select><button type="button" className="outline" disabled={running} onClick={()=>void run()}>立即更新</button><span className="hint bulletin-auto-status" role="status">{status||(auto.enabled?'打开应用时自动抓取顶刊和公众号源':'自动同步已关闭')}</span></div>
  {!!leads.length&&<section className="detailblock"><h3>公众号重要线索</h3>{leads.map((entry,index)=><div key={entry.id||entry.url+':'+index}><Link url={entry.url} runtime={runtime} current={current}>{entry.title}</Link><p className="hint">{entry.reason}</p></div>)}</section>}
  <div className="bulletin-toolbar">
   <select aria-label="简报收藏集" value={selectedCollection} onChange={e=>{const value=e.currentTarget.value;change(()=>{runtime.bulletinCollection=value;runtime.bulletinTopic='';runtime.bulletinJournal=''})}}><option value="">全部收藏集</option>{collections.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
   <select aria-label="简报日期范围" value={runtime.bulletinPeriod} onChange={e=>{const value=e.currentTarget.value;change(()=>{runtime.bulletinPeriod=value})}}>{[['month','最近 30 天'],['week','本周'],['all','全部时间']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
   <select aria-label="简报主题" value={runtime.bulletinTopic||''} onChange={e=>{const value=e.currentTarget.value;change(()=>{runtime.bulletinTopic=value})}}><option value="">所有主题</option>{topics.map(topic=><option key={topic} value={topic}>{topic}</option>)}</select>
   <select aria-label="简报期刊" value={runtime.bulletinJournal||''} onChange={e=>{const value=e.currentTarget.value;change(()=>{runtime.bulletinJournal=value})}}><option value="">所有期刊</option>{journals.map(journal=><option key={journal} value={journal}>{journal}</option>)}</select>
  </div>
  <p className="bulletin-count">{items.length} 篇资料库文献</p>
  {!items.length?<><p className="bulletin-empty">当前范围暂无文献</p><button type="button" onClick={()=>change(()=>{runtime.bulletinPeriod='all';runtime.bulletinTopic='';runtime.bulletinJournal=''})}>查看全部时间</button></>:<><nav className="bulletin-contents" aria-label="简报目录">{[...groups].map(([topic,records],index)=><a key={topic} href={'#bulletin-section-'+index} onClick={e=>{if(!current())e.preventDefault()}}>{topic} · {records.length}</a>)}</nav>{[...groups].map(([topic,records],index)=><section className="bulletin-group" id={'bulletin-section-'+index} key={topic}><h2 className="bulletin-topic">{topic}</h2>{records.map((item,index)=><Card key={item.id} item={item} index={index+1} runtime={runtime} current={current}/>)}</section>)}</>}
 </>;
}
export function createBulletinComponents(runtime){
 let active=null;
 function dispose(view=active){if(!view||view.disposed)return;view.disposed=true;view.observer.disconnect();view.unmount?.();if(active===view)active=null}
 function bulletin(parent){
  const owner=runtime.session?.user?.id,epoch=runtime.session?.epoch;
  if(active&&(active.parent!==parent||!active.page.isConnected||active.owner!==owner||active.epoch!==epoch))dispose();
  if(!active){const page=runtime.el('div','bulletin-page');parent.append(page);const view={parent,page,owner,epoch,disposed:false,observer:new MutationObserver(()=>{if(!page.isConnected)dispose(view)})};view.observer.observe(document.body,{childList:true,subtree:true});view.current=()=>active===view&&!view.disposed&&page.isConnected&&!runtime.session?.expired&&runtime.session?.user?.id===owner&&runtime.session?.epoch===epoch&&(!runtime.route||runtime.route.view==='bulletin');active=view}
  if(!runtime.workspace.data.collections.some(c=>c.id===runtime.bulletinCollection))runtime.bulletinCollection='';
  active.unmount=mountReact(active.page,<Bulletin runtime={runtime} current={active.current}/>);
 }
 return {bulletin,dispose};
}
