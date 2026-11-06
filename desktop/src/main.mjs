import {app, BrowserWindow, WebContentsView, session, safeStorage, dialog, shell} from 'electron';
import {existsSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), desktop = join(here, '..');
let service, window, browser, quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => { if (service && !quitting) { event.preventDefault(); quitting = true; void Promise.resolve(browser?.close()).then(() => service.close()).finally(() => app.quit()); } });
  // Electron waits for ESM entry evaluation before emitting ready. Register the
  // async startup without top-level await so that the entry can finish loading.
  void start();
}
async function start() {
  try {
    await app.whenReady();
    // Catch module initialization errors as well as native startup failures.
    const [{startLocalServer}, {secureSession, externalURL}, {createKeyVault}, {createEmbeddedBrowser}] = await Promise.all([
      import('./server.mjs'), import('./window-security.mjs'), import('./key-vault.mjs'), import('./browser.mjs'),
    ]);
    const dataDir = join(app.getPath('userData'), 'workspace');
    mkdirSync(dataDir, {recursive: true, mode: 0o700});
    const keyVault = createKeyVault({directory: dataDir, safeStorage, confirmRecovery: async () => {
      const answer = await dialog.showMessageBox(window, {type: 'warning', message: '重新建立本机 API 密钥存储？', detail: '当前系统无法解密旧密钥。本地资料和聊天仍可使用。继续会先保留旧受保护密钥及加密服务配置的备份，再生成新的密钥存储；你需要在 AI 服务设置中逐个重新输入 API Key。不会删除资料或上传备份。', buttons: ['取消，保留现状', '备份并重新建立'], defaultId: 0, cancelId: 0});
      return answer.response === 1;
    }});
    // Optional Python is bundled at this fixed location, never discovered from PATH
    // and never auto-installed. A missing engine keeps built-in research available.
    const python = join(app.isPackaged ? process.resourcesPath : join(desktop, 'vendor'), 'literature-runtime', process.platform === 'win32' ? 'python.exe' : 'bin/python');
    const serviceDir = app.isPackaged ? join(process.resourcesPath, 'literature-agent') : join(desktop, '../services/literature-agent');
    service = await startLocalServer({dataDir, buildDir: join(desktop, 'build'), encryptionKey: keyVault.load().key, keyStorage: keyVault, openExternal: external, browser: {snapshot: () => browser?.snapshot(), command: input => browser?.command(input)}, ...(existsSync(python) && existsSync(serviceDir) ? {python, serviceDir} : {})});
    const partition = session.fromPartition('knowhow-desktop');
    window = new BrowserWindow({title: '知域 · 本地研究工作台', width: 1380, height: 920, minWidth: 900, minHeight: 640, backgroundColor: '#f7f6f1', webPreferences: {session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, allowRunningInsecureContent: false, spellcheck: false}});
    secureSession(partition, window, service);
    browser = await createEmbeddedBrowser({window, partition: 'persist:knowhow-browser', WebContentsView, dialog, tempDir: join(dataDir, 'browser-downloads')});
    window.on('closed', () => { void browser.close(); });
    let externalPending = false;
    async function external(url) {
      const target = externalURL(url);
      if (!target) return {opened: false, reason: 'failed'};
      if (externalPending) return {opened: false, reason: 'busy'};
      externalPending = true;
      try {
        const answer = await dialog.showMessageBox(window, {type: 'question', message: '在系统浏览器打开这个链接？', detail: target, buttons: ['取消', '打开'], defaultId: 0, cancelId: 0});
        if (answer.response !== 1) return {opened: false, reason: 'cancelled'};
        await shell.openExternal(target);
        return {opened: true, reason: 'opened'};
      } catch { return {opened: false, reason: 'failed'}; }
      finally { externalPending = false; }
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
}
