import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import postcss from 'postcss';
test('workbench styles use core responsive breakpoints and centralized colors',async()=>{
 for(const name of await readdir('ui/styles')){
  if(!name.endsWith('.css'))continue;
  const source=await readFile('ui/styles/'+name,'utf8'),root=postcss.parse(source);
  root.walkAtRules('media',rule=>{for(const match of rule.params.matchAll(/(?:min|max)-width\s*:\s*(\d+)px/g))assert.ok([640,900,901,1200].includes(Number(match[1])),name+': '+rule.params)});
  if(name!=='tokens.css')root.walkDecls(decl=>assert.doesNotMatch(decl.value,/#[\da-f]{3,8}\b/i,name+': '+decl.prop));
 }
});
test('home canonical and social image remain build-configured',async()=>{
 const source=await readFile('ui/home.html','utf8');assert.match(source,/__KNOWHOW_CANONICAL__/);assert.match(source,/__KNOWHOW_SOCIAL_IMAGE__/);
});
