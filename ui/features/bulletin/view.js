// Explicit runtime ports keep this component independently testable.
export function createBulletinView(runtime){
function bulletin(p){
 const page=runtime.el('div','bulletin-page');p.append(page);
 const header=runtime.el('div','bulletin-header');runtime.append(header,runtime.el('div','bulletin-eyebrow','我的研究阅读'),runtime.el('h1','','前沿简报'));page.append(header);
 const auto=runtime.autoBulletinConfig(),autoBar=runtime.el('div','bulletin-auto'),autoToggle=runtime.el('input'),autoField=runtime.el('select'),autoDays=runtime.el('select'),autoRun=runtime.btn('立即更新',()=>void runAuto(),'outline'),autoStatus=runtime.el('span','hint bulletin-auto-status');
 autoToggle.type='checkbox';autoToggle.checked=auto.enabled;autoToggle.setAttribute('aria-label','自动推送前沿简报');autoToggle.onchange=()=>{auto.enabled=autoToggle.checked;runtime.saveAutoBulletin()};
 autoField.setAttribute('aria-label','自动推送领域');for(const [key,label] of Object.entries(runtime.topJournalFields))autoField.add(new Option(label,key));autoField.value=auto.field;autoField.onchange=()=>{auto.field=autoField.value;runtime.saveAutoBulletin()};
 autoDays.setAttribute('aria-label','自动推送时间范围');[7,30,90].forEach(value=>autoDays.add(new Option(`最近 ${value} 天`,String(value))));autoDays.value=String(auto.days);autoDays.onchange=()=>{auto.days=Number(autoDays.value);runtime.saveAutoBulletin()};
 const autoLabel=runtime.el('label','bulletin-auto-toggle');autoLabel.append(autoToggle,runtime.el('span','','自动同步'));
 runtime.append(autoBar,autoLabel,autoField,autoDays,autoRun,autoStatus);
 autoStatus.textContent=auto.enabled?'打开应用时自动抓取顶刊和公众号源':'自动同步已关闭';
 const runAuto=async()=>{autoRun.disabled=true;autoStatus.textContent='正在同步顶刊与公众号源…';try{const synced=await runtime.syncAutoBulletin({force:true});autoStatus.textContent=synced?'同步完成':'未完成同步，请重试'}catch{autoStatus.textContent='同步失败'}finally{autoRun.disabled=false}};
 page.append(autoBar);
 const leads=runtime.workspace.data.wechatTracking?.entries.filter(e=>e.important&&!['已忽略','疑似转载'].includes(e.status)).slice(0,8)||[];
 if(leads.length){const section=runtime.block(page,'公众号重要线索');for(const e of leads)if(runtime.safeURL(e.url))section.append(runtime.link(e.title,e.url),runtime.el('p','hint',e.reason))}

 const toolbar=runtime.el('div','bulletin-toolbar'),period=runtime.el('select'),topicsSelect=runtime.el('select'),journals=runtime.el('select'),collectionsSelect=runtime.el('select');
 if(!runtime.workspace.data.collections.some(c=>c.id===runtime.bulletinCollection))runtime.bulletinCollection='';
 const collectionItems=runtime.liveItems().filter(x=>!runtime.bulletinCollection||(x.collectionIds||[]).includes(runtime.bulletinCollection));
 collectionsSelect.setAttribute('aria-label','简报收藏集');collectionsSelect.add(new Option('全部收藏集',''));runtime.workspace.data.collections.forEach(c=>collectionsSelect.add(new Option(c.name,c.id)));collectionsSelect.value=runtime.bulletinCollection;collectionsSelect.onchange=()=>{runtime.bulletinCollection=collectionsSelect.value;runtime.bulletinTopic='';runtime.bulletinJournal='';runtime.render()};
 period.setAttribute('aria-label','简报日期范围');[['month','最近 30 天'],['week','本周'],['all','全部时间']].forEach(([v,t])=>period.add(new Option(t,v)));period.value=runtime.bulletinPeriod;period.onchange=()=>{runtime.bulletinPeriod=period.value;runtime.render()};
 topicsSelect.setAttribute('aria-label','简报主题');topicsSelect.add(new Option('所有主题',''));[...new Set(collectionItems.filter(runtime.bulletinIsLiterature).map(runtime.bulletinTopicOf))].sort().forEach(t=>topicsSelect.add(new Option(t,t)));topicsSelect.value=runtime.bulletinTopic;topicsSelect.onchange=()=>{runtime.bulletinTopic=topicsSelect.value;runtime.render()};
 journals.setAttribute('aria-label','简报期刊');journals.add(new Option('所有期刊',''));[...new Set(collectionItems.filter(runtime.bulletinIsLiterature).map(runtime.bulletinJournalOf).filter(Boolean))].sort().forEach(t=>journals.add(new Option(t,t)));journals.value=runtime.bulletinJournal;journals.onchange=()=>{runtime.bulletinJournal=journals.value;runtime.render()};runtime.append(toolbar,collectionsSelect,period,topicsSelect,journals);page.append(toolbar);
 const items=runtime.bulletinItems(collectionItems,runtime.bulletinPeriod,runtime.bulletinTopic,runtime.bulletinJournal);page.append(runtime.el('p','bulletin-count',`${items.length} 篇资料库文献`));
 if(!items.length){page.append(runtime.el('p','bulletin-empty','当前范围暂无文献'),runtime.btn('查看全部时间',()=>{runtime.bulletinPeriod='all';runtime.bulletinTopic='';runtime.bulletinJournal='';runtime.render()}));return}
 const groups=new Map();items.forEach(item=>{const topic=runtime.bulletinTopicOf(item);if(!groups.has(topic))groups.set(topic,[]);groups.get(topic).push(item)});
 const contents=runtime.el('nav','bulletin-contents');contents.setAttribute('aria-label','简报目录');page.append(contents);
 let index=0;for(const [topic,records]of groups){const group=runtime.el('section','bulletin-group');group.id='bulletin-section-'+index++;const anchor=runtime.el('a','',topic+' · '+records.length);anchor.href='#'+group.id;contents.append(anchor);group.append(runtime.el('h2','bulletin-topic',topic));records.forEach((item,i)=>group.append(bulletinCard(item,i+1)));page.append(group)}
}
function bulletinCard(item,index){
 const card=runtime.el('article','bulletin-card'),editorial=runtime.bulletinEditorial(item.note),review=item.ai?.status==='success'&&item.ai?.review?.schemaVersion===1?item.ai.review:null;
 const meta=runtime.el('div','bulletin-meta');runtime.append(meta,runtime.el('span','bulletin-number',String(index).padStart(2,'0')),runtime.el('span','',[runtime.bulletinJournalOf(item),item.date,runtime.itemDisplayType(item)].filter(Boolean).join(' · ')));if(/preprint|posted-content|预印本/i.test(item.type||''))meta.append(runtime.el('span','pill','预印本'));card.append(meta,runtime.el('h3','bulletin-paper-title',item.title));if(item.authors)card.append(runtime.el('p','bulletin-authors',item.authors));
 const section=(title,text)=>{if(typeof text!=='string'||!text.trim())return;const block=runtime.el('section','bulletin-reading-section');runtime.append(block,runtime.el('h4','',title),runtime.el('p','',text));card.append(block)};
 if(editorial&&['中文摘要','核心发现','简评','适合读者'].some(k=>editorial[k])){for(const label of ['中文摘要','核心发现','简评','适合读者'])section(label,editorial[label])}
 else if(review){section('研究问题',review.question);section('方法',review.method);section('核心发现',review.conclusions);section('贡献',review.contribution);section('简评',review.limitations);section('阅读建议',review.reading?.reason)}
 else{section('原文摘要',item.abstract);if(!item.abstract)card.append(runtime.el('p','bulletin-missing','摘要未提供'))}
 const footer=runtime.el('div','bulletin-card-footer');footer.append(runtime.oaControl(item));
 const url=item.doi?'https://doi.org/'+item.doi:item.url;if(runtime.safeURL(url))footer.append(runtime.link('原文 ↗',url));
 footer.append(runtime.btn('资料与笔记',()=>{runtime.route.view='library';runtime.route.collection='all';runtime.route.query='';runtime.route.tag='';runtime.route.selected=item.id;runtime.route.detailTab='reading';runtime.render()},'text-btn'));card.append(footer);return card;
}
return {bulletin,bulletinCard};
}
