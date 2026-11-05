// Run with Electron (not node --test). Temporary workspace, no remote requests.
import {app, BrowserWindow, session, safeStorage} from 'electron';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {startLocalServer} from '../src/server.mjs';
import {secureSession} from '../src/window-security.mjs';
const directory = mkdtempSync(join(tmpdir(), 'knowhow-electron-smoke-'));
app.setPath('userData', join(directory, 'shell'));
let server, window;
try {
  await app.whenReady();
  assert.equal(safeStorage.isEncryptionAvailable(), true, 'OS credential protection unavailable');
  const secret = randomBytes(32).toString('hex'); assert.equal(safeStorage.decryptString(safeStorage.encryptString(secret)), secret);
  server = await startLocalServer({dataDir: join(directory, 'workspace'), buildDir: resolve(import.meta.dirname, '../build'), encryptionKey: secret, fetchImpl: async () => { throw Error('unexpected outbound request'); }});
  const partition = session.fromPartition('knowhow-smoke');
  window = new BrowserWindow({show: false, webPreferences: {session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true}});
  secureSession(partition, window, server);
  window.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  await window.loadURL(server.origin + '/#subscriptions');
  const result = await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    let count=0; const timer=setInterval(async()=>{if(++count>100){clearInterval(timer);reject(Error('UI did not become ready'));return;}
      if(document.querySelector('.desktop-status-button')?.textContent==='本机存储'){clearInterval(timer);try{
        const status=await(await fetch('/api/desktop/status')).json();
        const pdf=await import('/pdfjs/pdf.mjs');
        pdf.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.mjs';
        const worker=new pdf.PDFWorker();await worker.promise;worker.destroy();
        resolve({local:status.mode,composer:!!document.querySelector('#researchQuestion'),node:typeof require});
      }catch(error){reject(error);}}
    },50);
  })`);
  assert.deepEqual(result, {local: 'local', composer: true, node: 'undefined'});
  console.log('PASS Electron renderer, private API, PDF worker, OS encryption');
  window.destroy(); await server.close(); app.exit(0);
} catch (error) {
  console.error('Electron smoke failed:', error.message); window?.destroy(); await server?.close(); app.exit(1);
} finally { try { rmSync(directory, {recursive: true, force: true}); } catch {} }
