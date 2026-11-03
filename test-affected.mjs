import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {detectChanges, listTests, normalizeFile, parseArgs, selectTests, projectRoot} from './scripts/test-affected.mjs';
const all=listTests();
const names=plan=>plan.selected.map(x=>x.test);

test('UI-only changes select rendering/linking tests without backend or provider tests',()=>{
 const plan=selectTests(['ui/app.js'],all);
 assert.equal(plan.mode,'focused');
 for(const name of ['test-ui.mjs','test-discovery-ui.mjs','test-linking-ui.mjs','test-topic-links.mjs','test-attachment-preview.mjs']) assert.ok(names(plan).includes(name));
 assert.ok(!names(plan).includes('test-auth.mjs'));
 assert.ok(!names(plan).includes('test-providers.mjs'));
 assert.ok(plan.selected.every(x=>x.reasons.length));
 assert.ok(plan.excluded.every(x=>x.reason));
});
test('AI result changes include normalization and API consumers, not just prompt tests',()=>{
 const plan=selectTests(['lib/ai-result.mjs'],all);
 for(const name of ['test-structured-review.mjs','test-metadata-ai.mjs','test-ai-attachments.mjs','test-auth.mjs','test-search-api.mjs','test-v2.mjs']) assert.ok(names(plan).includes(name),name);
});
test('discovery boundaries select direct and integration consumers',()=>{
 const suite=[...new Set([...all,'test-discovery.mjs','test-discovery-ui.mjs'])].sort();
 for(const file of ['lib/discovery.mjs','lib/library-admission.mjs']) {
  const plan=selectTests([file],suite);assert.equal(plan.mode,'focused');
  for(const name of ['test-discovery.mjs','test-discovery-ui.mjs','test-search-api.mjs','test-metadata-ai.mjs','test-v2.mjs']) assert.ok(names(plan).includes(name),name);
 }
});
test('shared/auth/security/storage/dependency/unknown/selector changes fail closed',()=>{
 for(const file of ['lib/api.ts','lib/pkm.mjs','lib/auth.ts','lib/providers.mjs','lib/attachment-inspect.mjs','lib/crossref-gate.mjs','drizzle/new.sql','db/schema.ts','package-lock.json','package.json','lib/new-module.mjs','scripts/test-affected.mjs','scripts/test-impact-map.mjs']) {
  const plan=selectTests([file],all); assert.equal(plan.mode,'full',file); assert.deepEqual(names(plan),all); assert.ok(plan.fullReasons.length);
 }
});
test('changed tests select themselves; removed tests and absent mapped tests fail closed',()=>{
 assert.deepEqual(names(selectTests(['test-crossref.mjs'],all)),['test-crossref.mjs']);
 assert.equal(selectTests(['test-removed.mjs'],all).mode,'full');
 assert.equal(selectTests(['ui/app.js'],all.filter(x=>x!=='test-ui.mjs')).mode,'full');
});
test('documentation and empty changes run nothing; mixed changes form deterministic union',()=>{
 assert.deepEqual(names(selectTests(['README.md'],all)),[]);
 assert.deepEqual(names(selectTests([],all)),[]);
 const a=selectTests(['ui/app.js','lib/crossref.mjs','ui/app.js'],all);
 const b=selectTests(['lib/crossref.mjs','ui/app.js'],all);
 assert.deepEqual(a,b); assert.ok(names(a).includes('test-crossref.mjs'));
});
test('explicit paths and base arguments are validated',()=>{
 assert.deepEqual(parseArgs(['--files','ui/app.js','README.md','--dry-run']).files,['ui/app.js','README.md']);
 assert.equal(parseArgs(['--baseSHA=HEAD','--dry-run']).baseSHA,'HEAD');
 assert.throws(()=>parseArgs(['--files','ui/app.js','--baseSHA','HEAD']),/Choose/);
 assert.throws(()=>parseArgs(['--files']),/requires/);
 assert.throws(()=>parseArgs(['--baseSHA']),/requires/);
 assert.throws(()=>parseArgs(['--what']),/Unknown/);
 assert.throws(()=>normalizeFile('../outside.mjs'),/outside/);
 assert.equal(normalizeFile('./ui/app.js'),'ui/app.js');
});
function repository(run) {
 const root=mkdtempSync(join(tmpdir(),'pkm-impact-'));
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try {
  git('init','-q');git('config','user.email','fixture@example.test');git('config','user.name','Fixture');
  mkdirSync(join(root,'ui'));writeFileSync(join(root,'ui/app.js'),'initial');writeFileSync(join(root,'README.md'),'initial');
  writeFileSync(join(root,'.gitignore'),'ignored/\n');git('add','.');git('commit','-qm','base');
  run(root,git);
 } finally {rmSync(root,{recursive:true,force:true});}
}
test('Git detects staged, unstaged, deleted and untracked paths but excludes ignored files',()=>repository((root,git)=>{
 writeFileSync(join(root,'ui/app.js'),'staged');git('add','ui/app.js');
 writeFileSync(join(root,'README.md'),'unstaged');
 const odd='new file;$(not-a-command)\n.mjs';writeFileSync(join(root,odd),'untracked');
 mkdirSync(join(root,'ignored'));writeFileSync(join(root,'ignored/private.mjs'),'ignored');
 assert.deepEqual(detectChanges(root),['README.md',odd,'ui/app.js'].sort());
 rmSync(join(root,'README.md'));assert.ok(detectChanges(root).includes('README.md'));
}));
test('Git base uses merge-base and includes local edits; rename keeps both paths',()=>repository((root,git)=>{
 const base=git('rev-parse','HEAD');
 git('mv','ui/app.js','ui/renamed.js');git('commit','-qm','rename');
 writeFileSync(join(root,'local.mjs'),'new');
 assert.deepEqual(detectChanges(root,base),['local.mjs','ui/app.js','ui/renamed.js']);
 assert.throws(()=>detectChanges(root,'--help'),/Invalid/);
 assert.throws(()=>detectChanges(root,'missing-reference'));
}));
test('dry-run JSON is executable, explains exclusions, and invalid base exits nonzero',()=>{
 const result=spawnSync(process.execPath,['scripts/test-affected.mjs','--files','ui/app.js','--dry-run','--json'],{cwd:projectRoot,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);const plan=JSON.parse(result.stdout);assert.equal(plan.mode,'focused');assert.ok(plan.excluded.length);
 const bad=spawnSync(process.execPath,['scripts/test-affected.mjs','--baseSHA','missing-ref-for-selector-test','--dry-run'],{cwd:projectRoot,encoding:'utf8'});
 assert.equal(bad.status,1);assert.match(bad.stderr,/Cannot resolve requested base/);
});
