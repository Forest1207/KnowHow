import test from 'node:test';
import assert from 'node:assert/strict';
import {importWechatArticle} from './lib/wechat-article.mjs';

const html = `<!doctype html><html><body>
<h1 class="rich_media_title" id="activity-name"> 单细胞测序入门 </h1>
<a id="js_name">生信菜鸟团</a>
<script>var ct = "1700000000";</script>
<div class="rich_media_content" id="js_content">
 <p>第一段 <strong>正文</strong>。</p>
 <div><p>嵌套段落</p><img data-src="https://mmbiz.qpic.cn/a/640?wx_fmt=png"></div>
 <script>alert(1)</script>
</div>
</body></html>`;

test('extracts a public WeChat article into Markdown', async () => {
 const article = await importWechatArticle('https://mp.weixin.qq.com/s?__biz=abc', {
  fetchImpl: async () => new Response(html, {headers: {'content-type': 'text/html; charset=utf-8'}})
 });
 assert.equal(article.title, '单细胞测序入门');
 assert.equal(article.account, '生信菜鸟团');
 assert.equal(article.date, '2023-11-14');
 assert.match(article.content, /第一段/);
 assert.match(article.content, /嵌套段落/);
 assert.match(article.content, /!\[\]\(https:\/\/mmbiz\.qpic\.cn\/a\/640\?wx_fmt=png\)/);
 assert.doesNotMatch(article.content, /alert/);
});

test('rejects non-WeChat hosts before fetching', async () => {
 await assert.rejects(importWechatArticle('https://example.com/s', {fetchImpl: async () => { throw Error('network should not run'); }}), error => error.status === 400);
});

test('rejects an article without js_content', async () => {
 await assert.rejects(importWechatArticle('https://mp.weixin.qq.com/s/x', {fetchImpl: async () => new Response('<html><body>环境异常</body></html>')}), error => error.status === 422);
});
