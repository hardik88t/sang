// Does a link play in this browser? Asked only when Sang itself was turned away
// by its site, which some sites do to servers and not to people.
const WAIT_MS = 12_000;

export async function opensHere(url: string): Promise<boolean> {
  if (/\.m3u8(\?|$)/i.test(url)) {
    return fetch(url, { signal: AbortSignal.timeout(WAIT_MS) }).then((r) => r.text()).then((t) => t.trimStart().startsWith('#EXTM3U'), () => false);
  }
  const v = document.createElement('video');
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      window.clearTimeout(timer);
      v.onloadedmetadata = null;
      v.onerror = null;
      v.removeAttribute('src');
      v.load();
      resolve(ok);
    };
    const timer = window.setTimeout(() => done(false), WAIT_MS);
    v.onloadedmetadata = () => done(true);
    v.onerror = () => done(false);
    v.muted = true;
    v.preload = 'metadata';
    v.src = url;
  });
}
