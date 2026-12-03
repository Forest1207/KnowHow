import {renderReferences,disposeReferences} from './References.jsx';
export function createReferencesController(host) {
  const pending=new Map();let active=null;
  function dispose(){if(active){active.details.ontoggle=null;disposeReferences(active.body);active=null;host.closeReferenceCard()}}
  function referencesSection(item,{open=false}={}) {
    dispose();const owner=host.session.user?.id,epoch=host.session.epoch;
    const details=host.el('details','library-info-section');details.open=open;details.append(host.el('summary','','参考文献'));
    const body=host.el('div','library-references');details.append(body);let query='';
    const scope={details,body,refresh:()=>{paint();if(details.open&&(!host.referenceCache.has(key())||host.referenceCache.get(key())?.phase==='loading'))void load()}};active=scope;
    const sameSession=()=>!host.session.expired&&owner===host.session.user?.id&&epoch===host.session.epoch;
    const visible=()=>active===scope&&details.isConnected&&sameSession();
    const saved=()=>host.workspace.data?.items.find(row=>row.id===item.id);
    const key=()=>host.referenceCacheKey(saved()||item);
    const refs=()=>host.referenceCache.get(key())?.references||[];
    const usable=ref=>visible()&&refs().includes(ref);
    const actions={
      query:value=>{if(visible()){query=value.trim().toLowerCase();paint()}},
      load:()=>{if(visible())void load()},
      export:()=>{if(visible())host.exportReferencesRIS(refs(),saved()||item)},
      open:(ref,row)=>{if(usable(ref))host.openReferenceCard(ref,row,saved()||item)},
      add:async ref=>{if(!usable(ref))return;const owned=host.referenceInLibrary(ref);if(owned){host.revealLibraryItem(owned.id);return}await host.importReferenceToLibrary(ref,host.referenceDetailCache.get(host.referenceDetailKey(ref))||{})},
      bindRow:(ref,row)=>{if(visible()&&host.referenceCard?.ref===ref)host.referenceCard.row=row}
    };
    function paint(){
      const cached=host.referenceCache.get(key()),references=cached?.references||[],phase=cached?.phase||'idle';
      const terms=host.searchTerms(query),filtered=phase==='ready'?references.filter(ref=>host.matchesSearchTerms(terms,ref.title,ref.authors,ref.journal,String(ref.year??''),ref.doi,ref.pmid,host.referenceDetailCache.get(host.referenceDetailKey(ref))?.abstract)):[];
      let status=!cached?'尚未抓取参考文献':phase==='loading'?'正在抓取参考文献…':cached.error||'';
      if(phase==='ready')status=(terms.length?`匹配 ${filtered.length} / ${references.length} 条`:`共 ${cached.total??references.length} 条`)+(cached.source?' · '+cached.source:'')+' · 按被引次数排序'+(cached.truncated?' · 已截断':'');
      if(host.referenceCard&&!filtered.includes(host.referenceCard.ref))host.closeReferenceCard();
      const rows=filtered.map(ref=>{
        const meta=[Number.isFinite(ref.citedBy)?'被引 '+ref.citedBy.toLocaleString('en-US'):'',ref.year,ref.journal,ref.authors].filter(Boolean).join(' · '),remaining=host.hiddenSearchTerms(terms,ref.title,meta);
        return {key:JSON.stringify([ref.id||'',ref.doi||'',ref.pmid||'',ref.title||'',references.indexOf(ref)]),reference:ref,meta,remaining,snippet:host.searchHitSnippet(remaining,ref.title,meta,ref.doi,ref.pmid,host.referenceDetailCache.get(host.referenceDetailKey(ref))?.abstract),owned:Boolean(host.referenceInLibrary(ref)),active:host.referenceCard?.ref===ref};
      });
      renderReferences(body,{rows,terms,status,phase,canExport:Boolean(references.length),actions});
    }
    async function load(){
      if(!sameSession()||active!==scope)return;
      const requestKey=key();
      if(!saved()){host.referenceCache.set(requestKey,{phase:'error',error:'保存条目后抓取参考文献'});paint();return}
      let request=pending.get(requestKey);
      if(!request){
        host.referenceCache.set(requestKey,{...host.referenceCache.get(requestKey),phase:'loading',error:''});
        request=Promise.resolve().then(()=>host.api('/api/items/references',{method:'POST',body:JSON.stringify({itemId:item.id})}));pending.set(requestKey,request);
      }
      paint();
      try{
        const result=await request;if(!sameSession())return;
        if(requestKey!==key()){if(visible())return load();return}
        host.referenceCache.set(requestKey,{...result,phase:'ready'});if(visible())paint();
      }catch(error){if(sameSession()){host.referenceCache.set(requestKey,{...host.referenceCache.get(requestKey),phase:'error',error:error.message||'抓取失败'});if(visible()){if(requestKey!==key())return load();paint()}}}
      finally{if(pending.get(requestKey)===request)pending.delete(requestKey)}
    }
    details.ontoggle=()=>{if(!visible())return;if(!details.open)host.closeReferenceCard();else if(!host.referenceCache.has(key())||host.referenceCache.get(key())?.phase==='loading')void load()};
    paint();if(open&&(!host.referenceCache.has(key())||host.referenceCache.get(key())?.phase==='loading'))void load();return details;
  }
  function refreshReferences(){if(!active?.details.isConnected)return;active.refresh()}
  return {referencesSection,dispose,refreshReferences};
}
