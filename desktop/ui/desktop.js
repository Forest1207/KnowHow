/* Additive desktop bootstrap. Never owns application state, model requests,
   routing, input handlers, citation interactions, or persistence. */
(() => {
  'use strict';
  if (document.body.classList.contains('knowhow-desktop')) return;
  document.body.classList.add('knowhow-desktop');
  let status = null;
  let loading = false;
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
  actions.append(refresh, settings, close);
  dialog.append(title, summary, details, actions);
  document.body.append(dialog);

  function localReady() { return status?.mode === 'local' && status?.storage === 'sqlite'; }
  function renderStatus() {
    decorateLocalIdentity();
    summary.textContent = loading ? '正在检查本机服务…' : localReady() ? '本机运行 · SQLite 存储' : '暂时无法确认本机存储状态。请刷新状态后再核实。';
    refresh.disabled = loading;
    settings.hidden = typeof window.openSettingsPanel !== 'function';
    details.replaceChildren();
    const lines = [
      localReady() ? '资料与聊天记录保存在本机应用数据目录。' : '存储状态未确认；此处不代表数据已经保存。',
      '调用模型或文献来源时可能联网，相关问题、上下文或附件内容会发送给所选服务。',
      status?.cloudSync === false ? '未启用云端同步；已有云端资料不会自动导入。' : '云端同步状态未确认；本面板不会导入云端资料。',
      status?.persistentConversations === true ? '支持本地历史对话，关闭应用后可重新打开。' : '历史对话持久化状态未确认。',
      status?.literatureAgent?.enabled === true ? '已启用文献 Agent；可用性取决于服务配置。' : status?.literatureAgent?.enabled === false ? '未启用文献 Agent；文献检索能力以实际配置为准。' : '文献 Agent 状态未确认。',
      status?.arbitraryCodeExecution === false ? '不提供任意代码执行环境；不等同于完整科研计算平台。' : '代码执行能力未确认。'
    ];
    for (const line of lines) details.append(create('li', '', line));
    for (const button of document.querySelectorAll('.desktop-status-button')) {
      const label = localReady() ? '本机存储' : '运行状态';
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
