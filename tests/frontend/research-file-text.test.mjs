import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {researchPage} from '../../lib/research-file-text.mjs';
import {fileText} from '../../lib/research-ai.mjs';
import {uploadChatFile} from '../../lib/research-files.mjs';
import {extractPDF} from '../../lib/ai-attachments.mjs';

// PDF.js uses the newer typed-array hex API missing from Node 22/24.
if (!Uint8Array.prototype.toHex) {
  Object.defineProperty(Uint8Array.prototype, 'toHex', {configurable: true, value() {return Buffer.from(this).toString('hex')}});
  after(() => {delete Uint8Array.prototype.toHex});
}

const bytes = text => new TextEncoder().encode(text);
function paper(count) {
  const ids = Array.from({length: count}, (_, i) => 4 + i * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + ids.map(id => id + ' 0 R').join(' ') + '] /Count ' + count + ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  for (const [i, id] of ids.entries()) {
    const content = 'BT /F1 12 Tf 60 700 Td (Finding ' + (i + 1) + '.) Tj ET';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id + 1)+' 0 R >>',
      '<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream');
  }
  let source = '%PDF-1.4\n';
  const offsets = [];
  for (const [i, object] of objects.entries()) {
    offsets.push(String(source.length).padStart(10,'0')+' 00000 n \n');
    source += (i + 1)+' 0 obj\n'+object+'\nendobj\n';
  }
  const size = objects.length + 1;
  return bytes(source+'xref\n0 '+size+'\n0000000000 65535 f \n'+offsets.join('')+'trailer\n<< /Size '+size+' /Root 1 0 R >>\nstartxref\n'+source.length+'\n%%EOF\n');
}

async function upload(body, name, extract = extractPDF) {
  let stored;
  const env = {
    BUCKET: {put: async () => {}},
    DB: {prepare: () => ({bind: (...args) => ({run: async () => {stored = args}})})}
  };
  const request = new Request('https://example.org/', {method:'POST', body, headers:{'x-filename':name}});
  const result = await uploadChatFile(request, env, 'owner', extract, async () => {});
  assert.equal(stored[5], result.text);
  assert.deepEqual(JSON.parse(stored[6]),result.pages);
  assert.ok(result.text.length <= 72000);
  assert.equal(new Set(result.pages.map(p => p.contextId)).size,result.pages.length);
  for (const p of result.pages) {
    assert.match(p.contextId,/^pqac-[A-Za-z0-9_-]{1,120}$/);
    assert.ok(p.excerpt.length && p.excerpt.length <= 4000);
    assert.ok(result.text.includes(p.excerpt));
  }
  return result;
}

test('both chat paths preserve a complete 14-page PDF with original page labels', async () => {
  const pdf = paper(14);
  const legacy = await fileText(pdf,'paper.pdf',extractPDF);
  const persisted = await upload(pdf,'paper.pdf');
  assert.equal(legacy.truncated,false);
  assert.equal(persisted.truncated,false);
  assert.equal(legacy.text,persisted.text);
  assert.match(legacy.text,/\[第 14 页\]\nFinding 14\./);
});

test('oversize papers sample up to sixty real pages including the end while other analysis still rejects them', async () => {
  const pdf = paper(125);
  await assert.rejects(extractPDF(pdf),/超过 60 页/);
  const result = await upload(pdf,'large.pdf');
  assert.equal(result.truncated,true);
  assert.equal(result.pages.length,60);
  assert.equal(result.pages[0].page,1);
  assert.equal(result.pages.at(-1).page,125);
  for (const p of result.pages) assert.equal(p.excerpt,'Finding '+p.page+'.');
});

test('a large paper budgets headings and distributes available text across the document', async () => {
  const pageTexts = Array.from({length:60},(_,i)=>({page:i+1,text:'开篇'+i+'x'.repeat(3000)+'结论'+i}));
  const result = await upload(bytes('%PDF-'),'paper.pdf',async()=>({pageTexts}));
  assert.equal(result.truncated,true);
  assert.equal(new Set(result.pages.map(p=>p.page)).size,60);
  assert.ok(result.text.includes('结论59'));
  for (const p of result.pages) assert.ok(pageTexts[p.page-1].text.includes(p.excerpt));
});

test('long text files preserve complete excerpts and do not drop results after four thousand characters',async()=>{
  const source = 'a'.repeat(3999)+'🪐'+'b'.repeat(16000)+'\nConclusion: p < 0.05, n > 30';
  const file = await upload(bytes(source),'paper.txt');
  assert.equal(file.truncated,false);
  assert.equal(file.text,source);
  assert.ok(file.pages.every(p=>p.page===null&&p.excerpt.isWellFormed()));
  assert.equal(file.pages.map(p=>p.excerpt).join(''),source);
});

test('oversize plain text samples the beginning, middle and end without inventing a continuous quotation',async()=>{
  const source = 'Start'+'a'.repeat(80000)+'Middle'+'b'.repeat(80000)+'Finish';
  const file = await upload(bytes(source),'paper.md');
  assert.equal(file.truncated,true);
  assert.match(file.text,/^Start.*Middle.*Finish$/s);
  assert.ok(file.pages.every(p=>source.includes(p.excerpt)));
  assert.equal((await fileText(bytes(source),'paper.md',extractPDF)).text,file.text);
});

test('empty or invalid attachments do not reach storage',async()=>{
  await assert.rejects(upload(bytes('  '),'paper.txt'),/没有可提取/);
  await assert.rejects(upload(new Uint8Array([255]),'paper.txt'),/UTF-8/);
});

test('even a single unusually dense page remains bounded and supports verbatim quotes',async()=>{
  const original = 'begin'+'x'.repeat(100000)+'center'+'x'.repeat(100000)+'end';
  const page = researchPage(19,original);
  assert.ok(page.text.length <= 72000);
  const file = await upload(bytes('%PDF-'),'large.pdf',async()=>({pageTexts:[page]}));
  assert.equal(file.truncated,true);
  assert.match(file.text,/begin.*center.*end$/s);
  assert.ok(file.pages.every(p=>p.page===19&&original.includes(p.excerpt)));
});
