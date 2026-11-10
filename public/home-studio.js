(() => {
  'use strict';
  const url = new URL(location.href);
  let pendingInvite = false;
  try {
    const pending = JSON.parse(sessionStorage.getItem('zhiyu-pending-invite-v1') || 'null');
    const age = pending ? Date.now() - pending.savedAt : -1;
    pendingInvite = !!(pending && typeof pending.token === 'string' && age >= 0 && age < 86400000);
  } catch {}
  const homeAnchors = ['', '#main', '#workspace', '#features', '#workflow', '#questions'];
  if (url.pathname === '/' && (pendingInvite || !homeAnchors.includes(url.hash) || url.searchParams.has('invite'))) {
    url.searchParams.set('workspace', '1');
    location.replace(url.pathname + url.search + url.hash);
    return;
  }

  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const menu = document.querySelector('#mobile-nav');
  const menuToggle = document.querySelector('.menu-toggle');
  function closeMenu(returnFocus = false) {
    if (!menu || !menuToggle) return;
    menu.classList.remove('open'); menu.inert = true;
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', '打开导航');
    if (returnFocus) menuToggle.focus();
  }
  menuToggle?.addEventListener('click', () => {
    if (!menu) return;
    if (menuToggle.getAttribute('aria-expanded') === 'true') return closeMenu();
    menu.inert = false; menu.classList.add('open');
    menuToggle.setAttribute('aria-expanded', 'true');
    menuToggle.setAttribute('aria-label', '关闭导航');
    menu.querySelector('a')?.focus();
  });
  menu?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => closeMenu()));
  document.addEventListener('keydown', event => {
    if (menuToggle?.getAttribute('aria-expanded') !== 'true') return;
    if (event.key === 'Escape') closeMenu(true);
    if (event.key === 'Tab') {
      const links = [menuToggle, ...menu.querySelectorAll('a')];
      if (event.shiftKey && document.activeElement === links[0]) { event.preventDefault(); links.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === links.at(-1)) { event.preventDefault(); links[0].focus(); }
    }
  });
  document.addEventListener('click', event => {
    if (menuToggle?.getAttribute('aria-expanded') === 'true' && !event.target.closest('.header-shell')) closeMenu();
  });
  matchMedia('(min-width:651px)').addEventListener('change', event => { if (event.matches) closeMenu(); });

  const tabs = [...document.querySelectorAll('[data-scene][role="tab"]')];
  const panels = [...document.querySelectorAll('.workview')];
  const frame = document.querySelector('.workspace-frame');
  const play = document.querySelector('.play-demo');
  let timer = null;
  let playing = false;
  function stopPlayback() {
    if (timer !== null) clearTimeout(timer);
    timer = null; playing = false;
    play?.setAttribute('aria-pressed', 'false');
    const label = play?.querySelector('span'); if (label) label.textContent = '播放演示';
  }
  function selectScene(tab, focus = false) {
    tabs.forEach(item => {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1;
    });
    panels.forEach(panel => { panel.hidden = panel.id !== tab.getAttribute('aria-controls'); });
    document.querySelectorAll('[data-sidebar]').forEach(item => item.classList.toggle('selected', item.dataset.sidebar === tab.dataset.scene));
    if (frame) frame.dataset.scene = tab.dataset.scene;
    if (focus) tab.focus();
  }
  tabs.forEach((tab, index) => {
    tab.disabled = false;
    tab.addEventListener('click', () => { stopPlayback(); selectScene(tab); });
    tab.addEventListener('keydown', event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); stopPlayback(); selectScene(tabs[next], true);
    });
  });
  if (play) {
    play.hidden = false;
    play.addEventListener('click', () => {
      if (playing) return stopPlayback();
      if (reduced.matches || !tabs.length) return;
      playing = true; play.setAttribute('aria-pressed', 'true');
      const label = play.querySelector('span'); if (label) label.textContent = '停止演示';
      let index = 0; selectScene(tabs[index]);
      const advance = () => {
        if (!playing) return;
        index += 1;
        if (index >= tabs.length) return stopPlayback();
        selectScene(tabs[index]); timer = setTimeout(advance, 3600);
      };
      timer = setTimeout(advance, 3600);
    });
  }
  function syncMotion() {
    root.classList.toggle('motion-enabled', !reduced.matches);
    root.classList.toggle('motion-paused', reduced.matches);
    if (reduced.matches) stopPlayback();
  }
  reduced.addEventListener('change', syncMotion); syncMotion();
  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('page-hidden', document.hidden);
    if (document.hidden) stopPlayback();
  });
  if ('IntersectionObserver' in window && frame) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => !entry.isIntersecting)) stopPlayback();
    });
    observer.observe(frame);
  }
})();
