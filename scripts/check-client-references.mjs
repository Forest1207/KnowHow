// Check the complete host application, including functions injected from UI modules.
import {readFile} from 'node:fs/promises';
import {Linter} from 'eslint';
import globals from 'globals';
const read=name=>readFile(new URL('../ui/'+name,import.meta.url),'utf8');
const source=(await read('app.js')).replace('// @project-ui',await read('projects.js')).replace('// @whiteboard-ui',await read('whiteboard.js'));
const messages=new Linter().verify(source,{languageOptions:{ecmaVersion:'latest',sourceType:'script',globals:{...globals.browser,...globals.es2025}},rules:{'no-undef':'error'}});
for(const message of messages)console.error(`${message.line}:${message.column} ${message.message}`);
if(messages.length)process.exitCode=1;
else console.log('Complete client: no undefined references');
