import {searchHitRanges} from '../core/search.mjs';
export function SearchHighlight({text,terms}){
 const value=String(text??''),parts=[];let end=0;
 for(const [start,next] of searchHitRanges(value,terms)){parts.push(value.slice(end,start),<mark className="search-hit" key={start}>{value.slice(start,next)}</mark>);end=next}
 return <>{parts}{value.slice(end)}</>;
}
