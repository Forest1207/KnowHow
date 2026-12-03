export function bulletinEditorial(note){
 const raw=String(note||'').trim();if(!raw.startsWith('【前沿简报】'))return null;
 const result={};let key=null;
 for(const line of raw.slice('【前沿简报】'.length).split('\n')){const match=line.match(/^\s*(中文摘要|核心发现|简评|适合读者|期刊|主题)[：:]\s*(.*)$/);if(match){key=match[1];result[key]=match[2]}else if(key)result[key]+='\n'+line}
 for(const key of Object.keys(result))result[key]=result[key].trim();return result;
}
export function bulletinTopicOf(item){return bulletinEditorial(item.note)?.主题||item.tags?.[0]||'综合阅读'}
export function bulletinJournalOf(item){return item.journal||item.provenance?.metadata?.journal||bulletinEditorial(item.note)?.期刊||''}
export function bulletinDateCutoff(period,now=new Date()){
 const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());if(period==='all')return '';
 today.setDate(today.getDate()-(period==='week'?(today.getDay()+6)%7:29));return `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
}
export function itemDisplayType(item){if(item.metadataOverrides?.includes('type'))return item.type||'文献';const confirmation=item.provenance?.typeConfirmation;if(confirmation?.source==='user'&&['article','review'].includes(confirmation.type))return confirmation.type==='article'?'研究论文':'综述';return item.type||'文献'}
export function bulletinIsLiterature(item){const type=String(itemDisplayType(item)).trim();if(item.provenance?.source==='wechat')return false;if(item.provenance?.source==='top-journal')return true;if(/项目|研究问题|报告|笔记|report|note/i.test(type))return false;return !type||/article|review|preprint|posted-content|文献|论文|综述|预印本/i.test(type)||Boolean(item.doi||bulletinJournalOf(item)||bulletinEditorial(item.note)||(item.ai?.status==='success'&&item.ai?.review?.schemaVersion===1))}
export function bulletinItems(items,period,topic,journal,now=new Date()){
 const cutoff=bulletinDateCutoff(period,now),today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
 return items.filter(x=>bulletinIsLiterature(x)&&(!cutoff||(/^\d{4}-\d{2}-\d{2}/.test(x.date||'')&&x.date.slice(0,10)>=cutoff&&x.date.slice(0,10)<=today))&&(!topic||bulletinTopicOf(x)===topic)&&(!journal||bulletinJournalOf(x)===journal)).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
}
