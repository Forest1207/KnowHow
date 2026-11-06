// Ephemeral localhost ports must not lose appearance/current-conversation
// preferences between launches. Only these non-secret keys are synchronized.
(() => {
  'use strict';
  const keys = new Set(['zhiyu-chat-appearance-v1', 'zhiyu-reading-v1:local-device', 'zhiyu-bulletin-auto-v1:local-device', 'knowhow-research-conversation-v1:local-device']);
  const originalSet = Storage.prototype.setItem, originalRemove = Storage.prototype.removeItem;
  const save = (key, value) => {
    if (!keys.has(key)) return;
    void fetch('/api/desktop/preferences', {method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify({key, value}), keepalive: true}).catch(() => {});
  };
  async function start() {
    try {
      const response = await fetch('/api/desktop/preferences', {cache: 'no-store', signal: AbortSignal.timeout(5000)});
      if (!response.ok) throw Error('preferences unavailable');
      const result = await response.json();
      for (const [key, value] of Object.entries(result.values || {})) if (keys.has(key) && typeof value === 'string') originalSet.call(localStorage, key, value);
    } catch { /* Workspace loading remains available when preferences fail. */ }
    Storage.prototype.setItem = function (key, value) { originalSet.call(this, key, value); if (this === localStorage) save(String(key), String(value)); };
    Storage.prototype.removeItem = function (key) { originalRemove.call(this, key); if (this === localStorage) save(String(key), null); };
    for (const path of ['app.js', 'appearance.js', 'desktop-browser.js', 'desktop-fulltext.js', 'desktop.js']) await new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = path; script.onload = resolve; script.onerror = reject; document.body.append(script);
    });
  }
  void start().catch(() => {
    const notice = document.createElement('p'); notice.textContent = '本地界面加载失败，请关闭后重新打开应用。资料未自动同步或删除。'; notice.setAttribute('role', 'alert'); document.body.append(notice);
  });
})();
