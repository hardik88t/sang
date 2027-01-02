/// <reference lib="dom" />
import type { Plugin, Rolldown } from 'vite';

type Chunk = Rolldown.OutputChunk;

/**
 * What the first page needs, by its address: the parts of the app and the answers of the server it
 * begins with. Without this the browser learns of each only after the main script ran, one round trip
 * after the other. Who is here, every page asks: that one is in index.html.
 */
interface First {
  at: RegExp;
  modules: string[];
  asks: string[];
}
/** The pages inside the frame, which shows the rooms beside them. */
const framed = (at: RegExp, page: string, ...asks: string[]): First => ({
  at,
  modules: ['shell/Shell.tsx', page],
  asks: [...asks, '/api/rooms'],
});
/** Those of the Library, whose routes also ask through features/library/ahead.ts. */
const library = (at: RegExp, page: string, ...asks: string[]): First => {
  const { modules, ...rest } = framed(at, page, ...asks);
  return { ...rest, modules: [...modules, 'features/library/ahead.ts'] };
};
const FIRST: First[] = [
  library(/^\/$/, 'screens/home/HomePage.tsx', '/api/home'),
  // Which videos it shows is behind the question mark, so those it asks for itself.
  library(/^\/library$/, 'screens/library/LibraryPage.tsx'),
  library(/^\/playlist\/([^/]+)$/, 'screens/playlist/PlaylistPage.tsx', '/api/playlists/$1'),
  library(/^\/video\/([^/]+)$/, 'screens/video/VideoPage.tsx', '/api/videos/$1'),
  framed(/^\/l\/([^/]+)$/, 'screens/shared/SharedPage.tsx'),
  // What was shared opens over Home.
  {
    at: /^\/share$/,
    modules: ['shell/Shell.tsx', 'screens/search/SharePage.tsx', 'screens/home/HomePage.tsx'],
    asks: ['/api/rooms'],
  },
  framed(/^\/rooms$/, 'screens/rooms/RoomsPage.tsx'),
  framed(/^\/rooms\/([^/]+)$/, 'screens/rooms/RoomDetailsPage.tsx', '/api/rooms/$1'),
  framed(/^\/you$/, 'screens/you/YouPage.tsx'),
  framed(/^\/you\/settings$/, 'screens/you/SettingsPage.tsx'),
  {
    at: /^\/you\/downloads$/,
    // Without it, nothing is known of what is here.
    modules: ['shell/Shell.tsx', 'screens/you/DownloadsPage.tsx', 'features/downloads/films.ts'],
    asks: ['/api/rooms'],
  },
  framed(/^\/you\/account$/, 'features/account/AccountPage.tsx', '/api/account/sessions'),
  framed(
    /^\/admin$/,
    'features/admin/AdminPage.tsx',
    ...['people', 'invites', 'settings', 'rooms'].map((what) => `/api/admin/${what}`),
  ),
  framed(/^\/admin\/log$/, 'features/admin/AdminLogPage.tsx', '/api/admin/log'),
  framed(/^\/admin\/storage$/, 'features/kept/StoragePage.tsx', '/api/admin/storage'),
  {
    at: /^\/r\/([^/]+)$/,
    modules: ['features/room/RoomPage.tsx', 'features/room/RoomHost.tsx'],
    asks: ['/api/rooms/$1'],
  },
  {
    at: /^\/watch\//,
    // The film may be on this device.
    modules: [
      'features/alone/WatchPage.tsx',
      'features/alone/AloneHost.tsx',
      'features/downloads/films.ts',
      'features/queue/QueuePanel.tsx',
    ],
    asks: [],
  },
  { at: /^\/signin$/, modules: ['features/auth/SignInPage.tsx'], asks: [] },
  { at: /^\/invite$/, modules: ['features/auth/InvitePage.tsx'], asks: [] },
];

/** Runs in the page, before the main script has come. */
function begin(first: [pattern: string, scripts: string[], asks: string[]][], gujarati: string[]) {
  const { pathname } = location;
  const [pattern = '', scripts = [], asks = []] = first.find(([at]) => new RegExp(at).test(pathname)) ?? [];
  const fetchNow = (address: string, how: Partial<HTMLLinkElement>) =>
    document.head.append(Object.assign(document.createElement('link'), { href: address, ...how }));
  if (document.documentElement.lang.startsWith('gu')) scripts.push(...gujarati);
  for (const script of scripts) fetchNow(script, { rel: 'modulepreload' });
  for (const ask of asks)
    fetchNow(pathname.replace(new RegExp(pattern), ask), { rel: 'preload', as: 'fetch', crossOrigin: '' });
}

export function firstLoad(): Plugin {
  let address = '';
  return {
    name: 'first-load',
    apply: 'build',
    generateBundle(_options, bundle) {
      // One with nothing but styles is taken out again after this, and its styles are linked.
      const isStyle = (ids: string[]) => ids.length > 0 && ids.every((id) => /\.css($|\?)/.test(id));
      const chunks = Object.values(bundle).filter(
        (file) => file.type === 'chunk' && !isStyle(file.moduleIds),
      ) as Chunk[];
      /** This file and all it stands on. */
      const withAll = (file: string, found = new Set<string>()): Set<string> => {
        const chunk = bundle[file];
        if (chunk?.type !== 'chunk' || isStyle(chunk.moduleIds) || found.has(file)) return found;
        found.add(file);
        for (const next of chunk.imports) withAll(next, found);
        return found;
      };
      const coming = new Set(chunks.filter(({ isEntry }) => isEntry).flatMap(({ fileName }) => [...withAll(fileName)]));
      const scriptsOf = (module: string) => {
        const chunk = chunks.find(({ moduleIds }) => moduleIds.some((id) => id.endsWith(`/src/${module}`)));
        if (!chunk) throw new Error(`${module} is no part of the app: see vite/firstLoad.ts`);
        return [...withAll(chunk.fileName)];
      };
      const toFetch = (modules: string[]) =>
        [...new Set(modules.flatMap(scriptsOf))].filter((file) => !coming.has(file)).map((file) => `/${file}`);
      const first = FIRST.map(({ at, modules, asks }) => [at.source, toFetch(modules), asks]);
      const listed = FIRST.flatMap(({ modules }) => modules);
      for (const { facadeModuleId, isDynamicEntry } of chunks) {
        const page = isDynamicEntry && facadeModuleId?.match(/\/src\/(.*Page\.tsx)$/)?.[1];
        if (page && !listed.includes(page))
          throw new Error(`${page} comes up late: add it to FIRST in vite/firstLoad.ts`);
      }
      const file = this.emitFile({
        type: 'asset',
        name: 'first.js',
        source: `(${begin})(${JSON.stringify(first)}, ${JSON.stringify(toFetch(['gu/index.ts']))})`,
      });
      address = `/${this.getFileName(file)}`;
    },
    transformIndexHtml: () => [
      { tag: 'script', attrs: { src: address, async: true }, injectTo: 'head-prepend' as const },
    ],
  };
}
