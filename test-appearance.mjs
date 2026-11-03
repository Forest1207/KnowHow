import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const code = readFileSync(new URL('./ui/appearance.js', import.meta.url), 'utf8');
const appearanceKey = 'zhiyu-chat-appearance-v1';
const workspaceKey = 'zhiyu-workspace';
const workspace = JSON.stringify({cards: [{id: 'existing-card', title: 'Keep me'}]});

class Element {
  constructor(dataset = {}) {
    this.dataset = dataset;
    this.attrs = {};
    this.hidden = false;
    this.open = false;
    this.value = '';
    this.textContent = '';
    this.listeners = new Map();
    this.focusCount = 0;
    const classes = new Set();
    this.classList = {
      contains: value => classes.has(value),
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      toggle(value, force = !classes.has(value)) {
        if (force) classes.add(value);
        else classes.delete(value);
        return force;
      },
    };
  }
  addEventListener(type, handler) {
    const handlers = this.listeners.get(type) ?? [];
    handlers.push(handler);
    this.listeners.set(type, handlers);
  }
  dispatch(type, event = {}) {
    const detail = {target: this, ...event};
    this[`on${type}`]?.(detail);
    for (const handler of this.listeners.get(type) ?? []) handler(detail);
  }
  setAttribute(key, value) { this.attrs[key] = value; }
  focus() { this.focusCount++; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  getBoundingClientRect() { return {left: 10, top: 10, right: 110, bottom: 110}; }
}

function fixture({saved = null, dark = false, mobile = false, readBlocked = false, writeBlocked = false} = {}) {
  const memory = new Map([[workspaceKey, workspace]]);
  if (saved !== null) memory.set(appearanceKey, saved);
  const reads = [];
  const writes = [];
  const ids = Object.fromEntries([
    'themeSelect', 'appearanceStorage', 'sidebar', 'menuToggle', 'sidebarShade',
    'closeSidebar', 'accountMenu', 'accountButton', 'openSettings', 'settings',
    'closeSettings', 'connectionsAI', 'settingsBackup', 'backup', 'backupBtn',
  ].map(id => [id, new Element()]));
  ids.appearanceStorage.hidden = true;
  ids.accountMenu.hidden = true;
  const settingButtons = ['general', 'ai'].map(setting => new Element({setting}));
  const panels = ['general', 'ai'].map(panel => new Element({panel}));
  const root = new Element();
  const body = new Element();
  const document = new Element();
  Object.assign(document, {
    documentElement: root,
    body,
    querySelector(selector) {
      assert.ok(selector.startsWith('#') && ids[selector.slice(1)], `Unexpected DOM access: ${selector}`);
      return ids[selector.slice(1)];
    },
    querySelectorAll(selector) {
      if (selector === '[data-setting]') return settingButtons;
      if (selector === '[data-panel]') return panels;
      assert.fail(`Unexpected DOM query: ${selector}`);
    },
  });
  function mediaQuery(matches) {
    const media = new Element();
    media.matches = matches;
    media.change = value => {
      media.matches = value;
      media.dispatch('change', {matches: value});
    };
    return media;
  }
  const colorScheme = mediaQuery(dark);
  const viewport = mediaQuery(mobile);
  let providerLoads = 0;
  const window = {loadAIProviders() { providerLoads++; }};
  const storage = {readBlocked, writeBlocked};
  vm.runInNewContext(code, {
    document,
    window,
    localStorage: {
      getItem(key) {
        reads.push(key);
        if (storage.readBlocked) throw new Error('Storage read unavailable');
        return memory.get(key) ?? null;
      },
      setItem(key, value) {
        if (storage.writeBlocked) throw new Error('Storage write unavailable');
        writes.push([key, value]);
        memory.set(key, value);
      },
    },
    matchMedia(query) {
      if (query === '(prefers-color-scheme: dark)') return colorScheme;
      if (query === '(max-width: 760px)') return viewport;
      assert.fail(`Unexpected media query: ${query}`);
    },
    fetch() { assert.fail('Appearance must not call workspace APIs'); },
    render() { assert.fail('Appearance must not rerender workspace data'); },
  });
  return {
    ids, root, body, document, window, settingButtons, panels, colorScheme, viewport,
    memory, reads, writes, storage, providerLoads: () => providerLoads,
    chooseTheme(value) {
      ids.themeSelect.value = value;
      ids.themeSelect.dispatch('change');
    },
  };
}

function assertTheme(f, selected, applied) {
  assert.equal(f.ids.themeSelect.value, selected);
  assert.equal(f.root.dataset.theme, applied);
}

function assertSidebar(f, open, shadeVisible = false) {
  assert.equal(f.ids.sidebar.inert, !open);
  assert.equal(f.ids.menuToggle.attrs['aria-expanded'], String(open));
  assert.equal(f.ids.sidebarShade.hidden, !shadeVisible);
}

test('default system theme follows the current OS preference without writing storage', () => {
  for (const dark of [false, true]) {
    const f = fixture({dark});
    assertTheme(f, 'system', dark ? 'dark' : 'light');
    assert.deepEqual(f.reads, [appearanceKey]);
    assert.deepEqual(f.writes, []);
  }
});

test('all supported theme choices apply, persist as strings, and survive reload', () => {
  for (const dark of [false, true]) {
    const f = fixture({dark});
    for (const theme of ['light', 'dark', 'system']) {
      const applied = theme === 'system' ? (dark ? 'dark' : 'light') : theme;
      f.chooseTheme(theme);
      assertTheme(f, theme, applied);
      assert.equal(f.memory.get(appearanceKey), theme);
      assert.equal(f.ids.appearanceStorage.hidden, true);
      const reloaded = fixture({saved: f.memory.get(appearanceKey), dark});
      assertTheme(reloaded, theme, applied);
      assert.deepEqual(reloaded.writes, []);
    }
    assert.deepEqual(f.writes, ['light', 'dark', 'system'].map(theme => [appearanceKey, theme]));
  }
});

test('invalid saved values and legacy appearance objects safely fall back to system', () => {
  for (const saved of ['', 'broken', 'null', '[]', 'art', 'DARK', ' dark ', '__proto__',
    '{"layout":"gallery","theme":"dark","accent":"#c59af7"}']) {
    for (const dark of [false, true]) {
      const f = fixture({saved, dark});
      assertTheme(f, 'system', dark ? 'dark' : 'light');
      assert.equal(f.memory.get(appearanceKey), saved);
      assert.deepEqual(f.writes, []);
    }
  }
});

test('unavailable storage reads do not prevent initialization or later theme selection', () => {
  const f = fixture({saved: 'light', dark: true, readBlocked: true});
  assertTheme(f, 'system', 'dark');
  f.chooseTheme('light');
  assertTheme(f, 'light', 'light');
  assert.equal(f.memory.get(appearanceKey), 'light');
  assert.deepEqual(f.writes, [[appearanceKey, 'light']]);
});

test('failed persistence still applies the theme and a successful retry clears the warning', () => {
  const f = fixture({saved: 'light', writeBlocked: true});
  f.chooseTheme('dark');
  assertTheme(f, 'dark', 'dark');
  assert.equal(f.memory.get(appearanceKey), 'light');
  assert.deepEqual(f.writes, []);
  assert.equal(f.ids.appearanceStorage.hidden, false);
  assert.match(f.ids.appearanceStorage.textContent, /无法记住外观设置/);
  f.storage.writeBlocked = false;
  f.chooseTheme('system');
  assertTheme(f, 'system', 'light');
  assert.equal(f.memory.get(appearanceKey), 'system');
  assert.equal(f.ids.appearanceStorage.hidden, true);
});

test('system preference changes update system mode while preserving explicit choices', () => {
  const f = fixture();
  f.colorScheme.change(true);
  assertTheme(f, 'system', 'dark');
  f.colorScheme.change(false);
  assertTheme(f, 'system', 'light');
  assert.deepEqual(f.writes, []);
  for (const theme of ['light', 'dark']) {
    f.chooseTheme(theme);
    const writes = f.writes.length;
    f.colorScheme.change(true);
    assertTheme(f, theme, theme);
    f.colorScheme.change(false);
    assertTheme(f, theme, theme);
    assert.equal(f.writes.length, writes);
  }
  f.colorScheme.change(true);
  f.chooseTheme('system');
  assertTheme(f, 'system', 'dark');
});

test('desktop sidebar toggles accessibility state and close returns focus to its trigger', () => {
  const f = fixture();
  assertSidebar(f, true);
  f.ids.menuToggle.dispatch('click');
  assertSidebar(f, false);
  assert.equal(f.body.classList.contains('sidebar-collapsed'), true);
  f.ids.menuToggle.dispatch('click');
  assertSidebar(f, true);
  f.ids.closeSidebar.dispatch('click');
  assertSidebar(f, false);
  assert.equal(f.ids.menuToggle.focusCount, 1);
});

test('mobile sidebar dismisses via shade, Escape, public close helper, and viewport changes', () => {
  const f = fixture({mobile: true});
  assertSidebar(f, false);
  for (const close of [
    () => f.ids.sidebarShade.dispatch('click'),
    () => f.document.dispatch('keydown', {key: 'Escape'}),
    () => f.window.closeMobileSidebar(),
    () => f.ids.closeSidebar.dispatch('click'),
  ]) {
    f.ids.menuToggle.dispatch('click');
    assertSidebar(f, true, true);
    close();
    assertSidebar(f, false);
    assert.equal(f.body.classList.contains('sidebar-open'), false);
  }
  f.ids.menuToggle.dispatch('click');
  f.viewport.change(false);
  assertSidebar(f, true);
  assert.equal(f.body.classList.contains('sidebar-open'), false);
  f.viewport.change(true);
  assertSidebar(f, false);
});

test('account menu supports focus, outside click, Escape, and opening settings', () => {
  const f = fixture();
  const openAccount = () => f.ids.accountButton.dispatch('click');
  openAccount();
  assert.equal(f.ids.accountMenu.hidden, false);
  assert.equal(f.ids.accountButton.attrs['aria-expanded'], 'true');
  assert.equal(f.ids.openSettings.focusCount, 1);
  f.document.dispatch('click', {target: {closest: selector => selector === '.account-area'}});
  assert.equal(f.ids.accountMenu.hidden, false);
  f.document.dispatch('click', {target: {closest: () => null}});
  assert.equal(f.ids.accountMenu.hidden, true);
  assert.equal(f.ids.accountButton.attrs['aria-expanded'], 'false');
  openAccount();
  f.document.dispatch('keydown', {key: 'Escape'});
  assert.equal(f.ids.accountMenu.hidden, true);
  openAccount();
  f.ids.openSettings.dispatch('click');
  assert.equal(f.ids.accountMenu.hidden, true);
  assert.equal(f.ids.settings.open, true);
  f.ids.closeSettings.dispatch('click');
  assert.equal(f.ids.settings.open, false);
});

test('settings panel selection and modal dismissal preserve current navigation behavior', () => {
  const f = fixture();
  f.window.openSettingsPanel('ai');
  assert.equal(f.ids.settings.open, true);
  assert.equal(f.providerLoads(), 1);
  for (const button of f.settingButtons) {
    const active = button.dataset.setting === 'ai';
    assert.equal(button.classList.contains('active'), active);
    assert.equal(button.attrs['aria-current'], active ? 'page' : 'false');
  }
  for (const panel of f.panels) assert.equal(panel.hidden, panel.dataset.panel !== 'ai');
  f.settingButtons[0].dispatch('click');
  assert.equal(f.panels[0].hidden, false);
  assert.equal(f.panels[1].hidden, true);
  f.ids.connectionsAI.dispatch('click');
  assert.equal(f.providerLoads(), 2);
  assert.equal(f.panels[1].hidden, false);
  f.ids.settings.dispatch('click', {clientX: 50, clientY: 50});
  assert.equal(f.ids.settings.open, true);
  f.ids.settings.dispatch('click', {target: f.ids.themeSelect, clientX: 0, clientY: 0});
  assert.equal(f.ids.settings.open, true);
  f.ids.settings.dispatch('click', {clientX: 0, clientY: 0});
  assert.equal(f.ids.settings.open, false);
  f.window.openSettingsPanel();
  f.ids.settingsBackup.dispatch('click');
  assert.equal(f.ids.settings.open, false);
  assert.equal(f.ids.backup.open, true);
  f.ids.accountButton.dispatch('click');
  f.ids.backupBtn.dispatch('click');
  assert.equal(f.ids.accountMenu.hidden, true);
});

test('appearance and navigation changes never mutate workspace data or the draft DOM', () => {
  assert.doesNotMatch(code, /fetch\s*\(|render\s*\(|replaceChildren\s*\(|#fields|#editForm|zhiyu-workspace/);
  const f = fixture({mobile: true});
  for (const theme of ['light', 'dark', 'system']) f.chooseTheme(theme);
  f.colorScheme.change(true);
  f.ids.menuToggle.dispatch('click');
  f.ids.sidebarShade.dispatch('click');
  f.ids.accountButton.dispatch('click');
  f.ids.openSettings.dispatch('click');
  f.ids.closeSettings.dispatch('click');
  assert.equal(f.memory.get(workspaceKey), workspace);
  assert.deepEqual([...f.memory.keys()].sort(), [appearanceKey, workspaceKey].sort());
  assert.deepEqual(f.reads, [appearanceKey]);
  assert.ok(f.writes.every(([key]) => key === appearanceKey));
  assert.equal(f.root.dataset.layout, undefined);
});
