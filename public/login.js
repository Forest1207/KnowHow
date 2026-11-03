'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  const inviteKey = 'zhiyu-pending-invite-v1';
  const inviteMaxAge = 24 * 60 * 60 * 1000;
  let inviteToken = '', inviteStored = false, storageWarningShown = false, mode = 'login', pending = false, config = null;
  try {
    const theme = localStorage.getItem('zhiyu-chat-appearance-v1');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch {}

  function rememberInvite(token) {
    try { sessionStorage.setItem(inviteKey, JSON.stringify({ token, savedAt: Date.now() })); return true; } catch { return false; }
  }
  function clearInvite() {
    inviteToken = '';
    try { sessionStorage.removeItem(inviteKey); } catch {}
  }
  function readInvite() {
    const url = new URL(location.href), fragment = new URLSearchParams(url.hash.slice(1));
    const token = fragment.get('invite') || url.searchParams.get('invite');
    if (fragment.has('invite') || url.searchParams.has('invite')) {
      fragment.delete('invite'); url.searchParams.delete('invite'); url.hash = fragment.toString();
      history.replaceState(null, '', url.pathname + url.search + url.hash);
      clearInvite();
      if (token && /^[A-Za-z0-9_-]{16,512}$/.test(token)) {
        inviteToken = token; inviteStored = rememberInvite(token);
      } else message('邀请链接无效，请向邀请人索取新的链接。');
      return;
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem(inviteKey) || 'null');
      if (saved && /^[A-Za-z0-9_-]{16,512}$/.test(saved.token) && Date.now() - saved.savedAt >= 0 && Date.now() - saved.savedAt < inviteMaxAge) {
        inviteToken = saved.token; inviteStored = true;
      } else sessionStorage.removeItem(inviteKey);
    } catch {}
  }
  function message(text, error = true, focus = false) {
    const box = $('#loginMessage');
    box.textContent = text; box.dataset.error = String(error); box.hidden = !text;
    if (text && focus) box.focus();
  }
  function setPending(value) {
    pending = value;
    $('.login-card').setAttribute('aria-busy', String(value));
    document.querySelectorAll('button,input').forEach(node => { node.disabled = value; });
    $('#loginName').disabled = value || mode !== 'register';
    $('#confirmPassword').disabled = value || mode !== 'register';
    document.querySelectorAll('#loginControls a').forEach(node => node.setAttribute('aria-disabled', String(value)));
    $('#submitLogin').textContent = value ? '请稍候…' : mode === 'register' ? '注册并进入' : '登录';
  }
  function setMode(next, focus = false) {
    mode = next;
    const registering = next === 'register';
    $('#loginTitle').textContent = registering ? '创建你的账户' : '欢迎回来';
    $('#inviteLabel').hidden = !inviteToken;
    $('#inviteLabel').textContent = registering ? '通过邀请链接注册' : '你已收到邀请';
    $('#nameField').hidden = $('#confirmField').hidden = $('#emailUnverified').hidden = !registering;
    $('#loginName').required = $('#confirmPassword').required = registering;
    $('#loginName').disabled = $('#confirmPassword').disabled = !registering;
    $('#loginPassword').autocomplete = registering ? 'new-password' : 'current-password';
    $('#loginPassword').minLength = registering ? 12 : 1;
    $('#passwordLabel').textContent = registering ? '密码（至少 12 位）' : '密码';
    $('#submitLogin').textContent = registering ? '注册并进入' : '登录';
    $('#switchLoginMode').hidden = !inviteToken;
    $('#switchLoginMode').textContent = registering ? '已有账户？登录' : '通过邀请链接注册';
    $('#loginPassword').value = $('#confirmPassword').value = '';
    $('#confirmPassword').setCustomValidity('');
    if (focus) (registering ? $('#loginName') : $('#loginEmail')).focus();
  }
  async function request(path, body) {
    let response;
    try {
      response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', redirect: 'manual', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch { throw Error('无法连接服务器，请检查网络后重试。'); }
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) throw Error('登录状态已变化，请刷新页面后重试。');
    let data; try { data = await response.json(); } catch { throw Error('服务器暂时无法处理此请求，请稍后重试。'); }
    if (!response.ok) {
      const code = data.code || data.error?.code;
      const errors = {
        invitation_required: '此账户尚未获得邀请，请使用邀请链接注册或联系邀请人。',
        invalid_invitation: '邀请链接无效、已使用或已过期，请向邀请人索取新的链接。',
        invitation_invalid: '邀请链接无效、已使用或已过期，请向邀请人索取新的链接。',
        invitation_email_mismatch: '当前账户的邮箱与邀请不一致，请切换账户后重试。',
        email_mismatch: '邮箱与邀请不一致，请使用邀请指定的邮箱。',
        INVALID_EMAIL_OR_PASSWORD: '邮箱或密码不正确，请重试。',
        USER_ALREADY_EXISTS: '该邮箱已有账户，请登录或联系邀请人。',
        USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: '该邮箱已有账户，请登录或联系邀请人。',
        PASSWORD_TOO_SHORT: '密码至少需要 12 位。',
        password_auth_unavailable: '邮箱登录暂不可用，请使用 ChatGPT 登录。',
      };
      const serverMessage = typeof data.error === 'string' && /[\u3400-\u9fff]/.test(data.error) ? data.error : null;
      const error = Error(errors[code] || serverMessage || (response.status === 429 ? '尝试次数较多，请稍后再试。' : response.status === 401 ? '请先登录，或检查邮箱和密码。' : response.status === 403 ? '此账户暂时无法访问，请核对邀请和登录账户。' : '操作未完成，请稍后重试。'));
      error.status = response.status; error.code = code; throw error;
    }
    return data;
  }
  async function enterWorkspace() {
    const session = await request('/api/session');
    if (!session.user?.id) throw Error('无法确认登录状态，请重试。');
    clearInvite(); $('#loginPassword').value = $('#confirmPassword').value = '';
    location.replace('/');
  }
  async function loadConfig() {
    setPending(true); $('#loginLoading').hidden = false; $('#retryLoginConfig').hidden = true;
    try {
      config = await request('/api/login-config');
      const signIn = new URL(config.chatgptSignInPath || '/signin-with-chatgpt', location.origin);
      $('#chatgptSignIn').href = signIn.origin === location.origin && signIn.pathname === '/signin-with-chatgpt' ? signIn.pathname + '?return_to=%2F' : '/signin-with-chatgpt?return_to=%2F';
      $('#bootstrapOwner').hidden = !config.bootstrapAvailable;
      $('#redeemInvite').hidden = !(inviteToken && config.chatgptSignedIn);
      $('#switchChatgpt').hidden = !config.chatgptSignedIn;
      $('#chatgptSignIn').hidden = !!config.chatgptSignedIn;
      $('#emailSection').hidden = !config.passwordEnabled;
      $('#loginControls').hidden = false;
      setMode(inviteToken && config.passwordEnabled ? 'register' : 'login');
      if (config.chatgptSignedIn && !inviteToken && !config.bootstrapAvailable) message('此 ChatGPT 账户尚未获得邀请。请打开邀请链接，或联系邀请人。', false);
      if (!config.passwordEnabled && !config.chatgptSignedIn) $('#loginTitle').textContent = '登录知域';
    } catch (error) { message(error.message); $('#retryLoginConfig').hidden = false; }
    finally { $('#loginLoading').hidden = true; setPending(false); }
  }
  document.querySelectorAll('#loginControls a').forEach(anchor => anchor.addEventListener('click', async event => {
    if (pending) { event.preventDefault(); return; }
    if (inviteToken && !inviteStored && !storageWarningShown) {
      event.preventDefault(); storageWarningShown = true;
      message('当前浏览器无法暂存邀请。请先登录 ChatGPT，再重新打开邀请链接。再次点击即可前往登录。', false, true);
      return;
    }
    event.preventDefault(); message(''); setPending(true);
    try { await request('/api/auth/sign-out', {}); window.top.location.href = anchor.href; }
    catch (error) { message(error.message, true, true); }
    finally { setPending(false); }
  }));
  $('#switchLoginMode').onclick = () => { if (!pending) { message(''); setMode(mode === 'register' ? 'login' : 'register', true); } };
  $('#confirmPassword').oninput = $('#loginPassword').oninput = () => $('#confirmPassword').setCustomValidity('');
  $('#loginName').oninput = () => $('#loginName').setCustomValidity('');
  $('#loginForm').onsubmit = async event => {
    event.preventDefault(); if (pending) return;
    const registering = mode === 'register';
    if (registering && $('#loginPassword').value !== $('#confirmPassword').value) {
      $('#confirmPassword').setCustomValidity('两次输入的密码不一致。'); $('#confirmPassword').reportValidity(); return;
    }
    if (registering && !$('#loginName').value.trim()) { $('#loginName').setCustomValidity('请填写姓名。'); $('#loginName').reportValidity(); return; }
    if (!$('#loginForm').reportValidity()) return;
    if (registering && !inviteToken) { message('请先打开邀请链接。', true, true); return; }
    const email = $('#loginEmail').value.trim(), password = $('#loginPassword').value;
    message(''); setPending(true);
    let registered = false;
    try {
      await request(registering ? '/api/register' : '/api/auth/sign-in/email', registering ? { email, password, name: $('#loginName').value.trim(), inviteToken } : { email, password });
      registered = registering;
      if (!registering && inviteToken) await request('/api/invitations/redeem', { inviteToken });
      await enterWorkspace();
    } catch (error) {
      if (registered) { setMode('login'); message('账户已创建，但暂未确认访问权限。请用刚才的邮箱和密码登录后重试。', true, true); }
      else message(error.message, true, true);
    }
    finally { $('#loginPassword').value = $('#confirmPassword').value = ''; setPending(false); }
  };
  $('#redeemInvite').onclick = async () => {
    if (pending || !inviteToken) return;
    message(''); setPending(true);
    try { await request('/api/auth/sign-out', {}); await request('/api/invitations/redeem', { inviteToken }); await enterWorkspace(); }
    catch (error) { message(error.message, true, true); }
    finally { setPending(false); }
  };
  $('#bootstrapOwner').onclick = async () => {
    if (pending || !config?.bootstrapAvailable) return;
    if (!confirm('将当前 ChatGPT 账户设为知域的所有者，并启用资料库与邀请管理？')) return;
    message(''); setPending(true);
    try { await request('/api/auth/sign-out', {}); await request('/api/owner/bootstrap', { confirmed: true }); await enterWorkspace(); }
    catch (error) { message(error.message, true, true); }
    finally { setPending(false); }
  };
  $('#retryLoginConfig').onclick = () => { message(''); loadConfig(); };
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  readInvite(); loadConfig();
})();
