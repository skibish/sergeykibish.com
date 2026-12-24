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

  /* ------------------------------------------------------------------------
     Woven Footer — Tension Pull-to-Reveal
     ------------------------------------------------------------------------ */
  (() => {
    const html = document.documentElement;
    const footer = document.querySelector('footer.woven-footer');
    if (!footer) return;

    const trigger = footer.querySelector('.seam-trigger');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    let footerWarmed = false;
    function warmFooter() {
      if (footerWarmed) return;
      footerWarmed = true;
      html.dataset.footerWarm = 'true';
      const earthImg = footer.querySelector('img.earth-img[data-src]');
      if (earthImg) {
        earthImg.src = earthImg.dataset.src;
        earthImg.removeAttribute('data-src');
      }
    }

    if (reducedMotion.matches) {
      delete html.dataset.footerState;
      warmFooter();
      return;
    }

    html.dataset.footerState = 'tucked';

    const THRESHOLD = 150;
    const MAX_STRETCH = 96;
    const BOTTOM_EPS = 2;
    const WHEEL_IDLE_MS = 170;
    const MOMENTUM_GAP_MS = 95;
    const MOMENTUM_WINDOW_MS = 240;

    let state = 'tucked'; // 'tucked' | 'opening' | 'open'
    let effort = 0;
    let pull = 0;
    let wheelIdleTimer = 0;
    let rafId = 0;

    let lastScrollY = window.scrollY;
    let lastScrollMoveAt = 0;
    let lastWheelAt = 0;
    let inMomentumTail = false;

    let touchArmed = false;
    let touchStartY = 0;

    function isAtBottom() {
      const doc = document.documentElement;
      return window.scrollY + window.innerHeight >= doc.scrollHeight - BOTTOM_EPS;
    }

    function computePull(rawEffort) {
      if (rawEffort <= 0) return 0;
      const progress = Math.min(1, rawEffort / THRESHOLD);
      return MAX_STRETCH * Math.pow(progress, 0.74);
    }

    function applyPull(nextPull, rawEffort) {
      pull = nextPull;
      const tension = Math.min(1, Math.max(0, rawEffort / THRESHOLD));
      footer.style.setProperty('--footer-pull', `${pull.toFixed(1)}px`);
      footer.style.setProperty('--footer-tension', tension.toFixed(3));
      if (pull > 0.5) {
        html.dataset.footerPulling = 'true';
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      } else {
        delete html.dataset.footerPulling;
      }
    }

    function cancelAnim() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function springBack() {
      if (state !== 'tucked' || pull <= 0.1) {
        effort = 0;
        applyPull(0, 0);
        return;
      }
      cancelAnim();
      const startPull = pull;
      const startEffort = effort;
      const startTime = performance.now();
      const duration = 260;

      function step(now) {
        if (state !== 'tucked') return;
        const t = Math.min(1, (now - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        const curPull = startPull * (1 - ease);
        const curEffort = startEffort * (1 - ease);
        effort = curEffort;
        applyPull(curPull, curEffort);
        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          rafId = 0;
          effort = 0;
          applyPull(0, 0);
        }
      }
      rafId = requestAnimationFrame(step);
    }

    function finishOpen() {
      warmFooter();
      state = 'open';
      cancelAnim();
      clearTimeout(wheelIdleTimer);
      html.dataset.footerState = 'open';
      delete html.dataset.footerPulling;
      footer.style.removeProperty('height');
      footer.style.removeProperty('--footer-pull');
      footer.style.removeProperty('--footer-tension');
      if (trigger) trigger.setAttribute('aria-expanded', 'true');
      cleanupListeners();
    }

    function openFooter(opts = {}) {
      if (state !== 'tucked') return;
      warmFooter();
      const { instant = false, scroll = true } = opts;
      cancelAnim();
      clearTimeout(wheelIdleTimer);
      effort = 0;

      if (instant || reducedMotion.matches) {
        finishOpen();
        if (scroll) {
          footer.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
        return;
      }

      state = 'opening';
      const startHeight = footer.getBoundingClientRect().height;
      const targetHeight = footer.scrollHeight;
      const deltaHeight = Math.max(0, targetHeight - startHeight);

      html.dataset.footerState = 'opening';
      delete html.dataset.footerPulling;
      footer.style.height = `${startHeight}px`;
      footer.style.setProperty('--footer-tension', '0');

      const startScrollY = window.scrollY;
      // On tall mobile footers, scroll enough to frame the top of the footer nicely
      const maxScrollDelta = Math.min(deltaHeight, window.innerHeight * 0.88);
      const startTime = performance.now();
      const duration = 460;

      function step(now) {
        const t = Math.min(1, (now - startTime) / duration);
        // Smooth ease-out quintic
        const ease = 1 - Math.pow(1 - t, 4);
        const curHeight = startHeight + deltaHeight * ease;
        footer.style.height = `${curHeight.toFixed(1)}px`;
        if (scroll && maxScrollDelta > 0) {
          const targetY = startScrollY + maxScrollDelta * ease;
          window.scrollTo({ top: targetY, behavior: 'instant' });
        }
        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          finishOpen();
        }
      }
      rafId = requestAnimationFrame(step);
    }

    function onScroll() {
      if (state !== 'tucked') return;
      const y = window.scrollY;
      if (y > lastScrollY + 0.5 && pull <= 0.5) {
        lastScrollMoveAt = performance.now();
      }
      lastScrollY = y;
    }

    function onWheel(e) {
      if (state !== 'tucked') return;
      // Ignore horizontal-dominant gestures or pinch-zoom
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      const now = performance.now();
      const gap = now - lastWheelAt;
      lastWheelAt = now;

      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 24;
      else if (e.deltaMode === 2) dy *= window.innerHeight;

      if (!isAtBottom()) {
        inMomentumTail = false;
        if (effort > 0) {
          effort = 0;
          applyPull(0, 0);
        }
        return;
      }

      // Scrolling up releases tension
      if (dy < 0) {
        inMomentumTail = false;
        if (effort > 0) {
          e.preventDefault();
          cancelAnim();
          clearTimeout(wheelIdleTimer);
          effort = Math.max(0, effort + dy * 1.4);
          applyPull(computePull(effort), effort);
          if (effort > 0) {
            wheelIdleTimer = setTimeout(springBack, WHEEL_IDLE_MS);
          }
        }
        return;
      }

      if (dy <= 0) return;

      // Momentum guard: catch fast trackpad inertia hitting the bottom of a long page
      if (inMomentumTail) {
        if (gap < MOMENTUM_GAP_MS) {
          return;
        }
        inMomentumTail = false;
      } else if (effort === 0 && now - lastScrollMoveAt < MOMENTUM_WINDOW_MS && gap < MOMENTUM_GAP_MS) {
        inMomentumTail = true;
        return;
      }

      e.preventDefault();
      warmFooter();
      cancelAnim();
      clearTimeout(wheelIdleTimer);

      // Normalize per-event delta so discrete mouse wheels and trackpads both feel balanced
      const step = Math.min(dy, 72);
      effort += step;

      if (effort >= THRESHOLD) {
        applyPull(MAX_STRETCH, THRESHOLD);
        openFooter({ scroll: true });
        return;
      }

      applyPull(computePull(effort), effort);
      wheelIdleTimer = setTimeout(springBack, WHEEL_IDLE_MS);
    }

    function onTouchStart(e) {
      if (state !== 'tucked' || e.touches.length !== 1) return;
      touchArmed = isAtBottom();
      if (touchArmed) warmFooter();
      touchStartY = e.touches[0].clientY;
    }

    function onTouchMove(e) {
      if (state !== 'tucked' || !touchArmed || e.touches.length !== 1) return;
      const dy = touchStartY - e.touches[0].clientY;
      if (dy <= 0) {
        if (effort > 0) {
          effort = 0;
          applyPull(0, 0);
        }
        return;
      }
      if (!isAtBottom()) return;

      e.preventDefault();
      warmFooter();
      cancelAnim();
      effort = dy;

      if (effort >= THRESHOLD) {
        touchArmed = false;
        applyPull(MAX_STRETCH, THRESHOLD);
        openFooter({ scroll: true });
        return;
      }

      applyPull(computePull(effort), effort);
    }

    function onTouchEnd() {
      if (state !== 'tucked') return;
      touchArmed = false;
      if (effort > 0) {
        springBack();
      }
    }

    function onKeyDown(e) {
      if (state !== 'tucked') return;
      if (e.key === 'End' && isAtBottom()) {
        openFooter({ scroll: true });
      }
    }

    function onTriggerClick() {
      openFooter({ scroll: true });
    }

    function onFooterFocusIn(e) {
      if (state !== 'tucked') return;
      if (e.target === trigger) return;
      openFooter({ instant: true, scroll: true });
    }

    function onReducedMotionChange(e) {
      if (e.matches && state !== 'open') {
        finishOpen();
      }
    }

    function onTriggerHover() {
      warmFooter();
    }

    function cleanupListeners() {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
      if (trigger) {
        trigger.removeEventListener('click', onTriggerClick);
        trigger.removeEventListener('pointerenter', onTriggerHover);
      }
      footer.removeEventListener('focusin', onFooterFocusIn);
      reducedMotion.removeEventListener('change', onReducedMotionChange);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    if (trigger) {
      trigger.addEventListener('click', onTriggerClick);
      trigger.addEventListener('pointerenter', onTriggerHover, { passive: true });
    }
    footer.addEventListener('focusin', onFooterFocusIn);
    reducedMotion.addEventListener('change', onReducedMotionChange);

    // Load the peeking burlap texture strictly post-onload when footer approaches viewport
    const observeNearFooter = () => {
      if (state !== 'tucked' || html.dataset.footerNear === 'true') return;
      if (!('IntersectionObserver' in window)) {
        html.dataset.footerNear = 'true';
        return;
      }
      const io = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          html.dataset.footerNear = 'true';
          io.disconnect();
        }
      }, { rootMargin: '600px 0px' });
      io.observe(footer);
    };
    const scheduleFooterNear = () => setTimeout(observeNearFooter, 0);
    if (document.readyState === 'complete') {
      scheduleFooterNear();
    } else {
      window.addEventListener('load', scheduleFooterNear, { once: true });
    }
  })();

  /* ------------------------------------------------------------------------
     Deferred Third-Party Embeds (Giscus, SpeakerDeck) — strictly post-onload
     ------------------------------------------------------------------------ */
  (() => {
    const slots = document.querySelectorAll('.giscus-slot, .speakerdeck-slot');
    if (!slots.length) return;

    function mountSlot(slot) {
      if (slot.dataset.mounted === 'true') return;
      slot.dataset.mounted = 'true';

      const script = document.createElement('script');
      script.async = true;

      if (slot.classList.contains('giscus-slot')) {
        script.src = 'https://giscus.app/client.js';
        script.crossOrigin = 'anonymous';
      } else {
        script.src = 'https://speakerdeck.com/assets/embed.js';
        script.className = 'speakerdeck-embed';
      }

      for (const attr of slot.attributes) {
        if (attr.name.startsWith('data-') && attr.name !== 'data-mounted') {
          script.setAttribute(attr.name, attr.value);
        }
      }
      slot.appendChild(script);
    }

    function observeSlots() {
      if (!('IntersectionObserver' in window)) {
        slots.forEach(mountSlot);
        return;
      }
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          io.unobserve(entry.target);
          mountSlot(entry.target);
        }
      }, { rootMargin: '400px 0px' });
      slots.forEach((slot) => io.observe(slot));
    }

    const schedule = () => setTimeout(observeSlots, 0);
    if (document.readyState === 'complete') {
      schedule();
    } else {
      window.addEventListener('load', schedule, { once: true });
    }
  })();
})();
