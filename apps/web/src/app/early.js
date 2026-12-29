// Written into the page itself (vite/early.ts), so it runs before the first paint and when no other file comes.

// A light page never starts dark. The rest is in prefs.ts.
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
// Right after an update some of Sang's servers are new and others aren't yet, so this page can name a file that the next
// one doesn't have. That's over within a minute: the page loads itself again until then. Without a connection it stays.
addEventListener(
  'error',
  async ({ target: part }) => {
    const file = part instanceof HTMLScriptElement ? part.src : part instanceof HTMLLinkElement ? part.href : '';
    const isUp = () => document.getElementById('app')?.childElementCount;
    if (!file.includes('/assets/') || isUp()) return;
    const again = 'sang:again';
    try {
      const since = Number(sessionStorage.getItem(again)) || Date.now();
      const ago = Date.now() - since;
      if (ago > 60_000 && ago < 600_000) return;
      sessionStorage.setItem(again, `${ago < 600_000 ? since : Date.now()}`);
      const { status } = await fetch(file, { method: 'HEAD', cache: 'no-store' });
      if (status === 404 || status === 200) setTimeout(() => isUp() || location.reload(), 1500);
    } catch {}
  },
  true,
);
