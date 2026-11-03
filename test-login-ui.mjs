import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// Local DOM-contract tests with synthetic accounts. No live service, invitation, or browser.
const token = 'a'.repeat(64), key = 'zhiyu-pending-invite-v1';
const html = readFileSync('ui/login.html', 'utf8');
class Element {
  constructor(tag = 'div', attributes = '') {
    this.tagName = tag; this.value = ''; this.textContent = ''; this.hidden = /\bhidden\b/.test(attributes); this.disabled = /\bdisabled\b/.test(attributes); this.required = /\brequired\b/.test(attributes); this.dataset = {}; this.attrs = {}; this.events = {}; this.validity = ''; this.href = attributes.match(/href="([^"]+)"/)?.[1] || '';
  }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  addEventListener(name, fn) { (this.events[name] ||= []).push(fn); }
  setCustomValidity(value) { this.validity = value; }
  reportValidity() { return !this.validity; }
  focus() { this.focused = true; }
}
const flush = () => new Promise(resolve => setImmediate(resolve));
function response(status = 200, data = {}) { return { status, ok: status >= 200 && status < 300, type: 'basic', json: async () => data }; }
async function fixture({ href = 'https://atlas.example/', config = {}, handler, stored, blockedStorage = false, confirms = true } = {}) {
  const nodes = new Map([...html.matchAll(/<(\w+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)].map(([, tag, attrs, id]) => [id, new Element(tag, attrs)]));
  const card = new Element(), calls = [], replacements = [], storage = new Map(Object.entries(stored || {})), events = {};
  const location = { href, origin: new URL(href).origin, replace: path => replacements.push(path), reload() { this.reloaded = true; } };
  const history = { replaceState(_, __, path) { location.href = new URL(path, location.href).href; } };
  const anchors = [...nodes.values()].filter(node => node.tagName === 'a');
  const document = {
    documentElement: { dataset: {} },
    querySelector: selector => selector === '.login-card' ? card : nodes.get(selector.slice(1)),
    querySelectorAll: selector => selector === '#loginControls a' ? anchors : [...nodes.values()].filter(node => ['button', 'input'].includes(node.tagName)),
  };
  let configAttempt = 0;
  const context = vm.createContext({ document, location, history, URL, URLSearchParams, Date, console,
    window: { top: { location: {} }, addEventListener(name, fn) { events[name] = fn; } },
    localStorage: { getItem: () => null },
    sessionStorage: { getItem: k => { if (blockedStorage) throw Error('blocked'); return storage.get(k) || null; }, setItem: (k, v) => { if (blockedStorage) throw Error('blocked'); storage.set(k, v); }, removeItem: k => { if (blockedStorage) throw Error('blocked'); storage.delete(k); } },
    confirm: () => confirms,
    fetch: async (path, options) => {
      const call = { path, options, href: location.href, body: options.body ? JSON.parse(options.body) : undefined }; calls.push(call);
      if (path === '/api/login-config') { configAttempt++; if (typeof config === 'function') return config(configAttempt); return response(200, { passwordEnabled: true, chatgptSignedIn: false, ...config }); }
      return handler ? handler(call) : response(200, path === '/api/session' ? { user: { id: 'test-user' } } : {});
    },
  });
  vm.runInContext(readFileSync('ui/login.js', 'utf8'), context); await flush();
  return { nodes, node: id => nodes.get(id), calls, storage, location, replacements, events, context };
}
function fill(f, { email = 'guest@example.test', password = 'local-test-password', name = 'Test Guest', confirmation = password } = {}) {
  f.node('loginEmail').value = email; f.node('loginPassword').value = password; f.node('loginName').value = name; f.node('confirmPassword').value = confirmation;
}
const submit = f => f.node('loginForm').onsubmit({ preventDefault() {} });

test('anonymous users see independent ChatGPT and password entry points without public registration', async () => {
  const f = await fixture();
  assert.equal(f.node('emailSection').hidden, false); assert.equal(f.node('nameField').hidden, true); assert.equal(f.node('switchLoginMode').hidden, true);
  assert.equal(f.node('chatgptSignIn').href, '/signin-with-chatgpt?return_to=%2F');
  assert.match(html, /id="chatgptSignIn"[^>]+target="_top"/);
  assert.equal(f.calls[0].options.credentials, 'same-origin'); assert.equal(f.calls[0].options.cache, 'no-store');
});
test('invite fragments are removed before requests and never added to the ChatGPT return URL', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}` });
  assert.equal(f.calls[0].href, 'https://atlas.example/'); assert.equal(f.node('nameField').hidden, false); assert.equal(f.node('emailUnverified').hidden, false);
  assert.equal(JSON.parse(f.storage.get(key)).token, token); assert.equal(f.node('chatgptSignIn').href.includes(token), false);
  assert.equal(f.node('loginName').required, true); assert.equal(f.node('loginPassword').minLength, 12);
});
test('registration sends explicit invite and identity, verifies access, then clears temporary token and password', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}` }); fill(f); await submit(f);
  assert.deepEqual(f.calls.map(call => call.path), ['/api/login-config', '/api/register', '/api/session']);
  assert.deepEqual(f.calls[1].body, { email: 'guest@example.test', password: 'local-test-password', name: 'Test Guest', inviteToken: token });
  assert.deepEqual(f.replacements, ['/']); assert.equal(f.storage.has(key), false); assert.equal(f.node('loginPassword').value, ''); assert.equal(f.node('confirmPassword').value, '');
});
test('mismatched confirmation prevents registration and permits correction', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}` }); fill(f, { confirmation: 'different' }); await submit(f);
  assert.equal(f.calls.length, 1); assert.match(f.node('confirmPassword').validity, /不一致/);
  f.node('confirmPassword').oninput(); assert.equal(f.node('confirmPassword').validity, '');
});
test('bad credentials keep email but clear passwords and do not open the workspace', async () => {
  const f = await fixture({ handler: () => response(401, { code: 'INVALID_EMAIL_OR_PASSWORD' }) }); fill(f); await submit(f);
  assert.equal(f.calls[1].path, '/api/auth/sign-in/email'); assert.match(f.node('loginMessage').textContent, /邮箱或密码不正确/);
  assert.equal(f.node('loginEmail').value, 'guest@example.test'); assert.equal(f.node('loginPassword').value, ''); assert.deepEqual(f.replacements, []);
});
test('signed-in ChatGPT invitation redemption is explicit and clears token only on verified access', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}`, config: { chatgptSignedIn: true } });
  assert.equal(f.node('redeemInvite').hidden, false); assert.equal(f.node('chatgptSignIn').hidden, true); assert.equal(f.calls.length, 1);
  await f.node('redeemInvite').onclick(); assert.equal(f.calls[1].path, '/api/auth/sign-out'); assert.equal(f.calls[2].path, '/api/invitations/redeem'); assert.deepEqual(f.calls[2].body, { inviteToken: token }); assert.equal(f.storage.has(key), false);
});
test('expired invite cannot produce a successful UI state', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}`, config: { chatgptSignedIn: true }, handler: call => call.path === '/api/auth/sign-out' ? response(200) : response(403, { code: 'invalid_invitation' }) });
  await f.node('redeemInvite').onclick(); assert.match(f.node('loginMessage').textContent, /已过期/); assert.deepEqual(f.replacements, []); assert.equal(f.storage.has(key), true);
});
test('configuration failure has a working retry and does not expose a half-configured form', async () => {
  const f = await fixture({ config: n => n === 1 ? response(503, {}) : response(200, { passwordEnabled: true }) });
  assert.equal(f.node('retryLoginConfig').hidden, false); assert.equal(f.node('loginControls').hidden, true);
  f.node('retryLoginConfig').onclick(); await flush(); assert.equal(f.node('retryLoginConfig').hidden, true); assert.equal(f.node('loginControls').hidden, false);
});
test('blocked storage warns before leaving the invitation and permits the informed second click', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}`, blockedStorage: true }); let prevented = 0;
  const event = { preventDefault() { prevented++; } }; f.node('chatgptSignIn').events.click[0](event);
  assert.equal(prevented, 1); assert.match(f.node('loginMessage').textContent, /重新打开邀请链接/);
  await f.node('chatgptSignIn').events.click[0](event); assert.equal(prevented, 2); assert.equal(f.calls[1].path, '/api/auth/sign-out');
});
test('configured sign-in paths cannot send login or invitations to another origin', async () => {
  const f = await fixture({ config: { chatgptSignInPath: 'https://untrusted.example/signin-with-chatgpt' } });
  assert.equal(f.node('chatgptSignIn').href, '/signin-with-chatgpt?return_to=%2F');
});
test('owner activation is absent by default and requires explicit confirmation when offered', async () => {
  const ordinary = await fixture(); assert.equal(ordinary.node('bootstrapOwner').hidden, true);
  const no = await fixture({ config: { bootstrapAvailable: true, chatgptSignedIn: true }, confirms: false }); await no.node('bootstrapOwner').onclick(); assert.equal(no.calls.length, 1);
  const yes = await fixture({ config: { bootstrapAvailable: true, chatgptSignedIn: true } }); await yes.node('bootstrapOwner').onclick(); assert.equal(yes.calls[1].path, '/api/auth/sign-out'); assert.equal(yes.calls[2].path, '/api/owner/bootstrap'); assert.deepEqual(yes.calls[2].body, { confirmed: true });
});
test('repeated submits cannot create concurrent password sign-ins', async () => {
  let release; const wait = new Promise(resolve => { release = resolve; });
  const f = await fixture({ handler: async call => { if (call.path === '/api/auth/sign-in/email') await wait; return response(200, call.path === '/api/session' ? { user: { id: 'test-user' } } : {}); } }); fill(f);
  const first = submit(f); await submit(f); assert.equal(f.calls.filter(call => call.path === '/api/auth/sign-in/email').length, 1); assert.equal(f.node('submitLogin').disabled, true);
  release(); await first; assert.equal(f.node('submitLogin').disabled, false);
});
test('stale pending invitations expire and back-forward restored pages recheck authentication', async () => {
  const f = await fixture({ stored: { [key]: JSON.stringify({ token, savedAt: Date.now() - 2 * 86400000 }) } });
  assert.equal(f.node('switchLoginMode').hidden, true); assert.equal(f.storage.has(key), false); f.events.pageshow({ persisted: true }); assert.equal(f.location.reloaded, true);
});
test('all auth controls have unique IDs, labels, and no reset or verified-email claims', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]); assert.equal(ids.length, new Set(ids).size);
  assert.match(html, /type="email"[^>]+required/); assert.match(html, /不会验证邮箱所有权/); assert.match(html, /邮箱账户与 ChatGPT 账户独立/); assert.doesNotMatch(html, /忘记密码|重置密码|邮箱已验证/);
  const app = readFileSync('ui/index.html', 'utf8'), appIds = [...app.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]); assert.equal(appIds.length, new Set(appIds).size);
});

