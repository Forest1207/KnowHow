import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parse} from 'acorn';
import {dialogueEvidence,dialogueMessages} from '../lib/research-dialogue.mjs';

const source=await readFile(new URL('../ui/app.js',import.meta.url),'utf8');
const ast=parse(source,{ecmaVersion:'latest',sourceType:'script'});
const names=['researchSourceText','researchCitationTargets','researchCitationMentions','researchOpenCitation','researchAnswerBody','researchCitation'];
const code=ast.body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>source.slice(n.start,n.end)).join('\n');
class Element {
 constructor(tag,cls='',text=''){this.tag=tag;this.className=cls;this.value=String(text);this.childNodes=[];this.dataset={};this.attributes={};this.isConnected=true;this.classList={add:c=>{this.className+=' '+c},remove:c=>{this.className=this.className.split(' ').filter(x=>x!==c).join(' ')},contains:c=>this.className.split(' ').includes(c)};}
 append(...nodes){for(const node of nodes){node.parentElement=this;this.childNodes.push(node)}}
 set textContent(value){this.value=value;this.childNodes=[]}
 get textContent(){return this.value+this.childNodes.map(n=>n.textContent).join('')}
 setAttribute(k,v){this.attributes[k]=v}
 matches(s){return s[0]==='.'?s.slice(1).split('.').every(c=>this.classList.contains(c)):this.tag===s}
 querySelectorAll(s){return this.childNodes.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)])}
 querySelector(s){return this.querySelectorAll(s)[0]||null}
 closest(s){return this.matches(s)?this:this.parentElement?.closest(s)||null}
 scrollIntoView(){this.scrolled=true}
 focus(){this.focused=true}
}
const el=(...a)=>new Element(...a),btn=(label,onclick,cls='')=>Object.assign(el('button',cls,label),{onclick});
const ctx=vm.createContext({el,btn,webLink:(label,url)=>Object.assign(el('a','',label),{href:url}),document:{createTextNode:t=>el('#text','',t)},researchSourceNames:{europepmc:'Europe PMC'}});
vm.runInContext(code,ctx);
const passages=[{contextId:'pqac-aaaaaaaa',section:'Methods',excerpt:'First exact source paragraph.\n\nSecond sentence.',evidenceLevel:'fulltext_passages'},{contextId:'pqac-bbbbbbbb',section:'Page 7',excerpt:'A distinct source passage.',evidenceLevel:'fulltext_passages'},{contextId:'pqac-cccccccc',section:'Protocol (part 2)',excerpt:'Part 2 belongs to the actual source heading.',evidenceLevel:'fulltext_passages'}];
const citation={number:1,title:'Paper title',source:'EuropePMC',evidenceLevel:'fulltext_passages',passages};
const turn=el('article','research-turn'),sources=el('details','research-answer-sources'),card=ctx.researchCitation(citation);
sources.append(card);turn.append(sources);
const text='First finding [1].\n\nSecond finding [1].';
const mentions=[{number:1,contextIds:['pqac-aaaaaaaa']},{number:1,contextIds:['pqac-bbbbbbbb']}];
const body=ctx.researchAnswerBody(text,new Map([['1',card]]),mentions);turn.append(body);
assert.equal(body.childNodes.length,2);
assert.equal(body.textContent,'First finding [1].Second finding [1].');
assert.ok(!/片段|分块|未记录|仅供核对/.test(card.textContent));
assert.ok(card.textContent.includes('Protocol (part 2)'));
for(const p of passages)assert.equal(card.researchPassages.get(p.contextId).querySelector('.research-evidence-passage-text').textContent,p.excerpt);
const buttons=body.querySelectorAll('.research-citation');buttons[0].onclick();
assert.equal(card.researchMappingNote.textContent,'引用原文');
assert.equal(card.researchPassages.get('pqac-aaaaaaaa').classList.contains('is-current'),true);
assert.equal(card.researchPassages.get('pqac-bbbbbbbb').classList.contains('is-current'),false);
buttons[1].onclick();
assert.equal(card.researchPassages.get('pqac-aaaaaaaa').classList.contains('is-current'),false);
assert.equal(card.researchPassages.get('pqac-bbbbbbbb').classList.contains('is-current'),true);
card.researchReturnButton.onclick();assert.equal(buttons[1].focused,true);
const missing=ctx.researchAnswerBody('Historical finding [1].',new Map([['1',card]]),[]);
missing.querySelector('.research-citation').onclick();assert.equal(card.researchMappingNote.textContent,'文献来源');
assert.equal(card.querySelectorAll('.is-current').length,0);
assert.equal(missing.querySelector('.research-citation').title,'查看文献来源');
const session={id:'s1',candidates:[{...citation,id:'c1'}]},evidence=dialogueEvidence(session);
assert.deepEqual(evidence.records[0].passages.map(p=>[p.contextId,p.section,p.excerpt]),passages.map(p=>[p.contextId,p.section,p.excerpt]));
const messages=dialogueMessages({turns:[]},{question:'Explain these results'},evidence);
assert.match(messages[0].content,/without narrating the retrieval system's paragraph splitting/);
assert.match(messages[0].content,/normal paragraph formatting is welcome/);
assert.equal(await readFile(new URL('../public/app.js',import.meta.url),'utf8'),source);
const html=await readFile(new URL('../lib/ui.ts',import.meta.url),'utf8'),asset=html.match(/app\.[a-f0-9]{16}\.js/)[0];
assert.equal(await readFile(new URL('../public/'+asset,import.meta.url),'utf8'),source);
console.log('PASS: natural citation labels; exact source text/sections/IDs; separate same-paper citations; repeated selection, return and unmapped historical citations; dialogue prompt; synchronized UI assets.');
