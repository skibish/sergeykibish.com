(() => {
  'use strict';

  const STORAGE_KEY = 'sk-theme';
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  const KNOWN_WORLDS = new Set(['about', 'blog', 'speaking', 'others-say', 'music']);

  let lastIconKey = '';

  function swapLink(id, href) {
    const el = document.getElementById(id);
    if (!el || el.getAttribute('href') === href) return;
    const next = el.cloneNode(false);
    next.setAttribute('href', href);
    el.replaceWith(next);
  }

  function syncFavicon() {
    const html = document.documentElement;
    const world = KNOWN_WORLDS.has(html.dataset.world) ? html.dataset.world : 'about';
    const theme = html.dataset.theme === 'light' ? 'light' : 'dark';
    const calm = html.dataset.calm === 'true';
    const key = `${world === 'about' ? `about-${calm ? 'calm' : 'chaos'}` : world}-${theme}`;
    if (key === lastIconKey) return;
    lastIconKey = key;

    const meta = document.getElementById('theme-color-meta');
    if (meta && meta.dataset[theme]) meta.content = meta.dataset[theme];

    const pngEl = document.getElementById('favicon-png');
    const svgEl = document.getElementById('favicon-svg');
    const v = pngEl?.dataset.v || svgEl?.dataset.v || '1';
    swapLink('favicon-png', `/icons/${key}.png?v=${v}`);
    swapLink('favicon-svg', `/icons/${key}.svg?v=${v}`);
  }

  function getPref() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch (_) { /* ignore */ }
    return 'auto';
  }

  function applyTheme(pref) {
    const resolved = pref === 'auto' ? (systemDark.matches ? 'dark' : 'light') : pref;
    const html = document.documentElement;
    html.dataset.theme = resolved;
    html.dataset.themePref = pref;
    document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.themeBtn === pref));
    });
    syncFavicon();
  }

  applyTheme(getPref());

  new MutationObserver(syncFavicon).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-calm'],
  });

  document.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-theme-btn]') : null;
    if (!btn) return;
    const pref = btn.dataset.themeBtn;
    if (pref !== 'light' && pref !== 'dark' && pref !== 'auto') return;
    try { localStorage.setItem(STORAGE_KEY, pref); } catch (_) { /* ignore */ }
    applyTheme(pref);
  });

  systemDark.addEventListener('change', () => {
    if (getPref() === 'auto') applyTheme('auto');
  });

  document.querySelectorAll('.footnote-backref').forEach((el) => {
    el.textContent = '[return]';
  });

  document.addEventListener('click', (e) => {
    const copyBtn = e.target instanceof Element ? e.target.closest('.copy-code') : null;
    if (!copyBtn) return;
    const code = copyBtn.closest('.codeblock')?.querySelector('code');
    if (!code || !navigator.clipboard) return;
    navigator.clipboard.writeText(code.innerText).then(() => {
      copyBtn.textContent = 'Copied';
      copyBtn.dataset.copied = 'true';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
        delete copyBtn.dataset.copied;
      }, 1600);
    }).catch(() => { /* ignore */ });
  });
})();