test('existing password accounts redeem their invitation before access is verified', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}` });
  f.node('switchLoginMode').onclick(); fill(f); await submit(f);
  assert.deepEqual(f.calls.map(call => call.path), ['/api/login-config', '/api/auth/sign-in/email', '/api/invitations/redeem', '/api/session']);
  assert.deepEqual(f.calls[2].body, { inviteToken: token }); assert.deepEqual(f.replacements, ['/']);
});
test('ChatGPT entry clears password cookies and keeps the invitation before top-level navigation', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}` }); let prevented = false;
  await f.node('chatgptSignIn').events.click[0]({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.deepEqual(f.calls.map(call => call.path), ['/api/login-config', '/api/auth/sign-out']);
  assert.equal(vm.runInContext('window.top.location.href', f.context), '/signin-with-chatgpt?return_to=%2F'); assert.equal(f.storage.has(key), true);
});
test('failed password-session clearing stops ChatGPT navigation and redemption', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}`, config: { chatgptSignedIn: true }, handler: () => response(503, { error: '暂时无法退出' }) });
  await f.node('redeemInvite').onclick(); assert.deepEqual(f.calls.map(call => call.path), ['/api/login-config', '/api/auth/sign-out']);
  assert.equal(vm.runInContext('window.top.location.href', f.context), undefined); assert.match(f.node('loginMessage').textContent, /暂时无法退出/);
});
test('unconfirmed access after successful registration offers sign-in instead of repeated registration', async () => {
  const f = await fixture({ href: `https://atlas.example/#invite=${token}`, handler: call => call.path === '/api/session' ? response(503, {}) : response() });
  fill(f); await submit(f); assert.equal(f.node('nameField').hidden, true); assert.match(f.node('loginMessage').textContent, /账户已创建/); assert.equal(f.storage.has(key), true);
});
