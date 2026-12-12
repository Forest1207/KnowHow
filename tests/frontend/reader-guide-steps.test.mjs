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
const temp = await mkdtemp(new URL('../../.frontend-reader-steps-', import.meta.url).pathname);
after(async () => {
  await window.happyDOM.close();
  await rm(temp, {recursive: true, force: true});
});
await build({
  entryPoints: ['ui/features/reader/Guide.jsx'],
  outdir: temp,
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
  jsx: 'automatic'
});
const {Guide, guideLocation, guideSteps} = await import(pathToFileURL(temp + '/Guide.js'));
const sources = [
  {id: 'S1', page: 6, text: 'One passage', indices: [1, 2]},
  {id: 'S2', page: 6, text: 'Another passage', indices: [4, 5]}
];

test('structured guides and explicit references keep their exact PDF anchors', () => {
  const steps = guideSteps('1. 问题｜如何判断？[S2]\n2. 结果｜对比两项结果。[S1]', sources);
  assert.equal(steps[0].title, '问题');
  assert.deepEqual(steps[0].sources, [sources[1]]);
  assert.equal(guideLocation(steps[0]), sources[1]);
  assert.equal(guideLocation(steps[1]), sources[0]);
});

test('ordinary paragraphs and Markdown bullets become playable without requiring a provider format', () => {
  const steps = guideSteps(
    '## 背景\n\n这是第一段，\n接下来是补充。\n\n- **证据**：相对误差更小。 [S2]\n- **局限：**未讨论误差来源。',
    sources
  );
  assert.deepEqual(
    steps.map(s => s.title),
    ['背景', '证据', '局限']
  );
  assert.equal(steps[0].text, '这是第一段，\n接下来是补充。');
  assert.deepEqual(steps[1].sources, [sources[1]]);
  assert.equal(steps[2].unanchored, true);
  assert.equal(steps[2].sources, sources);
  assert.deepEqual(guideLocation(steps[2]), {page: 6});
  assert.equal(guideSteps('第一段话。\n\n第二段话。', sources).length, 2);
  assert.equal(guideSteps('1. 起点\n2. 结论', sources).length, 2);
});

test('single replies, tables, code and oversized outlines stay in the regular answer renderer', () => {
  for (const out of [
    '普通答复。',
    '段落内容\n换行但没有新的段落。',
    '总结\n\n|方法|误差|\n|---|---|\n|A|低|',
    '示例\n\n~~~js\nconst n=1\n~~~',
    '一个要点\n\n'.repeat(9)
  ])
    assert.equal(guideSteps(out, sources), null);
});

test('an unanchored step can navigate to the page but cannot display or highlight an arbitrary passage', t => {
  const host = document.createElement('div');
  host.className = 'reader-assist';
  document.body.append(host);
  const root = createRoot(host);
  t.after(() => {
    root.unmount();
    host.remove();
  });
  const visits = [],
    followups = [];
  const actions = {
    pageLabel: page => '第 ' + page + ' 页',
    locate: value => visits.push(value),
    follow: step => followups.push(step)
  };
  const steps = guideSteps('第一段内容。[S1]\n\n第二段没有已验证的引用。[S9]', sources);
  flushSync(() => root.render(createElement(Guide, {model: {steps}, actions, current: () => true})));
  flushSync(() => host.querySelector('button[aria-label="下一步"]').click());
  const link = host.querySelector('.guide-source');
  assert.equal(link.textContent.trim(), '第 6 页');
  assert.equal(host.querySelectorAll('.guide-source').length, 1);
  assert.doesNotMatch(host.textContent, /One passage|Another passage/);
  link.click();
  assert.deepEqual(visits, [{page: 6}, {page: 6}]);
  host.querySelector('.reader-primary').click();
  assert.equal(followups[0].sources, sources);
  assert.ok(followups[0].unanchored);
});
