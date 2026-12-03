// Match an actual excerpt against PDF.js text spans, ignoring extraction whitespace.
export function quoteSpanIndices(strings,quote){
 const normalize=value=>String(value||'').normalize('NFKC').replace(/\s+/gu,'');
 const needle=normalize(quote);if(!needle)return [];
 const parts=strings.map(normalize),text=parts.join(''),start=text.indexOf(needle);
 if(start<0)return [];
 const end=start+needle.length,indices=[];let offset=0;
 parts.forEach((part,index)=>{if(part.length&&offset<end&&offset+part.length>start)indices.push(index);offset+=part.length});
 return indices;
}
