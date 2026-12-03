export function normalizeItemLinks(links,topics) {
  const ids=new Set(topics.map(topic=>topic.id)),result=[],seen=new Map();
  for(const raw of links){
    if(!ids.has(raw.topic))throw Error('关联的研究项目已不存在，请移除该关联后保存');
    if(!['补充','挑战','迁移','前置'].includes(raw.relation))throw Error('请选择有效的关联类型');
    const note=String(raw.note||'').trim();if(note.length>1000)throw Error('关联依据最多 1000 字');
    const key=JSON.stringify([raw.topic,raw.relation]);
    if(seen.has(key)){const existing=seen.get(key);if(note&&!existing.note.split('\n').includes(note))existing.note=[existing.note,note].filter(Boolean).join('\n');if(existing.note.length>1000)throw Error('合并后的关联依据最多 1000 字');continue}
    const value={...raw,topic:raw.topic,relation:raw.relation,note};seen.set(key,value);result.push(value);
  }
  return result;
}
