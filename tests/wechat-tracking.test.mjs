import test from 'node:test';
import assert from 'node:assert/strict';
import {tracking,syncSource,addLead,articleKey} from '../lib/wechat-tracking.mjs';
const feed='<rss><channel><title>研究动态</title><item><guid>one</guid><title>HPSE 新论文</title><link>https://mp.weixin.qq.com/s/first</link><description>论文 DOI: 10.1234/example</description></item></channel></rss>';
test('incremental checks keep leads out of the library and retain conditional validators',async()=>{
 const state={items:[],autoBulletin:{feeds:[{url:'https://example.org/rss'}]}};
 const box=tracking(state),source=box.sources[0];source.interest='HPSE';
 await syncSource(state,source,{fetchImpl:async()=>new Response(feed,{headers:{ETag:'"abc"'}})});
 assert.equal(state.items.length,0);assert.equal(box.entries.length,1);assert.equal(box.entries[0].important,true);
 assert.equal(box.entries[0].refs[0].url,'https://doi.org/10.1234/example');
 await syncSource(state,source,{fetchImpl:async(u,opts)=>{assert.equal(opts.headers['If-None-Match'],'"abc"');return new Response(null,{status:304})}});
 assert.equal(source.status,'没有新文章');assert.equal(box.entries.length,1);
 await syncSource(state,source,{fetchImpl:async()=>new Response('',{status:503})});
 assert.equal(source.failures,1);assert.match(source.status,/503/);
});
test('permanent identity, suspected reposts and feed identity changes',async()=>{
 assert.equal(articleKey('https://mp.weixin.qq.com/s?mid=1&__biz=B&idx=1&scene=2'),articleKey('https://mp.weixin.qq.com/s?__biz=B&mid=1'));
 const state={items:[]},s={id:'s',url:'https://example.org/rss',domains:[]};
 await syncSource(state,s,{fetchImpl:async()=>new Response(feed)});
 await addLead(state,s,{title:'HPSE 新论文',url:'https://example.org/repost'});
 assert.equal(tracking(state).entries[0].status,'疑似转载');assert.equal(tracking(state).entries[0].important,false);
 await syncSource(state,s,{fetchImpl:async()=>new Response(feed.replace('研究动态','其他账号'))});
 assert.match(s.status,/名称发生变化/);assert.equal(s.failures,1);
});
