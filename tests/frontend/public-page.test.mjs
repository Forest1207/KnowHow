import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {publicPageUrls,renderPublicPage} from '../../scripts/public-page.mjs';
await test('homepage metadata defaults to portable local paths',()=>{
 assert.deepEqual(publicPageUrls(),{canonical:'/home',image:'/home-social-studio.jpg?v=1'});
});
await test('configured origin renders homepage metadata without a hardcoded deployment',async()=>{
 const template=await readFile('ui/home.html','utf8');const html=renderPublicPage(template,'https://example.org/');
 assert.ok(html.includes('href="https://example.org/home"'));assert.ok(html.includes('content="https://example.org/home-social-studio.jpg?v=1"'));assert.ok(!html.includes('__KNOWHOW_'));assert.ok(!html.includes('wangyijun10086'));
 assert.equal(publicPageUrls('http://localhost:5173').canonical,'http://localhost:5173/home');
});
await test('invalid public origins fail instead of publishing unsafe or misleading metadata',()=>{
 for(const origin of ['javascript:alert(1)','//example.org','https://u:p@example.org','https://example.org/sub','https://example.org?x=1','https://example.org#x','not a url'])assert.throws(()=>publicPageUrls(origin),/KNOWHOW_PUBLIC_ORIGIN/);
});
