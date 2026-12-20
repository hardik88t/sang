// Light or dark, before the page draws (a plain script in <head>, so there's
// no flash of the wrong one): the choice in Settings, or the device's own.
(function () {
  var media = matchMedia('(prefers-color-scheme: light)');
  function choice() {
    try { return (JSON.parse(localStorage.getItem('wp-prefs')) || {}).theme || 'system'; } catch (e) { return 'system'; }
  }
  function apply(pick) {
    var c = pick || choice();
    var theme = c === 'light' || c === 'dark' ? c : media.matches ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'light' ? '#ffffff' : '#0f0f0f';
  }
  apply();
  media.addEventListener('change', function () { apply(); });
  window.addEventListener('storage', function (e) { if (e.key === 'wp-prefs') apply(); });
  window.__sangTheme = apply;
})();
