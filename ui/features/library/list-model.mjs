import {searchTerms,libraryItemMatches} from '../../core/search.mjs';
/** Pure projection: drafts from another login session never enter the visible list. */
export function visibleLibraryItems({state,drafts,session,route,sort,inCollection}){
 const itemIds=new Set(state.items.map(item=>item.id)),terms=searchTerms(route.query);
 const currentDraft=id=>{const draft=drafts.get(id);return draft&&draft.owner===session.user?.id&&draft.epoch===session.epoch?draft:null};
 const items=[...state.items.map(item=>currentDraft(item.id)?.dirty?currentDraft(item.id).item:item),...[...drafts.values()].filter(draft=>currentDraft(draft.item.id)===draft&&(draft.isNew||draft.dirty&&draft.item.id===route.selected)&&!itemIds.has(draft.item.id)).map(draft=>draft.item)].filter(item=>item.id===route.selected&&currentDraft(item.id)?.dirty||inCollection(item)&&(!route.tag||(item.tags||[]).includes(route.tag))&&libraryItemMatches(item,terms));
 if(sort==='title')items.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'));
 if(sort==='date')items.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 if(sort==='author')items.sort((a,b)=>(a.authors||'').localeCompare(b.authors||'','zh-CN'));
 return {items,itemIds,terms};
}
