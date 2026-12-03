import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {Window} from 'happy-dom';
await test('bundled login boots with versioned assets and cancellation sends no ownership request',async()=>{
 const window=new Window({url:'https://knowhow.test'}),calls=[];
 try {
  const script=await readFile('public/login.js','utf8'),source=await readFile('ui/login.html','utf8'),generated=await readFile('lib/login-ui.ts','utf8');
  const hash=createHash('sha256').update(script).digest('hex').slice(0,8);assert.ok(generated.includes('/login.js?v='+hash));
  window.document.write(source.replace(/<script[^>]*>[\s\S]*?<\/script>/g,''));
  runInNewContext(script,{window,document:window.document,location:window.location,history:window.history,localStorage:window.localStorage,sessionStorage:window.sessionStorage,URL,URLSearchParams,fetch:async(path,options)=>{calls.push([path,options.method]);return new Response(JSON.stringify({bootstrapAvailable:true,chatgptSignedIn:true,passwordEnabled:false}))}});
  await new Promise(resolve=>setTimeout(resolve,30));
  const button=window.document.querySelector('#bootstrapOwner');assert.equal(button.hidden,false);assert.equal(button.disabled,false);button.click();
  const dialog=window.document.querySelector('dialog');assert.ok(dialog.open);dialog.querySelector('button[type=button]').click();await Promise.resolve();
  assert.deepEqual(calls,[['/api/login-config','GET']]);assert.equal(window.document.querySelector('dialog'),null);
 } finally {window.happyDOM.abort()}
});
