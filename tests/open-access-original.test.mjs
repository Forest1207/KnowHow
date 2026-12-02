import test from 'node:test';
import assert from 'node:assert/strict';
import {openAccessTargets,downloadOpenAccessPdf} from '../lib/open-access.mjs';
const metadata=()=>new Response('{}');
test('no open version is distinct from source failure',async()=>{
 const c={doi:'10.1234/example'};
 assert.deepEqual((await openAccessTargets(c,{fetchImpl:metadata})).targets,[]);
 await assert.rejects(openAccessTargets(c,{fetchImpl:()=>new Response('busy',{status:503})}),/访问失败/);
});
test('availability lookup uses metadata only; saving validates actual bytes',async()=>{
 const c={arxiv:'2401.01234'},url='https://arxiv.org/pdf/2401.01234.pdf';
 const {targets}=await openAccessTargets(c,{fetchImpl:metadata});assert.deepEqual(targets,[url]);
 const download=await downloadOpenAccessPdf(c,{fetchImpl:u=>String(u)===url?new Response('%PDF-1.7'):metadata()});
 assert.equal(new TextDecoder().decode(download.bytes),'%PDF-1.7');
 await assert.rejects(downloadOpenAccessPdf(c,{fetchImpl:u=>String(u)===url?new Response('<html>'):metadata()}),/PDF/);
});
