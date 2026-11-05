/* Additive desktop bootstrap. Never owns application state, model requests,
   routing, input handlers, citation interactions, or persistence. */
(() => {
  'use strict';
  if (document.body.classList.contains('knowhow-desktop')) return;
  document.body.classList.add('knowhow-desktop');
  let status = null;
  let loading = false;
  let recovering = false;
  const create = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const dialog = create('dialog', 'desktop-status-dialog');
  dialog.id = 'desktopStatusDialog';
  dialog.setAttribute('aria-labelledby', 'desktopStatusTitle');
  const title = create('h2', '', '桌面运行状态');
  title.id = 'desktopStatusTitle';
  const summary = create('p');
  summary.setAttribute('role', 'status');
  const details = create('ul');
  const actions = create('div', 'desktop-status-actions');
  const refresh = create('button', '', '刷新状态');
  refresh.type = 'button';
  refresh.addEventListener('click', () => void readStatus());
  const settings = create('button', '', 'AI 服务设置');
  settings.type = 'button';
  settings.addEventListener('click', () => {
    dialog.close();
    window.openSettingsPanel?.('ai');
  });
  const close = create('button', '', '关闭');
  close.type = 'button';
  close.addEventListener('click', () => dialog.close());
  const recover = create('button', '', '恢复 API 密钥存储');
  recover.id = 'desktopRecoverKeys'; recover.type = 'button'; recover.hidden = true;
  const recoveryMessage = create('p', 'desktop-key-recovery-message');
  recoveryMessage.setAttribute('role', 'status');
  recover.addEventListener('click', async () => {
    if (recovering || status?.keyStorageStatus !== 'recovery_required') return;
    recovering = true; recover.disabled = true; recoveryMessage.textContent = '请在系统确认窗口核对备份和重新输入 API Key 的说明。';
    try {
      const response = await fetch('/api/desktop/key-recovery', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({confirmed: true})});
      if (!response.ok) throw Error('recovery unavailable');
      const result = await response.json();
      recoveryMessage.textContent = result.recovered === true ? '旧密文已保留备份。请打开 AI 服务设置，逐个编辑服务并重新输入 API Key。' : result.reason === 'cancelled' ? '已取消。旧密钥和本地资料保持原状。' : '未完成恢复。没有继续使用旧密钥，请检查本机安全存储后重试。';
      await readStatus();
    } catch { recoveryMessage.textContent = '无法确认恢复结果，请刷新运行状态后核实；本地资料仍可读取。'; }
    finally { recovering = false; recover.disabled = false; }
  });
  actions.append(refresh, settings, recover, close);
  dialog.append(title, summary, details, recoveryMessage, actions);
  document.body.append(dialog);
  const keyBanner = create('div', 'desktop-key-warning'); keyBanner.hidden = true; keyBanner.setAttribute('role', 'alert');
  const keyBannerText = create('span'), keyBannerAction = create('button', '', '查看密钥恢复'); keyBannerAction.type = 'button';
  keyBannerAction.addEventListener('click', () => { renderStatus(); dialog.showModal(); void readStatus(); });
  keyBanner.append(keyBannerText, keyBannerAction);
  document.querySelector('main header')?.after(keyBanner);

  function localReady() { return status?.mode === 'local' && status?.storage === 'sqlite'; }
  function renderStatus() {
    decorateLocalIdentity();
    summary.textContent = loading ? '正在检查本机服务…' : localReady() ? '本机运行 · SQLite 存储' : '暂时无法确认本机存储状态。请刷新状态后再核实。';
    refresh.disabled = loading;
    settings.hidden = typeof window.openSettingsPanel !== 'function';
    recover.hidden = status?.keyStorageStatus !== 'recovery_required'; recover.disabled = recovering;
    keyBanner.hidden = !(status?.keyStorageStatus === 'recovery_required' || status?.providersNeedingKeys > 0);
    keyBannerText.textContent = status?.keyStorageStatus === 'recovery_required' ? '旧 API 密钥无法解密。本地资料仍可读取，请先恢复密钥存储再使用 AI。' : `${status?.providersNeedingKeys || 0} 个 AI 服务需要重新填写 API Key，旧密文备份已保留。`;
    details.replaceChildren();
    const lines = [
      localReady() ? '资料与聊天记录保存在本机应用数据目录。' : '存储状态未确认；此处不代表数据已经保存。',
      '调用模型或文献来源时可能联网，相关问题、上下文或附件内容会发送给所选服务。',
      status?.cloudSync === false ? '未启用云端同步；已有云端资料不会自动导入。' : '云端同步状态未确认；本面板不会导入云端资料。',
      status?.persistentConversations === true ? '支持本地历史对话，关闭应用后可重新打开。' : '历史对话持久化状态未确认。',
      status?.literatureAgent?.enabled === true ? '已启用文献 Agent；可用性取决于服务配置。' : status?.literatureAgent?.enabled === false ? '未启用文献 Agent；文献检索能力以实际配置为准。' : '文献 Agent 状态未确认。',
      status?.arbitraryCodeExecution === false ? '不提供任意代码执行环境；不等同于完整科研计算平台。' : '代码执行能力未确认。'
    ];
    if (status?.keyStorageStatus === 'recovery_required') lines.push('当前系统无法解密旧 API 密钥。本地资料和聊天仍可打开；请选择恢复密钥存储，确认保留旧密文备份后再重新填写 API Key。');
    else if (status?.keyStorageStatus === 'unavailable') lines.push('系统安全密钥存储不可用，AI 密钥保存已停用；本地资料仍可使用。');
    if (status?.providersNeedingKeys > 0) lines.push(`${status.providersNeedingKeys} 个 AI 服务需要重新填写 API Key；旧加密配置已保留备份。`);
    for (const line of lines) details.append(create('li', '', line));
    for (const button of document.querySelectorAll('.desktop-status-button')) {
      const label = status?.keyStorageStatus === 'recovery_required' ? '密钥待恢复' : localReady() ? '本机存储' : '运行状态';
      if (button.textContent !== label) button.textContent = label;
      button.dataset.ready = String(localReady());
    }
    for (const note of document.querySelectorAll('.desktop-runtime-note')) {
      const text = localReady() ? '资料与聊天保存在本机 · 模型与文献来源可能联网' : '桌面模式 · 模型与文献来源可能联网；存储状态待确认';
      if (note.textContent !== text) note.textContent = text;
    }
  }
  async function readStatus() {
    if (loading) return;
    loading = true;
    renderStatus();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('/api/desktop/status', { credentials:'same-origin', cache:'no-store', signal:controller.signal });
      if (!response.ok) throw new Error('Status unavailable');
      const data = await response.json();
      status = data && typeof data === 'object' ? data : null;
    } catch { status = null; }
    finally { clearTimeout(timer); loading = false; renderStatus(); }
  }
  function decorateLocalIdentity() {
    const setText = (selector, value) => {
      const node = document.querySelector(selector);
      if (node && node.textContent !== value) node.textContent = value;
    };
    setText('#accountLabel', '本机工作空间');
    setText('#accountName', '本机工作空间');
    setText('#accountEmail', '无需云端账户 · 不自动同步');
    setText('#settings [data-panel="data"] .setting-row > span:first-child', '本机存储');
    setText('#connection', localReady() ? 'SQLite · 本机应用数据' : '本机服务状态待确认');
    const menu = document.querySelector('#accountMenu');
    if (menu && !menu.querySelector('.desktop-account-note')) {
      menu.append(create('p', 'desktop-account-note', '当前使用本机数据，无云端登录、邀请或自动同步。AI 服务仍可单独配置。'));
    }
    if (menu && !menu.querySelector('.desktop-account-status')) {
      const button = create('button', 'desktop-account-status', '本机运行状态 / 密钥恢复'); button.type = 'button';
      button.addEventListener('click', () => { menu.hidden = true; renderStatus(); dialog.showModal(); void readStatus(); });
      menu.append(button);
    }
    if (status?.persistentConversations === true) {
      for (const node of document.querySelectorAll('.research-history-retention')) {
        if (node.textContent !== '对话保存在本机，不自动同步到云端') node.textContent = '对话保存在本机，不自动同步到云端';
      }
    }
  }
  // Prevent the upstream account-menu settings listener from attempting a
  // cloud login-method lookup. Open the existing general panel instead.
  document.querySelector('#openSettings')?.addEventListener('click', event => {
    event.preventDefault(); event.stopImmediatePropagation();
    const menu = document.querySelector('#accountMenu');
    if (menu) menu.hidden = true;
    document.querySelector('#accountButton')?.setAttribute('aria-expanded', 'false');
    window.openSettingsPanel?.('general');
  }, true);
  for (const selector of ['#accountMenu', '#settings']) {
    const node = document.querySelector(selector);
    if (node) new MutationObserver(decorateLocalIdentity).observe(node, {childList:true, subtree:true});
  }
  decorateLocalIdentity();
  function decorate() {
    const page = document.querySelector('#content.research-page');
    decorateLocalIdentity();
    if (!page || document.body.dataset.view !== 'subscriptions') return;
    const toolbar = page.querySelector('.research-toolbar');
    if (toolbar && !toolbar.querySelector('.desktop-status-button')) {
      const button = create('button', 'desktop-status-button', '运行状态');
      button.type = 'button';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', dialog.id);
      button.addEventListener('click', () => { renderStatus(); dialog.showModal(); void readStatus(); });
      toolbar.append(button);
    }
    const hero = page.querySelector('.research-hero');
    if (hero && !hero.querySelector('.desktop-research-intro')) {
      hero.append(create('p', 'desktop-research-intro', '从一个问题开始，结合资料梳理思路、检索文献，并回到原文核查证据。'));
    }
    const dock = page.querySelector('.research-dock');
    if (dock && !dock.querySelector('.desktop-runtime-note')) dock.append(create('p', 'desktop-runtime-note'));
    renderStatus();
  }
  // Observe only app-owned content. Own writes are idempotent, and status dialog
  // is outside this subtree, avoiding feedback loops during progress renders.
  const content = document.querySelector('#content');
  if (content) new MutationObserver(decorate).observe(content, {childList:true, subtree:true});
  decorate();
  void readStatus();
})();
