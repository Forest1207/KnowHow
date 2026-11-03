#!/usr/bin/env node
import {execFileSync, spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {resolve, relative, isAbsolute, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {impactRules} from './test-impact-map.mjs';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const unique = xs => [...new Set(xs)].sort();
export function listTests(root = projectRoot) {
  return readdirSync(root).filter(p => /^test-.*\.mjs$/.test(p)).sort();
}
export function normalizeFile(file, root = projectRoot) {
  if (!file || file.includes('\0')) throw new Error('Invalid empty/NUL file path');
  const p = relative(root, resolve(root, file)).split(sep).join('/');
  if (!p || p === '..' || p.startsWith('../') || isAbsolute(p)) throw new Error(`File is outside project: ${JSON.stringify(file)}`);
  return p;
}
export function selectTests(files, allTests, rules = impactRules) {
  const included = new Map(), changes = [], fullReasons = [];
  const include = (test, reason) => included.set(test, [...(included.get(test) || []), reason]);
  for (const file of unique(files)) {
    // Changed tests select themselves. Deleted/renamed-away tests require a full
    // run because their lost coverage cannot be inferred from their new names.
    if (/^test-.*\.mjs$/.test(file) && allTests.includes(file)) {
      include(file, `${file}: changed test`); changes.push({file, reason:'changed test'}); continue;
    }
    const rule = rules.find(rule => rule.matches(file));
    const reason = `${file}: ${rule?.name || 'unmapped path; conservative full regression'}`;
    changes.push({file, reason:rule?.name || 'unmapped path; conservative full regression'});
    if (!rule || rule.full) fullReasons.push(reason);
    else for (const test of rule.tests) {
      if (!allTests.includes(test)) fullReasons.push(`${file}: mapped test is missing: ${test}`);
      else include(test, reason);
    }
  }
  if (fullReasons.length) for (const test of allTests) include(test, fullReasons.join('; '));
  return {mode:fullReasons.length ? 'full' : 'focused', changes, fullReasons,
    selected:[...included].sort(([a],[b])=>a.localeCompare(b)).map(([test,reasons])=>({test,reasons:unique(reasons)})),
    excluded:allTests.filter(test=>!included.has(test)).map(test=>({test,reason:files.length ? 'outside reviewed impact map for these changes (not proof of no dependency)' : 'no changed files detected'}))};
}
function git(root, args) {
  return execFileSync('git', args, {cwd:root, encoding:'utf8', stdio:['ignore','pipe','pipe'], maxBuffer:16*1024*1024});
}
export function detectChanges(root = projectRoot, baseSHA) {
  // NUL-delimited output preserves whitespace, newlines and shell metacharacters.
  // Disable rename detection so both old and new paths participate in selection.
  git(root, ['rev-parse','--show-toplevel']);
  let base = 'HEAD';
  if (baseSHA !== undefined) {
    if (!baseSHA || baseSHA.startsWith('-')) throw new Error('Invalid --baseSHA reference');
    const commit = git(root, ['rev-parse','--verify','--end-of-options',`${baseSHA}^{commit}`]).trim();
    base = git(root, ['merge-base',commit,'HEAD']).trim();
  }
  const tracked = git(root, ['diff','--name-only','-z','--no-renames',base,'--','.']);
  const untracked = git(root, ['ls-files','--others','--exclude-standard','-z','--','.']);
  return unique((tracked+untracked).split('\0').filter(Boolean).map(p=>normalizeFile(p,root)));
}
export function parseArgs(args) {
  const options = {dryRun:false, json:false, files:[]};
  for (let i=0; i<args.length; i++) {
    const arg=args[i];
    if (arg==='--dry-run') options.dryRun=true;
    else if (arg==='--json') options.json=true;
    else if (arg==='--help' || arg==='-h') options.help=true;
    else if (arg==='--baseSHA' || arg==='--base') {
      if (!args[i+1] || args[i+1].startsWith('--')) throw new Error(`${arg} requires a reference`);
      options.baseSHA=args[++i];
    } else if (arg.startsWith('--baseSHA=')) options.baseSHA=arg.slice(10);
    else if (arg==='--files') {
      const before=options.files.length;
      while(args[i+1] && !args[i+1].startsWith('--')) options.files.push(args[++i]);
      if(before===options.files.length) throw new Error('--files requires at least one path');
    } else if (arg==='--file') {
      if (!args[i+1]) throw new Error('--file requires a path');
      options.files.push(args[++i]);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if(options.files.length && options.baseSHA!==undefined) throw new Error('Choose --files or --baseSHA, not both');
  return options;
}
export function main(args=process.argv.slice(2)) {
  const options=parseArgs(args);
  if(options.help) {
    console.log('Usage: npm run test:affected -- [--baseSHA REF | --files PATH ...] [--dry-run] [--json]\nDefault: HEAD + staged/unstaged + untracked (excluding Git-ignored files).\n--baseSHA: merge-base with HEAD plus working-tree changes. --files: explicit scope only.\nUnknown/shared/security/schema/dependency changes run the full current test-*.mjs suite.\n--json prints the plan; use --dry-run to avoid running tests. No live/deployment commands.');
    return 0;
  }
  const tests=listTests();
  let plan;
  if(options.files.length) plan=selectTests(options.files.map(p=>normalizeFile(p)),tests);
  else {
    try {plan=selectTests(detectChanges(projectRoot,options.baseSHA),tests);}
    catch(error) {
      // An explicit invalid base is a user error, not an apparently successful
      // empty selection. Missing Git metadata defaults to a full test run.
      if(options.baseSHA!==undefined) throw new Error(`Cannot resolve requested base: ${error.message}`);
      plan=selectTests(['<git-change-detection-unavailable>'],tests);
    }
  }
  if(options.json) console.log(JSON.stringify(plan,null,2));
  else {
    console.log(`Test scope: ${plan.mode}${options.files.length ? ' (explicit files only)' : ''}`);
    for(const change of plan.changes) console.log(`  ${JSON.stringify(change.file)}: ${change.reason}`);
    for(const {test,reasons} of plan.selected) console.log(`  INCLUDE ${test}: ${reasons.join('; ')}`);
    for(const {test,reason} of plan.excluded) console.log(`  EXCLUDE ${test}: ${reason}`);
    if(!plan.selected.length) console.log('No test execution needed for the detected scope.');
  }
  if(options.dryRun || !plan.selected.length) return 0;
  // Never interpolate paths into a shell command. Fixed suite membership also
  // ensures a changed filename cannot become a Node option.
  const child=spawnSync(process.execPath,['--test',...plan.selected.map(({test})=>resolve(projectRoot,test))],{cwd:projectRoot,stdio:'inherit',shell:false});
  if(child.error) throw child.error;
  return child.status ?? 1;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {process.exitCode=main();} catch(error) {console.error(`test:affected: ${error.message}`);process.exitCode=1;}
}
