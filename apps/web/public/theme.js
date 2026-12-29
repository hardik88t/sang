// Runs before the first paint, so a light page never starts dark. The rest is in src/app/prefs.ts.
(() => {
  let theme;
  try {
    theme = JSON.parse(localStorage.getItem('sang:prefs') || '{}').theme;
  } catch {}
  if (theme !== 'dark' && theme !== 'light')
    theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
})();
