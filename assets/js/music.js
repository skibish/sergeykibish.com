(() => {
  'use strict';

  const bill = document.querySelector('section.music-bill');
  if (!bill) return;

  const html = document.documentElement;
  let openSlug = null;

  function renderIframe(row, player) {
    const slot = row.querySelector('.embed-slot');
    if (!slot) return;

    const title = row.dataset.title || 'Music track';
    const isDark = html.dataset.theme === 'dark';

    if (player === 'apple' && row.dataset.appleEmbed) {
      slot.innerHTML = `<iframe src="${row.dataset.appleEmbed}" height="175" allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write" sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation" loading="lazy" title="${title} on Apple Music"></iframe>`;
    } else if (row.dataset.spotifyEmbed) {
      slot.innerHTML = `<iframe src="${row.dataset.spotifyEmbed}?utm_source=generator&theme=${isDark ? '0' : '1'}" height="152" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" title="${title} on Spotify"></iframe>`;
    }
    slot.dataset.activePlayer = player;
  }

  function setRowState(row, isOpen) {
    const btn = row.querySelector('button.music-select');
    const drawer = row.querySelector('.bill-drawer');
    const action = row.querySelector('.bill-action');
    const slot = row.querySelector('.embed-slot');

    row.dataset.open = isOpen ? 'true' : 'false';
    if (btn) btn.setAttribute('aria-expanded', String(isOpen));
    if (action) action.textContent = isOpen ? '× Close' : '+ Play';
    if (drawer) drawer.hidden = !isOpen;

    if (isOpen && slot && !slot.dataset.activePlayer) {
      renderIframe(row, 'spotify');
    }
  }

  bill.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const selectBtn = target.closest('button.music-select');
    if (selectBtn) {
      const row = selectBtn.closest('li[data-music-slug]');
      if (!row) return;
      const slug = row.dataset.musicSlug;
      const willOpen = openSlug !== slug;

      bill.querySelectorAll('li[data-music-slug]').forEach((item) => {
        setRowState(item, willOpen && item === row);
      });

      openSlug = willOpen ? slug : null;
      if (openSlug) html.dataset.musicRecord = openSlug;
      else delete html.dataset.musicRecord;
      return;
    }

    const playerBtn = target.closest('button[data-player]');
    if (playerBtn) {
      const row = playerBtn.closest('li[data-music-slug]');
      if (!row) return;
      const player = playerBtn.dataset.player;
      row.querySelectorAll('button[data-player]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === playerBtn));
      });
      renderIframe(row, player);
    }
  });
})();
