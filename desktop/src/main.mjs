import {app, BrowserWindow, session, safeStorage, dialog, shell} from 'electron';
import {randomBytes} from 'node:crypto';
import {readFileSync, writeFileSync, existsSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startLocalServer} from './server.mjs';
import {secureSession} from './window-security.mjs';
const here = dirname(fileURLToPath(import.meta.url)), desktop = join(here, '..');
let service, window, quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  await app.whenReady();
  const dataDir = join(app.getPath('userData'), 'workspace');
  mkdirSync(dataDir, {recursive: true, mode: 0o700});
  function encryptionKey() {
    if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) return '';
    const path = join(dataDir, 'provider-key.os-protected');
    if (existsSync(path)) {
      const key = safeStorage.decryptString(readFileSync(path));
      if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid protected key');
      return key;
    }
    const key = randomBytes(32).toString('hex');
    writeFileSync(path, safeStorage.encryptString(key), {mode: 0o600, flag: 'wx'});
    return key;
  }
  try {
    // Optional Python is bundled at this fixed location, never discovered from PATH
    // and never auto-installed. A missing engine keeps built-in research available.
    const python = join(app.isPackaged ? process.resourcesPath : join(desktop, 'vendor'), 'literature-runtime', process.platform === 'win32' ? 'python.exe' : 'bin/python');
    const serviceDir = app.isPackaged ? join(process.resourcesPath, 'literature-agent') : join(desktop, '../services/literature-agent');
    service = await startLocalServer({dataDir, buildDir: join(desktop, 'build'), encryptionKey: encryptionKey(), ...(existsSync(python) && existsSync(serviceDir) ? {python, serviceDir} : {})});
    const partition = session.fromPartition('knowhow-desktop');
    window = new BrowserWindow({title: '知域 · 本地研究工作台', width: 1380, height: 920, minWidth: 900, minHeight: 640, backgroundColor: '#f7f6f1', webPreferences: {session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, allowRunningInsecureContent: false, spellcheck: false}});
    secureSession(partition, window, service);
    async function external(url) {
      let target; try { target = new URL(url); } catch { return; }
      if (target.protocol !== 'https:' || target.username || target.password) return;
      const answer = await dialog.showMessageBox(window, {type: 'question', message: '在系统浏览器打开这个链接？', detail: target.href.slice(0, 2000), buttons: ['取消', '打开'], defaultId: 0, cancelId: 0});
      if (answer.response === 1) await shell.openExternal(target.href);
    }
    window.webContents.setWindowOpenHandler(({url}) => { void external(url); return {action: 'deny'}; });
    window.webContents.on('will-navigate', (event, url) => { if (new URL(url).origin !== service.origin) { event.preventDefault(); void external(url); } });
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.webContents.on('will-prevent-unload', async event => { const answer = await dialog.showMessageBox(window, {message: '页面有未保存的修改，仍要关闭？', buttons: ['取消', '关闭'], defaultId: 0}); if (answer.response === 1) event.preventDefault(); });
    await window.loadURL(service.origin + '/#subscriptions');
  } catch {
    dialog.showErrorBox('知域暂时无法启动', '本地工作区或系统密钥存储初始化失败。未修改云端资料；请保留本地数据目录后检查安装。');
    app.quit();
  }
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => { if (service && !quitting) { event.preventDefault(); quitting = true; void service.close().finally(() => app.quit()); } });
}
