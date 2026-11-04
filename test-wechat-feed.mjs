import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchWechatFeed} from './lib/wechat-feed.mjs';

const rss = `<?xml version="1.0"?><rss><channel><title>生信公众号源</title>
<item><title><![CDATA[单细胞入门]]></title><link>https://mp.weixin.qq.com/s?__biz=a</link><pubDate>Tue, 14 Nov 2023 22:13:20 GMT</pubDate><description><![CDATA[<p>正文 <strong>摘要</strong></p><img src="https://mmbiz.qpic.cn/a.png">]]></description></item>
<item><title>第二篇</title><link>https://mp.weixin.qq.com/s?__biz=b</link><description>纯文本摘要</description></item>
</channel></rss>`;

test('parses an RSS feed into article candidates', async () => {
 const feed = await fetchWechatFeed('https://rss.example.com/wechat.xml', {fetchImpl: async () => new Response(rss, {headers: {'content-type': 'application/rss+xml'}})});
 assert.equal(feed.feedTitle, '生信公众号源');
 assert.equal(feed.items.length, 2);
 assert.equal(feed.items[0].title, '单细胞入门');
 assert.equal(feed.items[0].date, '2023-11-14');
 assert.match(feed.items[0].summary, /正文/);
 assert.match(feed.items[0].summary, /mmbiz/);
});

test('parses Atom link href', async () => {
 const atom = `<feed><title>Atom 源</title><entry><title>Atom 文章</title><link href="https://mp.weixin.qq.com/s?__biz=c"/><updated>2026-11-01T00:00:00Z</updated><summary>摘要</summary></entry></feed>`;
 const feed = await fetchWechatFeed('https://rss.example.com/atom.xml', {fetchImpl: async () => new Response(atom)});
 assert.equal(feed.items[0].url, 'https://mp.weixin.qq.com/s?__biz=c');
 assert.equal(feed.items[0].date, '2026-11-01');
});

test('rejects private and non-HTTPS feed URLs before fetching', async () => {
 for (const url of ['http://rss.example.com/feed', 'https://127.0.0.1/feed', 'https://localhost/feed']) {
  await assert.rejects(fetchWechatFeed(url, {fetchImpl: async () => { throw Error('network should not run'); }}), error => error.status === 400);
 }
});
