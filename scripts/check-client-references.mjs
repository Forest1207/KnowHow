// Check real ESM source files. Build-time concatenation is no longer a hidden scope.
import {readFile,readdir} from 'node:fs/promises';
import {Linter} from 'eslint';
import globals from 'globals';
const files=[];
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())await walk(p);else if(/\.(js|mjs|jsx)$/.test(p)&&!p.endsWith('.test.mjs'))files.push(p)}}
await walk('ui');let count=0;
for(const file of files){const source=await readFile(file,'utf8');const messages=new Linter().verify(source,{languageOptions:{ecmaVersion:'latest',sourceType:'module',parserOptions:{ecmaFeatures:{jsx:true}},globals:{...globals.browser,...globals.es2025,__WHITEBOARD_CSS__:'readonly'}},rules:{'no-undef':'error'}});for(const m of messages){count++;console.error(`${file}:${m.line}:${m.column} ${m.message}`)}}
if(count)process.exitCode=1;else console.log('ESM client: no undefined references across '+files.length+' modules');
