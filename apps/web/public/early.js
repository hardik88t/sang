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
// The button in index.html, for when the app itself never came. An installed app has no reload button of its own.
document.addEventListener('click', (event) => {
  if (event.target.closest('.hello button')) location.reload();
});
