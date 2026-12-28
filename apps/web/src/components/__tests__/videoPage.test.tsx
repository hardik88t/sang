import { beforeAll, describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import {
  decodeVideoKey,
  encodeVideoKey,
  LibrariesResponseSchema,
  VideoDetailsSchema,
} from '@sang/core';
import { videoRouteId } from '@/lib/media';
import { MediaRow } from '@/components/library/MediaRow';

beforeAll(() => {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    location: { origin: 'https://sang.example' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

async function renderPage(path: string, { hosted, video, libraries = { canManage: true, libraries: [] } }: {
  hosted: boolean;
  video: unknown;
  libraries?: unknown;
}) {
  const { router } = await import('../../router');
  const qc = new QueryClient();
  const parsed = VideoDetailsSchema.parse(video);
  qc.setQueryData(['me'], hosted ? { hosted: true, user: { name: 'asha', admin: false }, audioUpload: parsed.audioStorage } : { hosted: false, user: null, audioUpload: true });
  qc.setQueryData(['libraries'], LibrariesResponseSchema.parse(libraries));
  qc.setQueryData(['movies'], { libraries: [], movies: [], recent: [], progress: {} });
  qc.setQueryData(['video', parsed.id], parsed);
  router.update({ history: createMemoryHistory({ initialEntries: [path] }) } as never);
  await router.load();
  Object.assign(globalThis, { window: globalThis, document: { referrer: '' } });
  try {
    return renderToString(<QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider>);
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
  }
}

describe('encodeVideoKey / decodeVideoKey', () => {
  it('round-trips plain keys, URLs with query strings, and Unicode paths', () => {
    for (const key of [
      'yt:testVid0001',
      'drive:abcde123456789012345',
      'url:https://cdn.example/watch?v=1&lang=hi#top',
      'Movies/日本語/Clip.mp4',
    ]) {
      const enc = encodeVideoKey(key);
      expect(enc.startsWith('k~')).toBe(true);
      expect(decodeVideoKey(enc)).toBe(key);
    }
  });

  it('rejects malformed keys', () => {
    for (const bad of ['', 'abc', 'k~', 'k~not!base64', 'k~a']) {
      expect(decodeVideoKey(bad)).toBeNull();
    }
  });
});

describe('videoRouteId', () => {
  it('prefers mediaId on hosted and encoded key on PC or when no mediaId exists', () => {
    expect(videoRouteId({ type: 'drive', id: 'F'.repeat(28) }, { hosted: true })).toBeNull();
    expect(videoRouteId({ type: 'youtube', id: 'testVid0001', mediaId: 'm1' }, { hosted: true })).toBe('m1');
    expect(videoRouteId({ type: 'youtube', id: 'testVid0001' }, { hosted: false })).toBe(encodeVideoKey('yt:testVid0001'));
    expect(videoRouteId({ type: 'film', id: 'Folder/Clip.mp4' }, { hosted: false })).toBe(encodeVideoKey('Folder/Clip.mp4'));
  });
});

describe('MediaRow chevron details link', () => {
  it('renders chevron link normally and hides it in multi-select picking mode', async () => {
    const renderRow = async (picking: boolean) => {
      const root = createRootRoute({ component: () => <Outlet /> });
      const idx = createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => (
          <MediaRow
            name="Demo"
            sub="YouTube"
            thumbs={[]}
            icon="youtube"
            detailsId="m1"
            {...(picking ? { picking: true, picked: false, onPick: () => {} } : { onOpen: () => {}, onMore: () => {} })}
          />
        ),
      });
      const vid = createRoute({ getParentRoute: () => root, path: '/video/$id', component: () => null });
      const r = createRouter({
        routeTree: root.addChildren([idx, vid]),
        history: createMemoryHistory({ initialEntries: ['/'] }),
      });
      await r.load();
      Object.assign(globalThis, { window: globalThis, document: { referrer: '' } });
      try {
        return renderToString(<RouterProvider router={r} />);
      } finally {
        Reflect.deleteProperty(globalThis, 'window');
        Reflect.deleteProperty(globalThis, 'document');
      }
    };
    const normal = await renderRow(false);
    expect(normal).toContain('href="/video/m1"');
    expect(normal).toContain('aria-label="Details for Demo"');

    const picking = await renderRow(true);
    expect(picking).not.toContain('href="/video/m1"');
  });
});

describe('VideoPage', () => {
  it('renders hosted YouTube page with audio upload enabled and no video copy button', async () => {
    const html = await renderPage('/video/myt1', {
      hosted: true,
      video: {
        id: 'myt1',
        mediaId: 'myt1',
        key: 'yt:testVid0001',
        type: 'youtube',
        name: 'Sample Clip',
        url: 'https://www.youtube.com/watch?v=testVid0001',
        owned: true,
        canRename: true,
        canManageAudio: true,
        audioStorage: true,
        visibility: 'private',
        copiesEnabled: true,
        lists: [],
        inPlaylist: false,
        watched: false,
        pos: 0,
        duration: 120,
        audioTracks: [{ id: 'a'.repeat(16), label: 'Hindi dub', src: '/api/media/myt1/audio/a', size: 2048, source: 'uploaded', canDelete: true }],
      },
    });
    expect(html).toContain('Sample Clip');
    expect(html).toContain('YouTube doesn’t let its videos be copied to Sang’s storage');
    expect(html).toContain('Hindi dub');
    expect(html).toContain('Choose audio file');
    expect(html).toContain('Who can see it: Private');
  });

  it('shows graceful message when hosted R2 audio storage is not configured', async () => {
    const html = await renderPage('/video/myt2', {
      hosted: true,
      video: {
        id: 'myt2',
        mediaId: 'myt2',
        key: 'yt:testVid0002',
        type: 'youtube',
        name: 'No Storage Clip',
        owned: true,
        canRename: true,
        canManageAudio: true,
        audioStorage: false,
        visibility: 'private',
        copiesEnabled: false,
        lists: [],
        inPlaylist: false,
        watched: false,
        pos: 0,
        duration: 0,
        audioTracks: [],
      },
    });
    expect(html).toContain('Audio track uploads need storage configured on this Sang');
    expect(html).not.toContain('Choose audio file');
  });

  it('renders PC Sang video page without visibility controls and with sidecar + uploaded tracks', async () => {
    const id = encodeVideoKey('Local Film.mp4');
    const html = await renderPage(`/video/${id}`, {
      hosted: false,
      video: {
        id,
        key: 'Local Film.mp4',
        type: 'film',
        name: 'Local Film',
        owned: true,
        canRename: false,
        canManageAudio: true,
        audioStorage: true,
        lists: ['p1'],
        inPlaylist: true,
        watched: true,
        pos: 0,
        duration: 600,
        playable: true,
        audioTracks: [
          { id: 'sidecar-0', label: 'Commentary', src: '/media/Local%20Film.Commentary.m4a', source: 'sidecar', canDelete: false },
          { id: 'b'.repeat(16), label: 'Director cut', src: `/api/audio/${'b'.repeat(16)}`, size: 4096, source: 'uploaded', canDelete: true },
        ],
      },
      libraries: {
        canManage: true,
        libraries: [{ id: 'p1', name: 'Favorites', mine: true, items: [] }],
      },
    });
    expect(html).toContain('Local Film');
    expect(html).toContain('Favorites');
    expect(html).toContain('Commentary');
    expect(html).toContain('Director cut');
    expect(html).not.toContain('Who can see it');
    expect(html).not.toContain('Private');
    expect(html).not.toContain('Unlisted');
  });
});
