const aliases = {
  'review':['综述文章','综述'],
  'systematic review':['系统性综述','系统综述'],
  'meta-analysis':['meta分析','meta-analysis','荟萃分析'],
  'primary research':['原始研究','研究论文'],
  'clinical trial':['临床试验'],
  'randomized controlled trial':['随机对照试验'],
  'preprint':['预印本'],
};
export const publicationKinds=Object.keys(aliases);
const words=Object.entries(aliases).flatMap(([kind,names])=>names.map(word=>({kind,word}))).sort((a,b)=>b.word.length-a.word.length);
export function publicationRequest(question){
  const cmd=question.trim().replace(/^(?:请)?(?:帮我|为我|给我)?\s*/,'').match(/^(检索|搜索|查找|查|搜|找)(.*)$/su);
  if(!cmd)return null;
  let rest=cmd[2].replace(/meta\s+分析/gi,'meta分析').replace(/[。？！?!]+$/,'').trim();
  const types=[];
  const latest=rest.includes('最新');
  const pattern=new RegExp(words.map(x=>x.word).join('|'),'gi');
  rest=rest.replace(pattern,match=>{types.push(words.find(x=>x.word===match.toLowerCase()).kind);return ' '});
  if(!types.length && !/(?:论文|文献|文章|最新研究)/.test(rest))return null;
  const subject=rest.replace(/^(?:\s|一下|几篇|一些|更多|关于|相关|最新|的)+/,'').replace(/(?:\s|相关|的|文献|论文|文章|最新研究|最新|几篇)+$/,'').trim();
  return {subject:subject==='研究'&&latest?'':subject,publicationTypes:[...new Set(types)],sortBy:latest?'date':null};
}
export function genericTerm(value){
  return /^(?:reviews?|review articles?|systematic reviews?|meta[ -]analys(?:is|es)|primary (?:research|studies)|clinical trials?|randomized controlled trials?|preprints?|papers?|articles?|studies|study|literature|research)$/i.test(value.trim());
}
export function constrainQueries(queries,kinds){
  if(!kinds.length)return;
  const labels=kinds.flatMap(k=>k==='review'?['review','systematic review']:[k]);
  function indexed(label,epmc){
    const tag=t=>epmc?'PUB_TYPE:"'+t+'"':'"'+t+'"[Publication Type]';
    if(label==='primary research')return '('+tag('journal article')+' NOT ('+['review','meta-analysis','editorial','comment','guideline'].map(tag).join(' OR ')+'))';
    if(epmc&&label==='preprint')return 'SRC:PPR';
    return tag(label);
  }
  for(const source of ['pubmed','europepmc'])queries[source]='('+queries[source]+') AND ('+[...new Set(labels)].map(k=>indexed(k,source==='europepmc')).join(' OR ')+')';
  queries.crossref+=' '+kinds.join(' ');
  if(!kinds.includes('preprint'))queries.arxiv='('+queries.arxiv+') AND ('+kinds.map(k=>'abs:"'+k+'"').join(' OR ')+')';
  const native=kinds.every(k=>k==='review'||k==='preprint');
  if(!native)queries.openalex='('+queries.openalex+') AND ('+kinds.map(k=>'"'+k+'"').join(' OR ')+')';
}
