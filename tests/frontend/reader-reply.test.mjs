import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {Window} from 'happy-dom';
import {createElement} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
const temp = await mkdtemp(new URL('../../.frontend-reader-reply-', import.meta.url).pathname);
after(async () => {
  await window.happyDOM.close();
  await rm(temp, {recursive: true, force: true});
});
await build({
  entryPoints: ['ui/features/reader/Reply.jsx'],
  outdir: temp,
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
  jsx: 'automatic'
});
const {Reply} = await import(pathToFileURL(temp + '/Reply.js'));
const source = {id: 'S1', page: 3, indices: [2, 5], text: 'Original passage'};

function render(t, out) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  t.after(() => {
    root.unmount();
    host.remove();
  });
  const visits = [];
  let active = true;
  const actions = {pageLabel: page => '第 ' + page + ' 页', locate: value => visits.push(value)};
  flushSync(() =>
    root.render(createElement(Reply, {model: {out, segments: [source]}, actions, current: () => active}))
  );
  return {
    reply: host.querySelector('.reader-reply'),
    visits,
    expire: () => {
      active = false;
    }
  };
}

test('natural replies keep paragraphs, emphasis, headings, lists and quotations without needing citations', t => {
  const {reply} = render(
    t,
    '# 问题\n直接回答\n第二行\n\n**依据**和*限定条件*\n- 第一项\n- 第二项\n\n3. 继续\n4. 结束\n\n> 摘录'
  );
  assert.equal(reply.querySelector('h3').textContent, '问题');
  assert.equal(reply.querySelectorAll('p').length, 2);
  assert.ok(reply.querySelector('p br'));
  assert.equal(reply.querySelector('strong').textContent, '依据');
  assert.equal(reply.querySelector('em').textContent, '限定条件');
  assert.equal(reply.querySelectorAll('ul li').length, 2);
  assert.equal(reply.querySelector('ol').getAttribute('start'), '3');
  assert.equal(reply.querySelector('blockquote').textContent, '摘录');
  assert.equal(reply.querySelector('button'), null);
});

test('references verify the supplied source or page and respect reader lifetime', t => {
  const {reply, visits, expire} = render(t, '**证据 [S1]** [S9] [7] 第 3 页，第 4 页');
  const buttons = [...reply.querySelectorAll('button')];
  assert.deepEqual(
    buttons.map(a => a.textContent),
    ['[S1]', '第 3 页']
  );
  assert.equal(buttons[0].getAttribute('aria-label'), '定位证据：第 3 页');
  assert.ok(reply.querySelector('strong .reader-citation'));
  assert.match(reply.textContent, /\[S9\] \[7\]/);
  for (const button of buttons) button.click();
  assert.deepEqual(visits, [source, {page: 3}]);
  expire();
  for (const button of buttons) button.click();
  assert.equal(visits.length, 2);
});

test('inline and fenced code stay literal, raw HTML and image syntax remain inert', t => {
  const {reply} = render(
    t,
    '`[S1] 第 3 页`\n\n~~~js\n**a** [S1]\n~~~\n\n<img src=x onerror=alert(1)> ![image](https://example.test/x.png)\n\n```js\n[S1]'
  );
  assert.equal(reply.querySelector('p code').textContent, '[S1] 第 3 页');
  assert.deepEqual(
    [...reply.querySelectorAll('pre code')].map(el => el.textContent),
    ['**a** [S1]', '[S1]']
  );
  assert.equal(reply.querySelector('img, a, button, strong'), null);
  assert.match(reply.textContent, /<img src=x onerror=alert\(1\)>/);
});

test('tables preserve escaped pipes and code, and malformed tables lose no text', t => {
  const {reply} = render(
    t,
    '| 指标 | 值 |\n|:---|---:|\n| a\\|b | `x|y` |\n| **数据** | [S1] |\n\nA | B\n---|---\n1 | 2\n\n|a|b|\n|---|---|\n|a|b|extra|'
  );
  assert.equal(reply.querySelectorAll('.reader-reply-table table').length, 2);
  assert.equal(reply.querySelector('th').scope, 'col');
  assert.equal(reply.querySelector('td').textContent, 'a|b');
  assert.equal(reply.querySelector('td code').textContent, 'x|y');
  assert.equal(reply.querySelector('td strong').textContent, '数据');
  assert.equal(reply.querySelector('td button').textContent, '[S1]');
  assert.match(reply.querySelector('p').textContent, /extra/);
});
