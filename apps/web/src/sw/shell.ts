// The app itself, kept on the device: Sang opens at once, and without a connection. Every build is kept as a whole, so
// a page never gets half of one and half of another.

/** Written in by the build (vite/serviceWorker.ts). */
declare const SHELL: {
  /** Another one for every other set of files. */
  build: string;
  /** What opening Sang and playing a film that's here takes. */
  needed: readonly string[];
  /** The page's script, as the page names it. A page without it is of another build. */
  main: string;
};

const PAGE = '/';
const shell = (build: string) => `sang:shell:${build}`;
const mine = shell(SHELL.build);
const isShell = (name: string) => name.startsWith(shell(''));

/** Keeps this build. The page comes last: once it's there, so is everything it needs. */
export async function fill(): Promise<void> {
  const cache = await caches.open(mine);
  if (await cache.match(PAGE)) return;
  const fetchInto = async (path: string) => {
    if (await cache.match(path)) return;
    // Most files are the same as in the build before.
    const known = path.startsWith('/assets/') ? await caches.match(path) : undefined;
    const answer = known ?? (await fetch(path, { cache: path.startsWith('/assets/') ? 'default' : 'no-cache' }));
    if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
    await cache.put(path, answer);
  };
  await Promise.all(SHELL.needed.map(fetchInto));
  const page = await fetch(PAGE, { cache: 'no-cache' });
  // In the middle of a deploy the page and this script can be of two builds. The next visit tries again.
  if (!page.ok || !(await page.clone().text()).includes(SHELL.main)) throw new Error('The page is of another build');
  await cache.put(PAGE, page);
}

/** The build before stays too: a tab that has it open may still ask for a part. */
export async function forgetOld(): Promise<void> {
  const others = (await caches.keys()).filter((name) => isShell(name) && name !== mine);
  await Promise.all(others.slice(0, -1).map((name) => caches.delete(name)));
}

/** The page of the newest build that's here whole. Names come in the order they were made. */
export async function keptPage(): Promise<Response | null> {
  for (const name of (await caches.keys()).filter(isShell).reverse()) {
    const page = await (await caches.open(name)).match(PAGE);
    if (page) return page;
  }
  return null;
}

/** What the page may do is in its headers, and those can change while its files don't. */
export async function freshenPage(): Promise<void> {
  const cache = await caches.open(mine);
  const [kept, now] = [await cache.match(PAGE), await fetch(PAGE, { cache: 'no-cache' })];
  if (kept && now.ok && (await kept.text()) === (await now.clone().text())) await cache.put(PAGE, now);
}

const FIXED = new Set(SHELL.needed);
/** A file of the app. Its name says what's in it, or it belongs to this build. */
export const isPart = (path: string) => path.startsWith('/assets/') || FIXED.has(path);

export async function part(path: string): Promise<Response> {
  const cache = await caches.open(mine);
  const kept = (await cache.match(path)) ?? (path.startsWith('/assets/') ? await caches.match(path) : undefined);
  if (kept) return kept;
  const answer = await fetch(path);
  // Large parts that few need come here when they're first used.
  if (answer.ok && path.startsWith('/assets/')) await cache.put(path, answer.clone()).catch(() => {});
  return answer;
}
