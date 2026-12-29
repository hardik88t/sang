import { liveSang } from '../src/bring/live.ts';
import { driveId, youTubeId } from './internet.ts';

export const SITE = 'https://before.test';
export const PASSWORD = 'correct horse';

const [one, two] = [youTubeId('one'), youTubeId('two')];
/** What Ana has there, as that site answers: it is shaped after the real one, running locally. */
export const LIBRARY = {
  libraries: [
    {
      id: 'a',
      name: 'Weekend',
      owned: true,
      mine: true,
      visibility: 'unlisted',
      share: 'k',
      hidden: [`yt:${two}`],
      items: [
        { kind: 'youtube', ref: one, name: 'One' },
        { kind: 'youtube', ref: two, name: 'Two' },
        { kind: 'link', ref: 'https://zip.sang.invalid/z/1/Ep.mp4', name: 'Ep' },
      ],
    },
    {
      id: 'b',
      name: 'Trips',
      owned: true,
      mine: true,
      visibility: 'private',
      hidden: [],
      items: [{ kind: 'drive_folder', ref: driveId('trips'), name: 'Trips' }],
    },
    {
      id: 'c',
      name: 'A series',
      owned: true,
      mine: true,
      visibility: 'private',
      hidden: [],
      items: [{ kind: 'zip', ref: 'm1', name: 'A series' }],
    },
    // An admin looks after this one, but it's someone else's.
    {
      id: 'd',
      name: 'Not mine',
      owned: false,
      mine: true,
      visibility: 'public',
      hidden: [],
      items: [{ kind: 'youtube', ref: 'x', name: 'X' }],
    },
  ],
  media: [
    {
      kind: 'link',
      ref: 'https://films.example/a.mp4',
      name: 'A',
      owned: true,
      visibility: 'public',
      lists: [],
      added: 3,
    },
    { kind: 'youtube', ref: one, name: 'One', owned: true, visibility: 'public', lists: ['a'], added: 2 },
    // The same film as in Weekend, and a smaller copy that only that site has.
    {
      kind: 'link',
      ref: 'https://zip.sang.invalid/z/1/Ep.mp4',
      name: 'Ep',
      owned: true,
      visibility: 'private',
      lists: [],
      added: 1,
    },
    {
      kind: 'link',
      ref: 'https://copy.sang.invalid/0a1b/film.mp4',
      name: 'Small',
      owned: true,
      visibility: 'private',
      lists: [],
      added: 1,
    },
    { kind: 'drive_file', ref: driveId('file'), name: 'File', owned: true, visibility: 'odd', lists: [], added: 1 },
  ],
  shared: [{ kind: 'youtube', ref: 'theirs', name: 'Theirs', owned: false, visibility: 'public', lists: [], added: 9 }],
};
export const FILMS = {
  recent: [{ movie: `yt:${one}`, title: 'One', pos: 30, duration: 100, at: 500 }],
  progress: {
    [`yt:${one}`]: [30, 100],
    [`drive:${driveId('file')}`]: [90, 90],
    'url:https://zip.sang.invalid/z/1/Ep.mp4': [1, 2],
    'p2p:x': [1, 2],
    [`yt:${two}`]: ['x', 1],
  },
  movies: [],
};

interface Differently {
  admin?: boolean;
  /** Whose session it gives. */
  name?: string;
  login?: () => Response;
  library?: () => Response;
}

/** Answers as the Sang before this one does. It knows Ana. */
export function theSiteBefore(more: Differently = {}) {
  const asked: { path: string; headers: Headers }[] = [];
  let open = 0;
  const binding = {
    async fetch(link: string, init: RequestInit) {
      const { pathname: path } = new URL(link);
      const headers = new Headers(init.headers);
      asked.push({ path, headers });
      if (path === '/api/auth/login') {
        if (more.login) return more.login();
        const sent = JSON.parse(String(init.body)) as { username: string; password: string };
        if (sent.username !== 'ana' || sent.password !== PASSWORD) return Response.json({}, { status: 403 });
        open++;
        return Response.json({ ok: true }, { headers: { 'set-cookie': 'sang_session=there; Path=/; HttpOnly' } });
      }
      if (headers.get('cookie') !== 'sang_session=there') return new Response('', { status: 401 });
      if (path === '/api/auth/logout') open--;
      else if (path === '/api/libraries') return more.library?.() ?? Response.json(LIBRARY);
      else if (path === '/api/movies') return Response.json(FILMS);
      else if (path !== '/api/me') throw new Error(`Never ask for ${path}`);
      return Response.json({ user: { name: more.name ?? 'ana', admin: more.admin ?? false } });
    },
  } as unknown as Fetcher;
  /** `open`: sessions that weren't ended. */
  return { asked, open: () => open, binding, live: liveSang(SITE, binding) };
}
