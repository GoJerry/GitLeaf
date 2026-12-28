// Run before the stylesheets so a saved dark workspace does not flash white.
// The desktop profile is authoritative. The WebView copy only seeds the first paint.
(() => {
  const key = 'gitleaf.appearance';
  const media = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const normalize = (value) => ['light', 'dark'].includes(value) ? value : 'system';
  let saved = 'system', lastHost;
  try { saved = normalize(localStorage.getItem(key)); } catch { /* Private WebViews may block storage. */ }

  function apply(mode = saved) {
    mode = normalize(mode);
    const theme = mode === 'system' ? media.matches ? 'dark' : 'light' : mode;
    root.dataset.appearance = mode;
    root.dataset.theme = theme;
    const host = mode + '-' + theme;
    if (window.gitLeafDesktop && lastHost !== host) {
      lastHost = host;
      // Older hosts can still use the complete in-page theme.
      window.gitLeafDesktop.invoke('appearance', { mode, theme }).catch(() => {});
    }
  }

  function save(mode) {
    saved = normalize(mode);
    try { localStorage.setItem(key, saved); } catch { /* The application also saves this setting. */ }
    apply();
  }

  media.addEventListener('change', () => {
    if (root.dataset.appearance === 'system') apply('system');
  });
  window.gitLeafTheme = Object.freeze({ apply, save });
  apply();
})();
