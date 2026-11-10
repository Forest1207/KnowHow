(() => {
  'use strict';
  const url = new URL(location.href);
  // Preserve invitation and workspace deep links at the public root.
  let pendingInvite = false;
  try {
    const pending = JSON.parse(sessionStorage.getItem('zhiyu-pending-invite-v1') || 'null');
    const age = pending ? Date.now() - pending.savedAt : -1;
    pendingInvite = !!(pending && typeof pending.token === 'string' && age >= 0 && age < 86400000);
  } catch {}
  const homeAnchors = ['', '#main', '#features', '#workflow', '#questions'];
  if (url.pathname === '/' && (pendingInvite || !homeAnchors.includes(url.hash) || url.searchParams.has('invite'))) {
    url.searchParams.set('workspace', '1');
    location.replace(url.pathname + url.search + url.hash);
    return;
  }

  const root = document.documentElement;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const menu = document.querySelector('#mobile-menu');
  const menuToggle = document.querySelector('.menu-toggle');
  const motionToggle = document.querySelector('.motion-toggle');
  const world = document.querySelector('[data-world]');
  let userPaused = false;
  let pointerFrame = 0;
  let latestPointer = null;

  function closeMenu(returnFocus = false) {
    if (!menu || !menuToggle) return;
    menu.classList.remove('open');
    menu.inert = true;
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', '打开导航');
    if (returnFocus) menuToggle.focus();
  }
  menuToggle?.addEventListener('click', () => {
    if (!menu) return;
    if (menuToggle.getAttribute('aria-expanded') === 'true') return closeMenu();
    menu.inert = false;
    menu.classList.add('open');
    menuToggle.setAttribute('aria-expanded', 'true');
    menuToggle.setAttribute('aria-label', '关闭导航');
    menu.querySelector('a')?.focus();
  });
  menu?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => closeMenu()));
  document.addEventListener('keydown', event => {
    if (menuToggle?.getAttribute('aria-expanded') !== 'true') return;
    if (event.key === 'Escape') closeMenu(true);
    if (event.key === 'Tab') {
      const items = [menuToggle, ...menu.querySelectorAll('a')];
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  document.addEventListener('click', event => {
    if (menuToggle?.getAttribute('aria-expanded') === 'true' && !event.target.closest('.site-header')) closeMenu();
  });
  matchMedia('(min-width:651px)').addEventListener('change', event => { if (event.matches) closeMenu(); });

  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const panels = [...document.querySelectorAll('[role="tabpanel"]')];
  function selectTab(tab, focus = false) {
    tabs.forEach(item => { const selected = item === tab; item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1; });
    panels.forEach(panel => { panel.hidden = panel.id !== tab.getAttribute('aria-controls'); });
    document.querySelectorAll('[data-preview-nav]').forEach(item => item.classList.toggle('selected', item.dataset.previewNav === tab.dataset.tab));
    if (focus) tab.focus();
  }
  tabs.forEach((tab, index) => {
    tab.disabled = false;
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      selectTab(tabs[next], true);
    });
  });

  const captions = {
    paper: '收藏一篇文献，为问题留下一条线索。',
    note: '写下一条笔记，把读过的变成自己的理解。',
    idea: '留住一个灵感，让值得追问的问题继续。',
    link: '建立一种联系，让新知识与已有理解相遇。',
  };
  const caption = document.querySelector('#node-caption');
  const nodes = [...document.querySelectorAll('[data-node]')];
  nodes.forEach(node => {
    node.disabled = false;
    function activate() {
      nodes.forEach(item => item.classList.toggle('is-active', item === node));
      if (caption) caption.textContent = captions[node.dataset.node];
    }
    node.addEventListener('pointerenter', activate);
    node.addEventListener('focus', activate);
    node.addEventListener('click', activate);
  });

  function resetTilt() {
    if (pointerFrame) cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    latestPointer = null;
    world?.style.removeProperty('--tilt-x');
    world?.style.removeProperty('--tilt-y');
  }
  function syncMotion() {
    const paused = userPaused || reducedMotion.matches;
    root.classList.toggle('motion-paused', paused);
    motionToggle?.setAttribute('aria-pressed', String(paused));
    motionToggle?.setAttribute('aria-label', paused ? '播放动态效果' : '暂停动态效果');
    motionToggle?.setAttribute('title', paused ? '播放动态效果' : '暂停动态效果');
    if (paused) resetTilt();
  }
  if (motionToggle) motionToggle.hidden = false;
  motionToggle?.addEventListener('click', () => { userPaused = !userPaused; syncMotion(); });
  reducedMotion.addEventListener('change', syncMotion);
  finePointer.addEventListener('change', resetTilt);
  syncMotion();
  world?.addEventListener('pointermove', event => {
    if (reducedMotion.matches || userPaused || !finePointer.matches) return;
    latestPointer = { x: event.clientX, y: event.clientY };
    if (pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (!latestPointer) return;
      const rect = world.getBoundingClientRect();
      const x = (latestPointer.x - rect.left) / rect.width - 0.5;
      const y = (latestPointer.y - rect.top) / rect.height - 0.5;
      world.style.setProperty('--tilt-x', `${(x * 4).toFixed(2)}deg`);
      world.style.setProperty('--tilt-y', `${(-y * 4).toFixed(2)}deg`);
    });
  }, { passive: true });
  world?.addEventListener('pointerleave', resetTilt);
  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('page-hidden', document.hidden);
    if (document.hidden) resetTilt();
  });

  if ('IntersectionObserver' in window) {
    if (!reducedMotion.matches) root.classList.add('motion-ready');
    const reveal = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('is-visible'); reveal.unobserve(entry.target); }
    }), { threshold: 0.08 });
    document.querySelectorAll('.reveal').forEach(element => reveal.observe(element));
    const stages = document.querySelectorAll('[data-motion-stage], .workspace-preview');
    if (stages.length) {
      const visibility = new IntersectionObserver(entries => entries.forEach(entry => {
        entry.target.classList.toggle('motion-offscreen', !entry.isIntersecting);
        if (!entry.isIntersecting) resetTilt();
      }));
      stages.forEach(stage => visibility.observe(stage));
    }
  }
})();
