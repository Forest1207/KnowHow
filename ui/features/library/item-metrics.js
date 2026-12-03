import {renderItemMetrics,disposeItemMetrics} from './ItemMetrics.jsx';
const identity=item=>JSON.stringify([item.id,item.doi||'',item.pmid||'',item.journal||'',item.issns||[]]);
export function createItemMetricsController(host) {
  const cache=new Map(),pending=new Map(),runs=new WeakMap();
  async function loadItemMetrics(item,container) {
    const owner=host.session.user?.id,epoch=host.session.epoch,token={};runs.set(container,token);
    const sameSession=()=>!host.session.expired&&owner===host.session.user?.id&&epoch===host.session.epoch;
    const visible=()=>sameSession()&&runs.get(container)===token&&container.isConnected;
    const saved=host.workspace.data?.items.find(row=>row.id===item.id);
    const retry=()=>{if(visible())void loadItemMetrics(item,container)};
    if(!sameSession())return;
    if(!saved){renderItemMetrics(container,{phase:'unsaved',message:'保存条目后读取期刊指标',onRetry:retry});return}
    const fingerprint=identity(saved),key=JSON.stringify([owner,epoch,fingerprint]);
    const currentItem=()=>{const latest=host.workspace.data?.items.find(row=>row.id===item.id);return latest&&identity(latest)===fingerprint};
    if(cache.has(key)){renderItemMetrics(container,{phase:'ready',metrics:cache.get(key)});return}
    renderItemMetrics(container,{phase:'loading',message:'读取期刊指标…'});
    let request=pending.get(key);
    if(!request){request=Promise.resolve().then(()=>host.api('/api/items/metrics',{method:'POST',body:JSON.stringify({itemId:item.id})}));pending.set(key,request)}
    try{
      const metrics=await request;
      if(!sameSession())return;
      if(!currentItem()){if(visible())return loadItemMetrics(item,container);return}
      cache.set(key,metrics);while(cache.size>100)cache.delete(cache.keys().next().value);
      if(visible())renderItemMetrics(container,{phase:'ready',metrics});
    }catch(error){if(visible()){if(!currentItem())return loadItemMetrics(item,container);renderItemMetrics(container,{phase:'error',message:error.message||'期刊指标暂不可用',onRetry:retry})}}
    finally{if(pending.get(key)===request)pending.delete(key)}
  }
  function disposeMetrics(container){if(container){runs.delete(container);disposeItemMetrics(container)}}
  return {loadItemMetrics,disposeMetrics};
}
