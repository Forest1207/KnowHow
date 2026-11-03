(() => {
  const url = new URL(location.href);
  // Keep pre-existing invitation and workspace deep links working at the root.
  let pendingInvite = false;
  try { const pending = JSON.parse(sessionStorage.getItem('zhiyu-pending-invite-v1') || 'null'); pendingInvite = !!(pending && typeof pending.token === 'string' && Date.now() - pending.savedAt >= 0 && Date.now() - pending.savedAt < 86400000); } catch {}
  const homeAnchors = ['', '#main', '#features', '#workflow', '#questions'];
  if (url.pathname === '/' && (pendingInvite || !homeAnchors.includes(url.hash) || url.searchParams.has('invite'))) {
    url.searchParams.set('workspace', '1'); location.replace(url.pathname + url.search + url.hash); return;
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const menu = document.querySelector('#mobile-menu'), toggle = document.querySelector('.menu-toggle');
  function closeMenu(returnFocus = false) { if (!menu || !toggle) return; menu.classList.remove('open'); menu.inert = true; toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-label', '打开导航'); document.body.style.overflow = ''; if (returnFocus) toggle.focus(); }
  toggle?.addEventListener('click', () => { if (toggle.getAttribute('aria-expanded') === 'true') return closeMenu(); menu.inert = false; menu.classList.add('open'); toggle.setAttribute('aria-expanded', 'true'); toggle.setAttribute('aria-label', '关闭导航'); document.body.style.overflow = 'hidden'; menu.querySelector('a')?.focus(); });
  menu?.querySelectorAll('a').forEach(a => a.addEventListener('click', () => closeMenu()));
  document.addEventListener('keydown', event => { if (toggle?.getAttribute('aria-expanded') !== 'true') return; if (event.key === 'Escape') closeMenu(true); if (event.key === 'Tab') { const links = [...document.querySelectorAll('.nav a,.nav button,#mobile-menu a')]; const first = links[0], last = links.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } });
  matchMedia('(min-width:701px)').addEventListener('change', e => {if(e.matches)closeMenu();});
  const words = [...document.querySelectorAll('.tagline span')];
  words.forEach(word => word.dataset.word = word.textContent);
  if ('IntersectionObserver' in window && !reduced) {
    document.documentElement.classList.add('js-motion');
    const reveal = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) {entry.target.classList.add('visible'); reveal.unobserve(entry.target);} }), {threshold: .08});
    document.querySelectorAll('.reveal').forEach(el => reveal.observe(el));
    let queued = false;
    function lightWords() { queued = false; const section = document.querySelector('.tagline'); if (!section) return; const rect = section.getBoundingClientRect(); const progress = Math.max(0, Math.min(1, (innerHeight * .82 - rect.top) / (rect.height + innerHeight * .18))); words.forEach((word,i) => { if (progress >= (i+1)/words.length) word.classList.add('lit'); }); }
    addEventListener('scroll', () => { if (!queued) {queued=true;requestAnimationFrame(lightWords);} }, {passive:true});
    addEventListener('resize',lightWords);lightWords();
  } else words.forEach(word => word.classList.add('lit'));
})();
