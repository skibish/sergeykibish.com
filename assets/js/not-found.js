(function () {
  var html = document.documentElement;
  var meta = document.getElementById('theme-color-meta');
  var png = document.getElementById('favicon-png');
  var svg = document.getElementById('favicon-svg');
  var backLink = document.getElementById('nf-back-link');
  var mediaDark = window.matchMedia('(prefers-color-scheme: dark)');

  function applyTheme(pref) {
    var dark = pref === 'dark' || (pref === 'auto' && mediaDark.matches);
    var theme = dark ? 'dark' : 'light';
    html.dataset.theme = theme;
    html.dataset.themePref = pref;

    if (meta) meta.content = dark ? meta.dataset.dark : meta.dataset.light;

    var key = 'about-chaos-' + theme;
    if (png) png.href = '/icons/' + key + '.png?v=' + (png.dataset.v || '1');
    if (svg) svg.href = '/icons/' + key + '.svg?v=' + (svg.dataset.v || '1');
  }

  function readPref() {
    try {
      var saved = localStorage.getItem('sk-theme');
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch (_) {}
    return 'auto';
  }

  window.addEventListener('storage', function (e) {
    if (e.key === 'sk-theme') applyTheme(readPref());
  });

  mediaDark.addEventListener('change', function () {
    if (readPref() === 'auto') applyTheme('auto');
  });

  if (backLink) {
    backLink.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      var sameOrigin = false;
      if (document.referrer) {
        try {
          sameOrigin = new URL(document.referrer).origin === window.location.origin;
        } catch (_) {}
      }
      if (sameOrigin && window.history.length > 1) {
        e.preventDefault();
        window.history.back();
      }
    });
  }

  // Zero-idle-CPU micro-parallax: runs ONLY on desktop pointermove
  var canParallax =
    window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (canParallax) {
    var rafId = 0;
    var nextX = 0;
    var nextY = 0;

    window.addEventListener(
      'pointermove',
      function (e) {
        nextX = (e.clientX / window.innerWidth) * 2 - 1;
        nextY = (e.clientY / window.innerHeight) * 2 - 1;
        if (!rafId) {
          rafId = window.requestAnimationFrame(function () {
            rafId = 0;
            html.style.setProperty('--px', nextX.toFixed(3));
            html.style.setProperty('--py', nextY.toFixed(3));
          });
        }
      },
      { passive: true }
    );
  }
})();
