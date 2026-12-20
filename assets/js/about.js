(() => {
  'use strict';

  const canvas = document.getElementById('world-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const room = document.querySelector('article.about-room');
  const sortBtn = document.querySelector('button.sort-trigger');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!canvas || !ctx || !room) return;

  let rafId = null;
  let lastW = 0;
  let lastH = 0;
  let prevTime = performance.now();

  const CHAOS_KEY = 'sk-chaos-sorted';
  let savedCalm = false;
  try {
    savedCalm = localStorage.getItem(CHAOS_KEY) === '1';
  } catch (_) { /* ignore */ }
  const startCalm = reducedMotion.matches || savedCalm;

  let entropy = startCalm ? 0 : 1.0;
  let isCalm = startCalm;
  let sortPhase = startCalm ? 'calm' : 'idle';
  let forceHolding = false;
  let holdCharge = startCalm ? 1 : 0;
  let sortSeqTime = 0;
  let btnProx = 0;
  let btnX = 0;
  let btnY = 0;
  let btnRot = 0;
  let btnSx = 1;
  let btnSy = 1;
  let btnTextOpacity = startCalm ? 0 : 1;
  let wobbleFreq = 2.6;
  const wavePhases = [0, 1.9, 4.1];
  let nextTwitchAt = performance.now() + 2400;
  let twitchUntil = 0;
  let lastHoldSparkAt = 0;
  let colorProgressOverride = null;
  let forceWaveStart = -1;
  let waveOrigin = null;
  let currentVibAmp = 0;

  // 14 orbiting Force shards around the "Sort it out?" focal point
  const btnShards = Array.from({ length: 14 }, (_, i) => ({
    angle: (i / 14) * Math.PI * 2,
    speed: (i % 2 === 0 ? 1 : -1) * (0.48 + (i % 4) * 0.16),
    pad: 14 + (i % 3) * 8,
    len: 7 + (i % 4) * 2.5,
    isRed: i % 2 === 0
  }));

  let glyphSlots = [];
  let glyphsLocked = false;
  let glyphCursor = 0;
  let lastGlyphTick = 0;
  let glyphObserver = null;
  const visibleContainers = new Set();
  const lastUi = {};

  const GLYPH_POOL = ['#', '%', '&', '*', '+', '?', '!', '/', '\\', '|', '~', '^', '=', '<', '>', '0', '1', '3', '7', '9'];
  const NARROW_POOL = ['!', '|', '/', '\\', ':', ';', '1', '^', '*'];

  const pointer = { x: -9999, y: -9999, active: false };
  const updatePointer = (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  };
  window.addEventListener('pointermove', updatePointer, { passive: true });
  window.addEventListener('pointerdown', updatePointer, { passive: true });
  window.addEventListener('mousemove', updatePointer, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => {
    pointer.active = false;
  });

  // 16 x 10 = 160 repeated vector needles covering the surface up close
  const COLS = 16;
  const ROWS = 10;
  const needles = Array.from({ length: COLS * ROWS }, (_, i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const vx = Math.cos(i * 1.91) * 0.034;
    const vy = Math.sin(i * 2.73) * 0.028;
    const vAngle = (i % 2 === 0 ? 1 : -1) * (0.34 + (i % 5) * 0.14);
    return {
      idx: i,
      col,
      row,
      tx: (col + 0.5) / COLS,
      ty: (row + 0.5) / ROWS,
      cx: ((i * 0.7548776662466927 + 0.13) % 1) * 0.94 + 0.03,
      cy: ((i * 0.5698402909980532 + 0.29) % 1) * 0.92 + 0.04,
      cAngle: ((i * 2.39996) % (Math.PI * 2)) - Math.PI,
      vx,
      vy,
      vAngle,
      baseVx: vx,
      baseVy: vy,
      baseVAngle: vAngle,
      len: 22 + (i % 4) * 9,
      hasNode: i % 3 === 0,
      isTension: i % 5 === 0,
      blueGlow: 0,
      clashFlash: 0,
      clashUntil: 0,
      rx: 0,
      ry: 0,
      hx: 0,
      hy: 0
    };
  });

  // Lightweight Blue-vs-Red lightsaber clash VFX pools
  const MAX_CLASHES = 28;
  const MAX_SPARKS = 120;
  const clashes = [];
  const sparks = [];

  function segmentIntersection(a, b) {
    const ax1 = a.rx - a.hx;
    const ay1 = a.ry - a.hy;
    const ax2 = a.rx + a.hx;
    const ay2 = a.ry + a.hy;
    const bx1 = b.rx - b.hx;
    const by1 = b.ry - b.hy;
    const bx2 = b.rx + b.hx;
    const by2 = b.ry + b.hy;

    // AABB quick reject
    if (Math.max(ax1, ax2) < Math.min(bx1, bx2) || Math.max(bx1, bx2) < Math.min(ax1, ax2)) return null;
    if (Math.max(ay1, ay2) < Math.min(by1, by2) || Math.max(by1, by2) < Math.min(ay1, ay2)) return null;

    const rX = ax2 - ax1;
    const rY = ay2 - ay1;
    const sX = bx2 - bx1;
    const sY = by2 - by1;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-5) return null;

    const qpX = bx1 - ax1;
    const qpY = by1 - ay1;
    const u = (qpX * sY - qpY * sX) / denom;
    const v = (qpX * rY - qpY * rX) / denom;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;

    return { x: ax1 + u * rX, y: ay1 + u * rY };
  }

  function spawnClash(ix, iy, blueNeedle, redNeedle, now) {
    blueNeedle.clashFlash = 1;
    redNeedle.clashFlash = 1;
    blueNeedle.clashUntil = now + 180;
    redNeedle.clashUntil = now + 260;

    // Physical recoil on red needle away from blue needle center
    const rdx = redNeedle.rx - blueNeedle.rx;
    const rdy = redNeedle.ry - blueNeedle.ry;
    const dist = Math.hypot(rdx, rdy) || 1;
    const nx = rdx / dist;
    const ny = rdy / dist;
    const impulse = 0.095;
    redNeedle.vx = Math.max(-0.14, Math.min(0.14, redNeedle.vx + nx * impulse));
    redNeedle.vy = Math.max(-0.14, Math.min(0.14, redNeedle.vy + ny * impulse));
    const spinSign = (blueNeedle.hx * redNeedle.hy - blueNeedle.hy * redNeedle.hx) >= 0 ? 1 : -1;
    redNeedle.vAngle = Math.max(-2.2, Math.min(2.2, redNeedle.vAngle + spinSign * 1.35));

    if (clashes.length >= MAX_CLASHES) clashes.shift();
    clashes.push({ x: ix, y: iy, age: 0, ttl: 0.28 });

    const baseAng = Math.atan2(ny, nx);
    for (let s = 0; s < 5; s++) {
      if (sparks.length >= MAX_SPARKS) sparks.shift();
      const spread = (Math.random() - 0.5) * Math.PI * 1.75;
      const ang = baseAng + spread;
      const speed = 95 + Math.random() * 125;
      const kind = s === 0 ? 0 : (s % 2 === 1 ? 1 : 2); // 0: white-hot, 1: blue, 2: red
      sparks.push({
        x: ix,
        y: iy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        age: 0,
        ttl: 0.24 + Math.random() * 0.14,
        kind
      });
    }
  }

  function wrapTextNodesInElement(root, density) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement && node.parentElement.closest('a, time, .glyph-slot, .glyph-word')) continue;
      if (node.nodeValue && /[A-Za-z0-9]/.test(node.nodeValue)) textNodes.push(node);
    }

    for (const tn of textNodes) {
      const str = tn.nodeValue;
      const seedBase = str.length * 17;
      const frag = document.createDocumentFragment();
      const parts = str.split(/(\s+)/);
      let charOffset = 0;

      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
          charOffset += part.length;
          continue;
        }

        const wordChildren = [];
        let hasSlot = false;
        let plain = '';

        for (let i = 0; i < part.length; i++) {
          const ch = part[i];
          const idx = charOffset + i;
          const isAlphaNum = /[A-Za-z0-9]/.test(ch);
          const h = ((idx * 2654435761 + seedBase * 1013904223) >>> 0) / 4294967296;
          if (isAlphaNum && h < density) {
            if (plain) {
              wordChildren.push(document.createTextNode(plain));
              plain = '';
            }
            const span = document.createElement('span');
            span.className = 'glyph-slot';
            span.dataset.orig = ch;
            span.textContent = ch;
            wordChildren.push(span);
            hasSlot = true;
          } else {
            plain += ch;
          }
        }
        if (plain) wordChildren.push(document.createTextNode(plain));

        if (hasSlot) {
          const wordSpan = document.createElement('span');
          wordSpan.className = 'glyph-word';
          for (const child of wordChildren) wordSpan.appendChild(child);
          frag.appendChild(wordSpan);
        } else {
          frag.appendChild(document.createTextNode(part));
        }

        charOffset += part.length;
      }

      tn.replaceWith(frag);
    }
  }

  function buildGlyphSlotsOnce() {
    if (reducedMotion.matches) return;
    room.querySelectorAll('.who-zone p').forEach((el) => wrapTextNodesInElement(el, 0.22));
    room.querySelectorAll('.craft-zone h2, .path-zone h2').forEach((el) => wrapTextNodesInElement(el, 0.34));
    room.querySelectorAll('.craft-zone li').forEach((el) => wrapTextNodesInElement(el, 0.26));
    room.querySelectorAll('.path-zone dt > span').forEach((el) => wrapTextNodesInElement(el, 0.26));
    room.querySelectorAll('.next-zone p:first-child').forEach((el) => wrapTextNodesInElement(el, 0.22));
  }

  function unlockGlyphSlots() {
    for (const s of glyphSlots) {
      s.el.textContent = s.orig;
      s.el.classList.remove('is-scrambled', 'is-locked');
      s.el.style.width = '';
    }
    glyphsLocked = false;
  }

  function initGlyphSlots() {
    const nodes = Array.from(room.querySelectorAll('.glyph-slot'));
    const now = performance.now();

    nodes.forEach((el) => {
      const orig = el.dataset.orig || el.textContent;
      el.textContent = orig;
      el.classList.remove('is-scrambled', 'is-locked');
      el.style.width = '';
    });

    glyphSlots = nodes.map((el, i) => {
      const orig = el.dataset.orig || el.textContent;
      const w = el.getBoundingClientRect().width;
      const container = el.closest('.who-zone, .craft-zone, .path-zone, .next-zone');
      return {
        el,
        container,
        orig,
        width: w,
        threshold: 0.08 + (((i * 0.6180339887) % 1) * 0.88),
        period: 180 + ((i * 97) % 380),
        nextFlipAt: now + ((i * 53) % 280),
        poolIdx: i * 3,
        pool: /[iljtfI1r]/.test(orig) ? NARROW_POOL : GLYPH_POOL
      };
    });

    if (glyphObserver) {
      glyphObserver.disconnect();
      glyphObserver = null;
    }
    visibleContainers.clear();

    if (!isCalm && !reducedMotion.matches) {
      for (const s of glyphSlots) {
        if (s.width > 0) {
          s.el.style.width = `${s.width.toFixed(2)}px`;
          s.el.classList.add('is-locked');
        }
      }
      glyphsLocked = true;

      if (typeof IntersectionObserver !== 'undefined') {
        glyphObserver = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) visibleContainers.add(entry.target);
            else visibleContainers.delete(entry.target);
          }
        }, { rootMargin: '120px 0px' });
        room.querySelectorAll('.who-zone, .craft-zone, .path-zone, .next-zone').forEach((c) => {
          visibleContainers.add(c);
          glyphObserver.observe(c);
        });
      }
    } else {
      glyphsLocked = false;
    }
  }

  function computeSortColor(progress, isDark) {
    const p = Math.max(0, Math.min(1, progress));
    const c0 = isDark ? [255, 59, 36] : [220, 42, 22];
    const c1 = isDark ? [124, 96, 255] : [98, 62, 232];
    const c2 = isDark ? [46, 196, 255] : [15, 86, 255];
    let r; let g; let b;
    if (p < 0.5) {
      const k = p * 2;
      r = Math.round(c0[0] + (c1[0] - c0[0]) * k);
      g = Math.round(c0[1] + (c1[1] - c0[1]) * k);
      b = Math.round(c0[2] + (c1[2] - c0[2]) * k);
    } else {
      const k = (p - 0.5) * 2;
      r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
      g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
      b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
    }
    return `rgb(${r}, ${g}, ${b})`;
  }

  function ensureCanvasSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w !== lastW || h !== lastH || canvas.width !== Math.round(w * dpr)) {
      lastW = w;
      lastH = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  function captureButtonCenter() {
    if (!sortBtn) return null;
    const rect = sortBtn.getBoundingClientRect();
    return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
  }

  function getButtonRect() {
    if (!sortBtn || sortPhase === 'calm') return null;
    const rect = sortBtn.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      cx: rect.left + rect.width * 0.5,
      cy: rect.top + rect.height * 0.5,
      hw: rect.width * 0.5,
      hh: rect.height * 0.5
    };
  }

  function spawnDissolveBurst(cx, cy) {
    if (clashes.length >= MAX_CLASHES) clashes.shift();
    clashes.push({ x: cx, y: cy, age: 0, ttl: 0.4 });
    for (let s = 0; s < 28; s++) {
      if (sparks.length >= MAX_SPARKS) sparks.shift();
      const ang = (s / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
      const speed = 140 + Math.random() * 210;
      const kind = s % 3 === 1 ? 1 : 0;
      sparks.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        age: 0,
        ttl: 0.36 + Math.random() * 0.2,
        kind
      });
    }
  }

  function startHold(now) {
    if (isCalm || sortPhase === 'transform' || sortPhase === 'dissolve') return;
    if (reducedMotion.matches) {
      completeSortToCalm(now, false);
      return;
    }
    forceHolding = true;
    sortPhase = 'holding';
    waveOrigin = captureButtonCenter();
  }

  function endHold() {
    if (!forceHolding) return;
    forceHolding = false;
    if (sortPhase === 'holding' && holdCharge >= 0.86) {
      sortPhase = 'transform';
      sortSeqTime = 0;
    }
  }

  function completeSortToCalm(now, persist = true) {
    if (!waveOrigin) {
      waveOrigin = captureButtonCenter() || { x: window.innerWidth * 0.35, y: window.innerHeight * 0.5 };
    }
    entropy = 0;
    holdCharge = 1;
    isCalm = true;
    forceHolding = false;
    sortPhase = 'calm';
    currentVibAmp = 0;
    colorProgressOverride = null;
    btnTextOpacity = 0;
    if (forceWaveStart < 0) forceWaveStart = now;

    if (persist) {
      try { localStorage.setItem(CHAOS_KEY, '1'); } catch (_) { /* ignore */ }
    }

    if (sortBtn) {
      sortBtn.disabled = true;
      sortBtn.tabIndex = -1;
      const wrap = sortBtn.closest('.sort-wrap');
      if (wrap) wrap.setAttribute('aria-hidden', 'true');
    }

    unlockGlyphSlots();
    if (glyphObserver) {
      glyphObserver.disconnect();
      glyphObserver = null;
    }
  }

  function updateGlyphSlots(now) {
    if (!glyphSlots.length) return;
    if (isCalm || entropy <= 0.002 || reducedMotion.matches) {
      if (glyphsLocked) unlockGlyphSlots();
      return;
    }
    if (!glyphsLocked) initGlyphSlots();

    const activeSort = sortPhase === 'holding' || sortPhase === 'transform';
    const minInterval = activeSort ? 50 : 85;
    if (now - lastGlyphTick < minInterval) return;
    lastGlyphTick = now;

    const speedFactor = activeSort ? 0.5 : 1.0;
    const len = glyphSlots.length;
    const maxFlips = 14;
    let flips = 0;

    if (activeSort) {
      for (let i = 0; i < len; i++) {
        const s = glyphSlots[i];
        if (entropy < s.threshold && s.el.textContent !== s.orig) {
          s.el.textContent = s.orig;
          s.el.classList.remove('is-scrambled');
        }
      }
    }

    for (let k = 0; k < len && flips < maxFlips; k++) {
      const idx = (glyphCursor + k) % len;
      const s = glyphSlots[idx];
      if (s.container && visibleContainers.size > 0 && !visibleContainers.has(s.container)) continue;
      if (entropy < s.threshold) {
        if (s.el.textContent !== s.orig) {
          s.el.textContent = s.orig;
          s.el.classList.remove('is-scrambled');
        }
      } else if (now >= s.nextFlipAt) {
        s.poolIdx = (s.poolIdx + 1) % s.pool.length;
        s.el.textContent = s.pool[s.poolIdx];
        s.el.classList.add('is-scrambled');
        s.nextFlipAt = now + s.period * speedFactor;
        flips++;
      }
    }
    glyphCursor = (glyphCursor + maxFlips) % len;
  }

  function syncEntropyUI(now) {
    const html = document.documentElement;
    const progress = 1 - entropy;
    const isDark = html.dataset.theme === 'dark';
    const vibClock = now * 0.058;

    const eStr = entropy.toFixed(3);
    const pStr = progress.toFixed(3);
    const colorP = colorProgressOverride !== null ? colorProgressOverride : progress;
    const cStr = computeSortColor(colorP, isDark);
    const calmStr = isCalm ? 'true' : 'false';
    const phaseStr = sortPhase;

    const st = room.style;
    if (lastUi.entropy !== eStr) { st.setProperty('--entropy', eStr); lastUi.entropy = eStr; }
    if (lastUi.progress !== pStr) { st.setProperty('--sort-progress', pStr); lastUi.progress = pStr; }
    if (lastUi.color !== cStr) {
      st.setProperty('--sort-color', cStr);
      html.style.setProperty('--about-sort-color', cStr);
      lastUi.color = cStr;
    }

    if (currentVibAmp > 0) {
      const vx = `${(Math.sin(vibClock) * 2.4 * currentVibAmp).toFixed(1)}px`;
      const vy = `${(Math.cos(vibClock * 1.29) * 2.4 * currentVibAmp).toFixed(1)}px`;
      if (lastUi.vibX !== vx) { st.setProperty('--vib-x', vx); lastUi.vibX = vx; }
      if (lastUi.vibY !== vy) { st.setProperty('--vib-y', vy); lastUi.vibY = vy; }
    } else if (lastUi.vibX !== '0px') {
      st.setProperty('--vib-x', '0px');
      st.setProperty('--vib-y', '0px');
      lastUi.vibX = lastUi.vibY = '0px';
    }

    const bxStr = `${btnX.toFixed(1)}px`;
    const byStr = `${btnY.toFixed(1)}px`;
    const brotStr = `${btnRot.toFixed(2)}deg`;
    const bsxStr = btnSx.toFixed(3);
    const bsyStr = btnSy.toFixed(3);
    const btoStr = btnTextOpacity.toFixed(2);
    if (lastUi.bx !== bxStr) { st.setProperty('--btn-x', bxStr); lastUi.bx = bxStr; }
    if (lastUi.by !== byStr) { st.setProperty('--btn-y', byStr); lastUi.by = byStr; }
    if (lastUi.brot !== brotStr) { st.setProperty('--btn-rot', brotStr); lastUi.brot = brotStr; }
    if (lastUi.bsx !== bsxStr) { st.setProperty('--btn-sx', bsxStr); lastUi.bsx = bsxStr; }
    if (lastUi.bsy !== bsyStr) { st.setProperty('--btn-sy', bsyStr); lastUi.bsy = bsyStr; }
    if (lastUi.bto !== btoStr) { st.setProperty('--btn-text-opacity', btoStr); lastUi.bto = btoStr; }

    if (lastUi.calm !== calmStr) { html.dataset.calm = calmStr; lastUi.calm = calmStr; }
    if (lastUi.phase !== phaseStr) { html.dataset.sortPhase = phaseStr; lastUi.phase = phaseStr; }
    const holdStr = forceHolding ? 'true' : 'false';
    if (lastUi.holding !== holdStr) { html.dataset.holding = holdStr; lastUi.holding = holdStr; }
    const chargedStr = holdCharge > 0.78 ? 'high' : (holdCharge > 0.42 ? 'mid' : 'low');
    if (lastUi.charged !== chargedStr) { html.dataset.sortCharged = chargedStr; lastUi.charged = chargedStr; }
  }

  function drawFrame(now, dt) {
    const { w, h } = ensureCanvasSize();
    if (!w || !h) return;
    const isDark = document.documentElement.dataset.theme === 'dark';
    const t = reducedMotion.matches ? 0 : now * 0.001;
    const btnRect = getButtonRect();

    // Update smooth pointer proximity & phase-integrated wobble frequency
    let targetProx = 0;
    let pDx = 0;
    let pDy = 0;
    let pDist = 9999;
    let pointerAngle = 0;
    if (btnRect && pointer.active && sortPhase !== 'calm' && sortPhase !== 'dissolve') {
      pDx = pointer.x - btnRect.cx;
      pDy = pointer.y - btnRect.cy;
      pDist = Math.hypot(pDx, pDy);
      if (pDist < 380) {
        targetProx = Math.pow(1 - pDist / 380, 1.2);
        pointerAngle = Math.atan2(pDy, pDx);
      }
    }
    btnProx += (targetProx - btnProx) * Math.min(1, dt * 9);
    wobbleFreq = 2.6 + btnProx * btnProx * 15.5 + holdCharge * 20.0;
    wavePhases[0] += dt * wobbleFreq;
    wavePhases[1] -= dt * wobbleFreq * 1.37;
    wavePhases[2] += dt * wobbleFreq * 1.73;

    if (reducedMotion.matches) {
      entropy = 0;
      holdCharge = 1;
      isCalm = true;
      sortPhase = 'calm';
      currentVibAmp = 0;
      colorProgressOverride = null;
    } else if (sortPhase === 'idle') {
      entropy = 1.0;
      holdCharge = 0;
      currentVibAmp = 0;
      btnTextOpacity = 1;

      const nd = pDist || 1;
      const leanX = btnProx > 0.01 ? (pDx / nd) * btnProx * 11 : 0;
      const leanY = btnProx > 0.01 ? (pDy / nd) * btnProx * 8 : 0;
      const leanRot = btnProx > 0.01 ? (pDx / nd) * btnProx * 2.8 : 0;

      if (now >= nextTwitchAt) {
        twitchUntil = now + 150;
        nextTwitchAt = now + 2600 + Math.random() * 1800;
      }
      const inTwitch = now < twitchUntil;
      const amp = (inTwitch ? 1.8 : 0) + btnProx * 2.0;
      const tremorX = amp > 0 ? Math.sin(wavePhases[0] * 1.4) * amp : 0;
      const tremorY = amp > 0 ? Math.cos(wavePhases[1] * 1.2) * amp : 0;
      const breathe = 1 + btnProx * 0.03 + Math.sin(t * 2.4) * (0.008 + btnProx * 0.012);

      btnX = leanX + tremorX;
      btnY = leanY + tremorY;
      btnRot = leanRot + (inTwitch ? Math.sin(wavePhases[0] * 2) * 1.5 : 0);
      btnSx = breathe;
      btnSy = breathe;
      colorProgressOverride = btnProx > 0.02 ? btnProx * 0.30 : null;
    } else if (sortPhase === 'holding') {
      if (forceHolding) {
        holdCharge = Math.min(1, holdCharge + dt * 0.88);
      } else {
        holdCharge = Math.max(0, holdCharge - dt * 2.1);
      }
      entropy = 1 - holdCharge * 0.72;
      currentVibAmp = holdCharge * 0.95 + (forceHolding ? 0.25 : 0);
      btnTextOpacity = 1;
      colorProgressOverride = null;

      // Kinetic dance intensifies as hold charges up
      const danceAmp = forceHolding ? 1 : holdCharge;
      btnX = Math.sin(wavePhases[0] * 1.1) * (5 + holdCharge * 11) * danceAmp;
      btnY = Math.sin(wavePhases[1] * 1.3) * (3 + holdCharge * 5.5) * danceAmp;
      btnRot = Math.sin(wavePhases[0] * 0.9) * (2.5 + holdCharge * 6) * danceAmp;
      btnSx = 1 + Math.sin(wavePhases[2] * 0.8) * (0.02 + holdCharge * 0.055);
      btnSy = 1 - Math.sin(wavePhases[2] * 0.8) * (0.015 + holdCharge * 0.045);

      if (forceHolding && btnRect && now - lastHoldSparkAt > Math.max(55, 130 - holdCharge * 75)) {
        lastHoldSparkAt = now;
        const ang = Math.random() * Math.PI * 2;
        const sx = btnRect.cx + Math.cos(ang) * (btnRect.hw + 4);
        const sy = btnRect.cy + Math.sin(ang) * (btnRect.hh + 4);
        if (sparks.length >= MAX_SPARKS) sparks.shift();
        sparks.push({
          x: sx,
          y: sy,
          vx: Math.cos(ang) * (85 + holdCharge * 120),
          vy: Math.sin(ang) * (85 + holdCharge * 120),
          age: 0,
          ttl: 0.24 + Math.random() * 0.14,
          kind: Math.random() > 0.45 ? 1 : 2
        });
      }

      if (holdCharge >= 1) {
        sortPhase = 'transform';
        sortSeqTime = 0;
        forceHolding = false;
      } else if (!forceHolding && holdCharge <= 0.005) {
        holdCharge = 0;
        sortPhase = 'idle';
      }
    } else if (sortPhase === 'transform') {
      sortSeqTime += dt;
      const rawV = Math.min(1, sortSeqTime / 0.48);
      const v = rawV < 0.5 ? 4 * rawV * rawV * rawV : 1 - Math.pow(-2 * rawV + 2, 3) / 2;
      btnSx = 1 - 0.62 * v;
      btnSy = rawV < 0.45 ? 1 + 0.14 * (rawV / 0.45) : 1.14 - 0.2 * ((rawV - 0.45) / 0.55);
      btnRot = 45 * v;
      btnX = Math.sin(now * 0.14) * 1.4 * (1 - rawV);
      btnY = Math.cos(now * 0.17) * 1.4 * (1 - rawV);
      btnTextOpacity = Math.max(0, 1 - rawV / 0.42);
      entropy = Math.max(0, 0.28 * (1 - v));
      holdCharge = 1;
      currentVibAmp = 0.7 * (1 - v);
      colorProgressOverride = null;

      if (sortSeqTime >= 0.48) {
        const cx = btnRect ? btnRect.cx : (waveOrigin ? waveOrigin.x : w * 0.35);
        const cy = btnRect ? btnRect.cy : (waveOrigin ? waveOrigin.y : h * 0.5);
        waveOrigin = { x: cx, y: cy };
        forceWaveStart = now;
        spawnDissolveBurst(cx, cy);
        unlockGlyphSlots();
        sortPhase = 'dissolve';
        sortSeqTime = 0;
      }
    } else if (sortPhase === 'dissolve') {
      sortSeqTime += dt;
      const w2 = Math.min(1, sortSeqTime / 0.28);
      btnRot = 45 + w2 * 90;
      btnSx = 0.38 * (1 - w2 * 0.88);
      btnSy = 0.94 * (1 - w2 * 0.88);
      btnX = 0;
      btnY = 0;
      btnTextOpacity = 0;
      entropy = 0;
      currentVibAmp = 0;
      if (sortSeqTime >= 0.28) {
        completeSortToCalm(now);
      }
    } else {
      currentVibAmp = 0;
      entropy = 0;
    }

    syncEntropyUI(now);
    updateGlyphSlots(now);

    ctx.clearRect(0, 0, w, h);

    const calm = 1 - entropy;
    const isMobile = w < 680;
    const isTablet = !isMobile && w < 1024;
    const stride = isMobile ? 5 : isTablet ? 2 : 1;
    const gridCols = isMobile ? 5 : isTablet ? 10 : COLS;
    const gridRows = isMobile ? 6 : isTablet ? 8 : ROWS;
    const maxActive = isMobile ? 30 : isTablet ? 80 : needles.length;
    const lenScale = isMobile ? 0.56 : isTablet ? 0.78 : 1.0;

    // Gentle living concentric arcs & diagonal meridian when calm
    if (calm > 0.08) {
      const ringAlpha = calm * (isDark ? 0.075 : 0.085) * (isMobile ? 0.65 : 1);
      ctx.strokeStyle = isDark
        ? `rgba(46, 196, 255, ${ringAlpha})`
        : `rgba(15, 86, 255, ${ringAlpha})`;
      ctx.lineWidth = 1;
      const cx = w * 0.66 + Math.cos(t * 0.25) * 18;
      const cy = h * 0.34 + Math.sin(t * 0.21) * 14;
      ctx.beginPath();
      const bases = [0.18, 0.32, 0.48];
      for (let i = 0; i < bases.length; i++) {
        const r = Math.min(w, h) * bases[i] + Math.sin(t * 0.55 + i * 1.1) * 8;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
      const shift = Math.sin(t * 0.32) * 28;
      ctx.moveTo(0, h * 0.72 + shift);
      ctx.lineTo(w, h * 0.16 - shift);
      ctx.stroke();
    }

    // Expanding shockwave pulse on calm snap
    if (forceWaveStart > 0) {
      const wt = (now - forceWaveStart) * 0.001;
      if (wt < 1.4) {
        const ox = waveOrigin ? waveOrigin.x : w * 0.35;
        const oy = waveOrigin ? waveOrigin.y : h * 0.5;
        const radius = (wt / 1.4) * Math.hypot(w, h) * 0.85;
        const alpha = (1 - wt / 1.4) * 0.52;
        ctx.strokeStyle = isDark
          ? `rgba(46, 196, 255, ${alpha})`
          : `rgba(15, 86, 255, ${alpha})`;
        ctx.lineWidth = 1.6 + (1 - wt / 1.4) * 2.8;
        ctx.beginPath();
        ctx.arc(ox, oy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Soft ambient cursor glow
    if (pointer.active) {
      const grad = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 220);
      if (isDark) {
        grad.addColorStop(0, 'rgba(46, 196, 255, 0.11)');
        grad.addColorStop(0.55, 'rgba(46, 196, 255, 0.03)');
        grad.addColorStop(1, 'rgba(46, 196, 255, 0)');
      } else {
        grad.addColorStop(0, 'rgba(15, 86, 255, 0.08)');
        grad.addColorStop(0.55, 'rgba(15, 86, 255, 0.025)');
        grad.addColorStop(1, 'rgba(15, 86, 255, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 220, 0, Math.PI * 2);
      ctx.fill();
    }

    const litNeedles = [];
    const activeRed = [];
    const quietNeedles = [];
    const quietCenter = [];
    const tensionNeedles = [];
    const tensionCenter = [];
    const nVibClock = now * 0.062;
    const pActive = pointer.active;
    const px = pointer.x;
    const py = pointer.y;

    for (let activeIdx = 0; activeIdx < maxActive; activeIdx++) {
      const i = activeIdx * stride;
      if (i >= needles.length) break;
      const n = needles[i];
      const keepRed = n.isTension && entropy > 0.15;

      if (!reducedMotion.matches && entropy > 0.01) {
        n.cx += n.vx * dt * entropy;
        n.cy += n.vy * dt * entropy;
        n.cAngle += n.vAngle * dt * entropy;
        if (n.cx < 0.02 || n.cx > 0.98) { n.vx *= -1; n.cx = Math.max(0.02, Math.min(0.98, n.cx)); }
        if (n.cy < 0.03 || n.cy > 0.97) { n.vy *= -1; n.cy = Math.max(0.03, Math.min(0.97, n.cy)); }
        // Relax post-clash recoil back toward calm drift speed
        if (Math.abs(n.vx) > 0.045) n.vx += (n.baseVx - n.vx) * Math.min(1, dt * 1.9);
        if (Math.abs(n.vy) > 0.045) n.vy += (n.baseVy - n.vy) * Math.min(1, dt * 1.9);
        if (Math.abs(n.vAngle) > Math.abs(n.baseVAngle) + 0.12) {
          n.vAngle += (n.baseVAngle - n.vAngle) * Math.min(1, dt * 2.2);
        }
      }

      if (n.clashFlash > 0) {
        n.clashFlash = Math.max(0, n.clashFlash - dt * 3.8);
      }

      const slotCol = activeIdx % gridCols;
      const slotRow = Math.floor(activeIdx / gridCols);
      const tx = (slotCol + 0.5) / gridCols;
      const ty = (slotRow + 0.5) / gridRows;
      const stillX = tx * w + Math.cos(t * 0.62 + slotCol * 0.48 + slotRow * 0.34) * 10;
      const stillY = ty * h + Math.sin(t * 0.50 + slotCol * 0.32 - slotRow * 0.44) * 10;
      const stillAngle = Math.sin(t * 0.85 - slotCol * 0.32 - slotRow * 0.24) * 0.42 - 0.16;

      const rawX = n.cx * w * entropy + stillX * calm;
      const rawY = n.cy * h * entropy + stillY * calm;

      let prox = 0;
      if (pActive && !keepRed) {
        const dxp = px - rawX;
        const dyp = py - rawY;
        if (dxp > -230 && dxp < 230 && dyp > -230 && dyp < 230) {
          const dist = Math.hypot(dxp, dyp);
          if (dist < 230) prox = Math.pow(1 - dist / 230, 1.35);
        }
      }

      if (keepRed) {
        n.blueGlow = 0;
      } else {
        const rate = prox > n.blueGlow ? 14 : 3.2;
        n.blueGlow += (prox - n.blueGlow) * Math.min(1, dt * rate);
        if (n.blueGlow < 0.008) n.blueGlow = 0;
      }

      const eLocal = keepRed ? entropy : entropy * (1 - prox * 0.85);
      const vibX = currentVibAmp > 0 ? Math.sin(nVibClock + i * 1.7) * 4.5 * currentVibAmp : 0;
      const vibY = currentVibAmp > 0 ? Math.cos(nVibClock * 1.2 + i * 2.3) * 4.5 * currentVibAmp : 0;
      const x = n.cx * w * eLocal + stillX * (1 - eLocal) + vibX;
      const y = n.cy * h * eLocal + stillY * (1 - eLocal) + vibY;
      let angle = n.cAngle * eLocal + stillAngle * (1 - eLocal);

      if (prox > 0.01) {
        angle += prox * 0.38 * Math.sin(Math.atan2(y - py, x - px) - angle);
      }

      const half = n.len * lenScale * 0.5;
      n.rx = x;
      n.ry = y;
      n.hx = Math.cos(angle) * half;
      n.hy = Math.sin(angle) * half;

      const inReadingLane = isMobile && x > w * 0.14 && x < w * 0.86 && y > 130;
      if (n.blueGlow > 0.03) litNeedles.push(n);
      else if (n.isTension && eLocal > 0.28) {
        (inReadingLane ? tensionCenter : tensionNeedles).push(n);
        if (entropy > 0.15) activeRed.push(n);
      } else (inReadingLane ? quietCenter : quietNeedles).push(n);
    }

    // Blue × Red clash intersection detection
    if (litNeedles.length && activeRed.length && !reducedMotion.matches) {
      for (let bi = 0; bi < litNeedles.length; bi++) {
        const b = litNeedles[bi];
        if (b.blueGlow <= 0.20 || now < b.clashUntil) continue;
        for (let ri = 0; ri < activeRed.length; ri++) {
          const r = activeRed[ri];
          if (now < r.clashUntil) continue;
          const hit = segmentIntersection(b, r);
          if (hit) {
            spawnClash(hit.x, hit.y, b, r, now);
            break;
          }
        }
      }
    }

    const strokeNeedles = (list, style, width, withNodes) => {
      if (!list.length) return;
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        ctx.moveTo(n.rx - n.hx, n.ry - n.hy);
        ctx.lineTo(n.rx + n.hx, n.ry + n.hy);
      }
      ctx.stroke();
      if (withNodes) {
        ctx.fillStyle = style;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const n = list[i];
          if (n.hasNode) ctx.rect(n.rx - 1.4, n.ry - 1.4, 2.8, 2.8);
        }
        ctx.fill();
      }
    };

    // Pass 1: Quiet needles (margin vs whisper center on mobile)
    const qaMargin = isMobile
      ? (isDark ? 0.13 + entropy * 0.08 : 0.13 + entropy * 0.07)
      : isTablet
        ? (isDark ? 0.10 + entropy * 0.08 : 0.10 + entropy * 0.07)
        : (isDark ? 0.15 + entropy * 0.11 : 0.15 + entropy * 0.10);
    strokeNeedles(quietNeedles, isDark ? `rgba(241, 237, 230, ${qaMargin})` : `rgba(17, 18, 22, ${qaMargin})`, 1, true);
    if (quietCenter.length) {
      const qaCenter = 0.035 + entropy * 0.025;
      strokeNeedles(quietCenter, isDark ? `rgba(241, 237, 230, ${qaCenter})` : `rgba(17, 18, 22, ${qaCenter})`, 1, false);
    }

    // Pass 2: Tension needles in Chaos (margin vs whisper center on mobile)
    const taMargin = isMobile
      ? 0.22 + entropy * 0.24
      : isTablet
        ? 0.16 + entropy * 0.16
        : 0.20 + entropy * 0.44;
    const twMargin = isMobile ? 1.15 : isTablet ? 1.15 : (entropy > 0.35 ? 1.4 : 1);
    strokeNeedles(tensionNeedles, isDark ? `rgba(255, 59, 36, ${taMargin})` : `rgba(220, 42, 22, ${taMargin})`, twMargin, false);
    if (tensionCenter.length) {
      const taCenter = 0.08 + entropy * 0.08;
      strokeNeedles(tensionCenter, isDark ? `rgba(255, 59, 36, ${taCenter})` : `rgba(220, 42, 22, ${taCenter})`, 0.9, false);
    }

    // Pass 3: Blue signal filaments connecting hovered needles
    if (litNeedles.length > 1) {
      ctx.strokeStyle = isDark ? 'rgba(56, 206, 255, 0.26)' : 'rgba(12, 82, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < litNeedles.length; i++) {
        const a = litNeedles[i];
        if (a.blueGlow <= 0.32) continue;
        for (let j = i + 1; j < litNeedles.length; j++) {
          const b = litNeedles[j];
          if (b.blueGlow <= 0.32) continue;
          const dx = a.rx - b.rx;
          const dy = a.ry - b.ry;
          if (dx * dx + dy * dy < 21025) {
            ctx.moveTo(a.rx, a.ry);
            ctx.lineTo(b.rx, b.ry);
          }
        }
      }
      ctx.stroke();
    }

    // Pass 4: Hovered blue needles
    if (litNeedles.length) {
      ctx.lineCap = 'round';
      for (let i = 0; i < litNeedles.length; i++) {
        const n = litNeedles[i];
        const g = n.blueGlow;
        const x1 = n.rx - n.hx;
        const y1 = n.ry - n.hy;
        const x2 = n.rx + n.hx;
        const y2 = n.ry + n.hy;

        ctx.strokeStyle = isDark ? `rgba(38, 196, 255, ${g * 0.28})` : `rgba(14, 88, 255, ${g * 0.20})`;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = isDark ? `rgba(56, 206, 255, ${0.35 + g * 0.65})` : `rgba(12, 82, 255, ${0.35 + g * 0.65})`;
        ctx.lineWidth = 1.2 + g * 1.4;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (g > 0.25) {
          ctx.fillStyle = isDark ? `rgba(195, 242, 255, ${g * 0.95})` : `rgba(12, 82, 255, ${g * 0.95})`;
          ctx.beginPath();
          ctx.arc(x2, y2, 2.3 + g * 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.lineCap = 'butt';
    }

    // Pass 5: Impacted blade flash + clash shock rings, starbursts, & sparks
    if (activeRed.length || litNeedles.length) {
      ctx.lineCap = 'round';
      ctx.beginPath();
      let hasFlash = false;
      for (let i = 0; i < activeRed.length; i++) {
        const n = activeRed[i];
        if (n.clashFlash > 0.05) {
          ctx.moveTo(n.rx - n.hx, n.ry - n.hy);
          ctx.lineTo(n.rx + n.hx, n.ry + n.hy);
          hasFlash = true;
        }
      }
      for (let i = 0; i < litNeedles.length; i++) {
        const n = litNeedles[i];
        if (n.clashFlash > 0.05) {
          ctx.moveTo(n.rx - n.hx, n.ry - n.hy);
          ctx.lineTo(n.rx + n.hx, n.ry + n.hy);
          hasFlash = true;
        }
      }
      if (hasFlash) {
        ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 248, 224, 0.95)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }

    // Update & render clash rings and starburst cores
    for (let i = clashes.length - 1; i >= 0; i--) {
      const c = clashes[i];
      c.age += dt;
      if (c.age >= c.ttl) {
        clashes.splice(i, 1);
        continue;
      }
      const p = c.age / c.ttl;
      const inv = 1 - p;

      // Shock ring
      ctx.strokeStyle = isDark
        ? `rgba(218, 244, 255, ${inv * 0.72})`
        : `rgba(15, 86, 255, ${inv * 0.62})`;
      ctx.lineWidth = 1 + inv * 1.8;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 4 + p * 24, 0, Math.PI * 2);
      ctx.stroke();

      // Hot 4-point starburst flash during first 45% of burst
      if (p < 0.45) {
        const fp = 1 - p / 0.45;
        const arm = 7 + fp * 11;
        ctx.strokeStyle = isDark
          ? `rgba(255, 255, 255, ${fp * 0.96})`
          : `rgba(220, 42, 22, ${fp * 0.85})`;
        ctx.lineWidth = 1.6 + fp * 1.4;
        ctx.beginPath();
        ctx.moveTo(c.x - arm, c.y);
        ctx.lineTo(c.x + arm, c.y);
        ctx.moveTo(c.x, c.y - arm);
        ctx.lineTo(c.x, c.y + arm);
        ctx.stroke();

        ctx.fillStyle = isDark
          ? `rgba(255, 255, 255, ${fp})`
          : `rgba(255, 255, 255, ${fp})`;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.8 + fp * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Update & render batched sparks (white-hot / Kyber blue / Chaos vermilion)
    if (sparks.length) {
      const drag = Math.pow(0.08, dt);
      const hotSparks = [];
      const blueSparks = [];
      const redSparks = [];

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.age += dt;
        if (s.age >= s.ttl) {
          sparks.splice(i, 1);
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= drag;
        s.vy *= drag;
        if (s.kind === 0) hotSparks.push(s);
        else if (s.kind === 1) blueSparks.push(s);
        else redSparks.push(s);
      }

      const drawSparkBatch = (list, style) => {
        if (!list.length) return;
        ctx.strokeStyle = style;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(s.x - s.vx * 0.045, s.y - s.vy * 0.045);
        }
        ctx.stroke();
      };

      ctx.lineCap = 'round';
      ctx.lineWidth = 1.5;
      drawSparkBatch(hotSparks, isDark ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 210, 80, 0.92)');
      drawSparkBatch(blueSparks, isDark ? 'rgba(56, 206, 255, 0.88)' : 'rgba(12, 82, 255, 0.85)');
      drawSparkBatch(redSparks, isDark ? 'rgba(255, 76, 46, 0.88)' : 'rgba(220, 42, 22, 0.85)');
      ctx.lineCap = 'butt';
    }

    // Pass 6: Frequency-reactive 3-layer wobbling Force membrane + orbiting shards around "Sort it out?"
    if (btnRect && sortPhase !== 'calm' && sortPhase !== 'dissolve' && !reducedMotion.matches) {
      const chargeP = 1 - entropy;
      const memColor = computeSortColor(colorProgressOverride !== null ? colorProgressOverride : chargeP, isDark);
      const tNorm = sortPhase === 'transform' ? Math.min(1, sortSeqTime / 0.48) : 0;
      const morphExp = sortPhase === 'transform' ? 2.6 - 1.6 * tNorm : 2.6;
      const wobbleAmp = sortPhase === 'transform'
        ? (1 - tNorm) * 4.0
        : 3.5 + btnProx * 3.3 + holdCharge * 5.0;
      const pullAmt = (sortPhase === 'idle' || sortPhase === 'holding') && pointer.active ? btnProx * 13 : 0;
      const rotRad = btnRot * Math.PI / 180;
      const localPAng = pointerAngle - rotRad;
      const rx = (btnRect.hw + 8) * (sortPhase === 'transform' ? btnSx * 1.12 : btnSx);
      const ry = (btnRect.hh + 6) * (sortPhase === 'transform' ? btnSy * 0.82 : btnSy);

      const traceMembrane = (radiusOffset, phaseOffset, ampScale, scaleFactor) => {
        const steps = 64;
        const p0 = wavePhases[0] + phaseOffset;
        const p1 = wavePhases[1] - phaseOffset * 1.3;
        const p2 = wavePhases[2] + phaseOffset * 1.7;
        const invExp = 2 / morphExp;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          const ct = Math.cos(theta);
          const st = Math.sin(theta);
          const baseX = Math.sign(ct) * Math.pow(Math.abs(ct), invExp) * ((rx + radiusOffset) * scaleFactor);
          const baseY = Math.sign(st) * Math.pow(Math.abs(st), invExp) * ((ry + radiusOffset) * scaleFactor);
          const harmonic = Math.sin(3 * theta + p0) * 0.45
            + Math.sin(5 * theta + p1) * 0.35
            + Math.sin(7 * theta + p2) * (0.20 + btnProx * 0.30);
          const bulge = pullAmt > 0
            ? Math.pow(Math.max(0, Math.cos(theta - localPAng)), 3) * pullAmt * scaleFactor
            : 0;
          const radial = Math.hypot(baseX, baseY) || 1;
          const push = harmonic * wobbleAmp * ampScale + bulge;
          const vx = baseX + (baseX / radial) * push;
          const vy = baseY + (baseY / radial) * push;
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      };

      ctx.save();
      ctx.translate(btnRect.cx, btnRect.cy);
      if (rotRad) ctx.rotate(rotRad);

      // Layer 0: Translucent base fill so text stays crisp over flying needles
      traceMembrane(0, 0, 1.0, 1.0);
      ctx.fillStyle = isDark ? 'rgba(12, 15, 22, 0.84)' : 'rgba(248, 244, 236, 0.88)';
      ctx.fill();

      // Organic expanding charge flood while holding / transforming
      if (holdCharge > 0.01) {
        traceMembrane(0, 0.35, 0.9, sortPhase === 'transform' ? 1 : Math.min(1, holdCharge));
        ctx.fillStyle = memColor;
        ctx.fill();
      }

      // Layer 1: Outer whisper harmonic ring
      traceMembrane(5.5, 1.4, 1.25, 1.0);
      ctx.strokeStyle = isDark
        ? `rgba(241, 237, 230, ${0.22 + btnProx * 0.26 + holdCharge * 0.25})`
        : `rgba(17, 18, 22, ${0.22 + btnProx * 0.24 + holdCharge * 0.22})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Layer 2: Primary high-energy membrane ring
      traceMembrane(0, 0, 1.0, 1.0);
      ctx.strokeStyle = sortPhase === 'transform' ? '#ffffff' : memColor;
      ctx.lineWidth = 1.8 + btnProx * 0.65 + holdCharge * 0.8;
      ctx.stroke();

      // Layer 3: Inner counter-wobbling harmonic ring (shifts toward Kyber blue as charged)
      traceMembrane(-3.5, -2.1, 0.85, 1.0);
      ctx.strokeStyle = (holdCharge > 0.45 || btnProx > 0.45)
        ? (isDark ? `rgba(56, 206, 255, ${0.32 + holdCharge * 0.48})` : `rgba(12, 82, 255, ${0.3 + holdCharge * 0.45})`)
        : (isDark ? 'rgba(241, 237, 230, 0.28)' : 'rgba(17, 18, 22, 0.25)');
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.restore();

      // Orbiting micro-shards accelerating with wobbleFreq
      const speedMult = (wobbleFreq / 2.6);
      const radScale = sortPhase === 'transform' ? Math.max(0.28, 1 - tNorm * 0.72) : (1 - btnProx * 0.16);
      const rxBase = btnRect.hw * radScale;
      const ryBase = btnRect.hh * radScale;
      const redPath = [];
      const lightPath = [];
      for (let i = 0; i < btnShards.length; i++) {
        const s = btnShards[i];
        s.angle += s.speed * speedMult * dt;
        const srX = rxBase + s.pad * radScale;
        const srY = ryBase + s.pad * 0.85 * radScale;
        const sx = btnRect.cx + Math.cos(s.angle) * srX;
        const sy = btnRect.cy + Math.sin(s.angle) * srY;
        const tang = s.angle + Math.PI * 0.5;
        const half = s.len * 0.5 * (1 + btnProx * 0.22);
        const seg = [sx - Math.cos(tang) * half, sy - Math.sin(tang) * half, sx + Math.cos(tang) * half, sy + Math.sin(tang) * half];
        if (s.isRed) redPath.push(seg);
        else lightPath.push(seg);
      }

      ctx.lineCap = 'round';
      ctx.lineWidth = 1.3 + btnProx * 0.5;
      ctx.strokeStyle = memColor;
      ctx.beginPath();
      for (let i = 0; i < redPath.length; i++) {
        const g = redPath[i];
        ctx.moveTo(g[0], g[1]);
        ctx.lineTo(g[2], g[3]);
      }
      ctx.stroke();

      ctx.strokeStyle = isDark ? 'rgba(241, 237, 230, 0.58)' : 'rgba(17, 18, 22, 0.48)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      for (let i = 0; i < lightPath.length; i++) {
        const g = lightPath[i];
        ctx.moveTo(g[0], g[1]);
        ctx.lineTo(g[2], g[3]);
      }
      ctx.stroke();
      ctx.lineCap = 'butt';

      // Subtle Force filaments linking closest hovered blue needles to the wobbling membrane
      if (btnProx > 0.30 && litNeedles.length) {
        const cx = btnRect.cx;
        const cy = btnRect.cy;
        const closest = litNeedles
          .map((n) => ({ n, d: Math.hypot(n.rx - cx, n.ry - cy) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 3);
        ctx.strokeStyle = isDark ? `rgba(56, 206, 255, ${(btnProx - 0.25) * 0.48})` : `rgba(12, 82, 255, ${(btnProx - 0.25) * 0.40})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < closest.length; i++) {
          const n = closest[i].n;
          const ang = Math.atan2(n.ry - cy, n.rx - cx);
          ctx.moveTo(n.rx, n.ry);
          ctx.lineTo(cx + Math.cos(ang) * (btnRect.hw + 6), cy + Math.sin(ang) * (btnRect.hh + 4));
        }
        ctx.stroke();
      }
    }
  }

  function tick(now) {
    if (document.hidden) {
      rafId = null;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
    prevTime = now;
    drawFrame(now, dt);
    if (!reducedMotion.matches) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    rafId = null;
  }

  function startLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    prevTime = performance.now();
    tick(prevTime);
  }

  if (sortBtn) {
    sortBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      startHold(performance.now());
      try { sortBtn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    });
    sortBtn.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && !isCalm) {
        e.preventDefault();
        sortPhase = 'transform';
        sortSeqTime = 0;
        holdCharge = 1;
        waveOrigin = captureButtonCenter();
      }
    });
  }

  document.addEventListener('pointerup', endHold);
  document.addEventListener('pointercancel', endHold);

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || isCalm) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'A')) return;
    e.preventDefault();
    startHold(performance.now());
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') endHold();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) startLoop();
  });

  window.addEventListener('resize', () => {
    drawFrame(performance.now(), 0.016);
  });

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      isCalm = true;
      entropy = 0;
      unlockGlyphSlots();
    }
    startLoop();
  });

  // Reset UI color cache when Light/Dark theme toggles
  const themeObserver = new MutationObserver(() => {
    lastUi.color = '';
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if (startCalm && sortBtn) {
    sortBtn.disabled = true;
    sortBtn.tabIndex = -1;
    const wrap = sortBtn.closest('.sort-wrap');
    if (wrap) wrap.setAttribute('aria-hidden', 'true');
  }

  if (!startCalm) {
    buildGlyphSlotsOnce();
    let glyphInitDone = false;
    const runGlyphInitOnce = () => {
      if (glyphInitDone) return;
      glyphInitDone = true;
      if (!isCalm && !reducedMotion.matches) initGlyphSlots();
    };
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(runGlyphInitOnce);
      setTimeout(runGlyphInitOnce, 1500);
    } else {
      runGlyphInitOnce();
    }
  }
  startLoop();
})();
