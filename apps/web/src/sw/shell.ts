// The app itself, kept on the device: Sang opens at once, also with a poor connection or none. Every build is kept as a
// whole, so a page never gets half of one and half of another.
import { isBefore, SHELLS } from './names.ts';

/** Written in by the build (vite/serviceWorker.ts). */
declare const SHELL: {
  /** Another one for every other set of files. */
  build: string;
  /** What opening Sang and playing a film that's here takes. */
  needed: readonly string[];
  /** Large parts, for the films a browser can't play by itself. */
  films: readonly string[];
  /** The page's script, as the page names it. A page without it is of another build. */
  main: string;
};

const PAGE = '/';
/** The server's own page and files come first, if they're here in this time. A phone's line often takes half a second,
    and the kept page may lack what was mended since. Without a connection nobody waits for it. */
const PATIENCE_MS = 1000;
const mine = `${SHELLS}${SHELL.build}`;
const isShell = (name: string) => name.startsWith(SHELLS);

/** Keeps this build. The page comes last: once it's there, so is everything it needs. */
export async function fill(): Promise<void> {
  const cache = await caches.open(mine);
  if (await cache.match(PAGE)) return;
  await fetchInto(cache, SHELL.needed);
  const page = await fetch(PAGE, { cache: 'no-cache' });
  // In the middle of a deploy the page and this script can be of two builds. The next visit tries again.
  if (!page.ok || !(await page.clone().text()).includes(SHELL.main)) throw new Error('The page is of another build');
  await cache.put(PAGE, page);
}

async function fetchInto(cache: Cache, paths: readonly string[]): Promise<void> {
  const one = async (path: string) => {
    if (await cache.match(path)) return;
    // Most files are the same as in the build before.
    const known = path.startsWith('/assets/') ? await caches.match(path) : undefined;
    const answer = known ?? (await fetch(path, { cache: path.startsWith('/assets/') ? 'default' : 'no-cache' }));
    if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
    await cache.put(path, answer);
  };
  await Promise.all(paths.map(one));
}

/** Without them a film kept on this device could play without its sound where there's no connection. */
export const fillForFilms = async () => fetchInto(await caches.open(mine), SHELL.films);

/** The build before stays too: a tab that has it open may still ask for a part. */
export async function forgetOld(): Promise<void> {
  const others = (await caches.keys()).filter((name) => isShell(name) && name !== mine);
  await Promise.all(others.slice(0, -1).map((name) => caches.delete(name)));
}

/**
 * The Sang before this one kept its app and films under this address too, up to gigabytes that nothing here can play.
 * Its worker keeps its app anew as long as it's the one that answers, so this waits until that is over.
 */
export async function forgetBefore(): Promise<void> {
  await Promise.all((await caches.keys()).filter(isBefore).map((name) => caches.delete(name)));
  const files = await navigator.storage?.getDirectory?.();
  await files?.removeEntry('sang-prepared', { recursive: true }).catch(() => {}); // most devices have none
}

/** The page of the newest build that's here whole. Names come in the order they were made. */
async function keptPage(): Promise<Response | undefined> {
  for (const name of (await caches.keys()).filter(isShell).reverse()) {
    const page = await (await caches.open(name)).match(PAGE);
    if (page) return page;
  }
  return undefined;
}

/** What comes from the server, unless that's slow, down or not to be reached: then what's kept, if anything is. */
async function inTime(coming: Promise<Response>, kept: () => Promise<Response | undefined>): Promise<Response> {
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), PATIENCE_MS));
  const first = await Promise.race([coming.catch(() => null), late]);
  return first?.ok ? first : ((await kept()) ?? coming);
}

/** So right after a deploy the new Sang opens, and with a poor connection the one that's here does. */
export function page({ request, preloadResponse }: FetchEvent, wait: (work: Promise<unknown>) => void) {
  // The browser asked already, while this worker was starting.
  const coming = Promise.resolve(preloadResponse).then((early: Response | undefined) => early ?? fetch(request));
  wait(coming.then((answer) => freshenPage(answer.clone())).catch(() => {}));
  return inTime(coming, keptPage);
}

/** What the page may do is in its headers, and those can change while its files don't. */
async function freshenPage(now: Response): Promise<void> {
  const cache = await caches.open(mine);
  const kept = await cache.match(PAGE);
  if (kept && now.ok && (await kept.text()) === (await now.clone().text())) await cache.put(PAGE, now);
}

const FIXED = new Set(SHELL.needed.filter((path) => !path.startsWith('/assets/')));
/** A file of the app. */
export const isPart = (path: string) => path.startsWith('/assets/') || FIXED.has(path);

export async function part(path: string): Promise<Response> {
  const cache = await caches.open(mine);
  // An icon has the same name in every build.
  if (FIXED.has(path)) return inTime(fetch(path), () => cache.match(path));
  const kept = (await cache.match(path)) ?? (await caches.match(path));
  if (kept) return kept;
  const answer = await fetch(path);
  // Large parts that few need come here when they're first used.
  if (answer.ok) await cache.put(path, answer.clone()).catch(() => {});
  return answer;
}
