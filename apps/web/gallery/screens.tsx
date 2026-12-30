// Every screen on made-up data, by address.

import type { RoomRulesOwn } from '@sang/protocol';
import { t } from '@sang/words';
import { Info, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Prefs } from '@/app/prefs.ts';
import { Home } from '@/screens/home/Home.tsx';
import { Library, type LibraryView } from '@/screens/library/Library.tsx';
import { NotFound } from '@/screens/NotFound.tsx';
import { Playlist } from '@/screens/playlist/Playlist.tsx';
import { RoomDetails } from '@/screens/rooms/RoomDetails.tsx';
import { Rooms } from '@/screens/rooms/Rooms.tsx';
import { Video } from '@/screens/video/Video.tsx';
import { Account } from '@/screens/you/Account.tsx';
import { Downloads } from '@/screens/you/Downloads.tsx';
import { Settings } from '@/screens/you/Settings.tsx';
import { You } from '@/screens/you/You.tsx';
import { type FilmView, type Level, type Loaded, say, span } from '@/ui';
import { AdminScreen } from './admin.tsx';
import { DAY, DETAILS, FILMS, GOING, LOOSE, ME, NOW, PLAYLISTS, ROOMS, SHARED, SOUND } from './data.ts';
import { menuOf } from './menu.ts';
import { go } from './router.tsx';

const nope = () => {};
const wait = async () => true;

export function Screen({
  path,
  query,
  state,
  onNewRoom,
  onAdd,
}: {
  path: string;
  query: URLSearchParams;
  state: string | null;
  onNewRoom: () => void;
  onAdd: () => void;
}) {
  const [prefs, setPrefs] = useState<Prefs>({
    theme: 'dark',
    language: 'system',
    toasts: true,
    reactions: true,
    effects: true,
    duck: false,
    wired: false,
    bluetooth: true,
    noise: 'clear',
    tidy: true,
    wifiOnly: false,
  });
  const [kept, setKept] = useState(true);
  const [rules, setRules] = useState<RoomRulesOwn>({});
  const [level, setLevel] = useState<Level>('unlisted');
  const [watched, setWatched] = useState(false);
  const [list, setList] = useState(PLAYLISTS[0]?.films ?? []);
  const empty = state === 'empty';
  const of = <T,>(data: T, none?: T): Loaded<T> =>
    state === 'loading' || state === 'offline'
      ? { state }
      : state === 'failed'
        ? { state, retry: nope }
        : { state: 'ready', data: empty && none !== undefined ? none : data };
  const [, first, second] = path.split('/');

  if (path === '/') {
    return (
      <Home
        of={of(
          { rooms: ROOMS, going: GOING, playlists: PLAYLISTS, loose: LOOSE, shared: SHARED },
          { rooms: [], going: [], playlists: [], loose: [], shared: [] },
        )}
        downloads={GOING.slice(0, 3)}
        menuOf={menuOf}
        onNewRoom={onNewRoom}
        onAdd={onAdd}
        onJoinByLink={onAdd}
      />
    );
  }
  if (first === 'rooms' && !second)
    return (
      <Rooms
        of={of({ rooms: ROOMS }, { rooms: [] })}
        onNewRoom={onNewRoom}
        menuOf={(r) => [[{ label: t('Details'), icon: Info, onSelect: () => go(`/rooms/${r.id}`) }]]}
      />
    );
  if (first === 'rooms') {
    const r = ROOMS.find((x) => x.id === second);
    if (!r) return <NotFound />;
    return (
      <RoomDetails
        me={ME}
        of={of({ ...DETAILS, id: r.id, name: r.name, people: [...r.here], visibility: level, kept, rules })}
        onShare={() => say(t('Room link copied'))}
        onRename={nope}
        onLevel={() => setLevel(level === 'public' ? 'private' : 'public')}
        onPeople={nope}
        onPlaylists={nope}
        onKeep={setKept}
        onRules={(c) => setRules((x) => ({ ...x, ...c }))}
        onMost={nope}
        onBlock={(n) => say(t('Blocked {name}', { name: n }))}
        onDelete={() => go('/rooms')}
      />
    );
  }
  if (first === 'library') {
    const view: LibraryView = {
      tab: (query.get('tab') as LibraryView['tab']) ?? 'playlists',
      sort: (query.get('sort') as LibraryView['sort']) ?? 'new',
      level: (query.get('level') as LibraryView['level']) ?? 'any',
      loose: query.has('loose'),
      q: query.get('q') ?? '',
    };
    const hrefFor = (c: Partial<LibraryView>) => {
      const v = { ...view, ...c };
      const q = new URLSearchParams({ tab: v.tab });
      if (v.sort !== 'new') q.set('sort', v.sort);
      if (v.level !== 'any') q.set('level', v.level);
      if (v.loose) q.set('loose', '1');
      if (v.q) q.set('q', v.q);
      return `/library?${q}`;
    };
    const all = (view.tab === 'history' ? GOING : view.tab === 'shared' ? SHARED : Object.values(FILMS)) as FilmView[];
    const films = all.filter((f) => f.title.toLowerCase().includes(view.q.toLowerCase()));
    return (
      <Library
        view={view}
        hrefFor={hrefFor}
        onView={(c) => go(hrefFor(c), true)}
        of={of(
          {
            playlists:
              view.tab === 'shared' ? [] : PLAYLISTS.filter((p) => p.name.toLowerCase().includes(view.q.toLowerCase())),
            films,
            total: films.length,
          },
          { playlists: [], films: [], total: 0 },
        )}
        menuOf={menuOf}
        onAdd={onAdd}
        onNewPlaylist={nope}
        onMany={(w, ids) => say(`${w}: ${ids.length}`)}
      />
    );
  }
  if (first === 'playlist') {
    const p = PLAYLISTS.find((x) => x.id === second);
    return (
      <Playlist
        of={of(
          p
            ? {
                ...p,
                films: empty ? [] : p.id === 'fri' ? list : p.films,
                videos: empty ? 0 : p.films.length,
                mine: true,
                level: 'unlisted',
                length: 41000,
                follows: p.id === 'slow' ? { what: t('Google Drive folder') } : undefined,
              }
            : null,
        )}
        menu={[
          [
            { label: t('Rename'), icon: Pencil, onSelect: nope },
            { label: t('Look for new ones'), icon: RefreshCw, onSelect: nope },
          ],
          [
            {
              label: t('Delete playlist'),
              icon: Trash2,
              danger: true,
              note: t('Its videos stay in your Library.'),
              onSelect: nope,
            },
          ],
        ]}
        menuOf={menuOf}
        onPlay={nope}
        onAdd={onAdd}
        onRefresh={nope}
        download={{ label: t('Download'), coming: false, onPress: nope }}
        onLevel={nope}
        onMany={nope}
        downloads
        onMove={(a, b) =>
          setList((l) => {
            const n = [...l];
            const [x] = n.splice(a, 1);
            if (x) n.splice(b, 0, x);
            return n;
          })
        }
      />
    );
  }
  if (first === 'video') {
    const f = (FILMS as Record<string, FilmView>)[second ?? ''];
    return (
      <Video
        of={of(
          f
            ? {
                id: f.id,
                title: f.title,
                poster: f.poster,
                length: f.length,
                at: f.at,
                watched,
                mine: true,
                source: { label: 'Google Drive', href: 'https://drive.google.com/' },
                trouble: f.trouble,
                level: 'unlisted',
                levelFrom: PLAYLISTS[0]?.name,
                playlists: [{ id: 'fri', name: PLAYLISTS[0]?.name ?? '', href: '/playlist/fri', mine: true }],
                copy: {
                  state: 'making',
                  job: {
                    doing: t('Copying'),
                    state: 'running',
                    part: 0.38,
                    partly: t('plays up to {time}', { time: span(2460) }),
                    onCancel: nope,
                  },
                },
                device: { state: 'none' },
                sound: SOUND,
              }
            : null,
        )}
        onPlay={nope}
        onRoom={onNewRoom}
        onRename={nope}
        onWatched={setWatched}
        onLevel={nope}
        onPlaylist={nope}
        onOutOf={nope}
        onCopy={nope}
        onDownload={nope}
        onExport={nope}
        onSound={nope}
        onRemove={() => go('/library')}
      />
    );
  }
  if (first === 'you' && !second)
    return (
      <You
        me={{ name: ME, admin: true }}
        downloads={{ videos: 2, bytes: 3.4e9, running: 1 }}
        app={{ label: t('Install Sang'), note: t('As an app on this device, with its own icon'), onPress: nope }}
        version="2026.12.29"
        leaving="no"
        onSignOut={nope}
      />
    );
  if (second === 'downloads')
    return (
      <Downloads
        of={of(
          {
            here: [
              { ...FILMS.paper, sub: `${t('Stays until you delete it')} · 310 MB` },
              { ...FILMS.orbit, sub: `${t('Goes in {days} days if you don’t watch it', { days: 7 })} · 2.6 GB` },
            ],
            running: [
              {
                film: FILMS.lantern,
                job: {
                  doing: t('Downloading'),
                  state: 'running',
                  part: 0.62,
                  partly: t('{time} left', { time: span(240) }),
                  onPause: nope,
                },
              },
            ],
            part: [
              {
                film: FILMS.snowline,
                job: { doing: t('Paused'), state: 'paused', part: 0.4, onCarryOn: nope },
              },
              {
                film: FILMS.desert,
                job: {
                  doing: '',
                  state: 'failed',
                  why: t('This device is full. It goes on when there’s space.'),
                  onRetry: nope,
                },
              },
            ],
            used: 3.4e9,
            others: 1.2e9,
            free: 41e9,
          },
          { here: [], running: [], part: [], used: 0, others: 0, free: null },
        )}
        can
        menuOf={menuOf}
        tidy={kept}
        onTidy={setKept}
        onDeleteAll={nope}
      />
    );
  if (second === 'settings')
    return (
      <Settings
        prefs={prefs}
        set={(k, v) => setPrefs((p) => ({ ...p, [k]: v }))}
        onLanguage={(language) => setPrefs((p) => ({ ...p, language }))}
        onResetReactions={nope}
        reactions={
          <div className="grid h-24 place-items-center rounded-film bg-raised text-label text-muted">
            {t('My reactions')}
          </div>
        }
      />
    );
  if (second === 'account')
    return (
      <Account
        me={{ name: ME }}
        now={NOW}
        freshLink={false}
        of={of({
          sessions: [
            { id: 'a', device: 'Chrome on Android', createdAt: NOW - DAY * 40, seenAt: NOW, here: true },
            { id: 'b', device: 'Firefox on Linux', createdAt: NOW - DAY * 9, seenAt: NOW - DAY * 2, here: false },
          ],
        })}
        onPassword={wait}
        onEnd={nope}
        onDelete={wait}
        onBring={wait}
        brought={{ bringing: 'done', stayed: { zips: ['Old cartoons'], films: 2, failed: 1 } }}
        onSheet={nope}
      />
    );
  if (first === 'admin') return <AdminScreen path={path} query={query} of={of} />;
  return <NotFound />;
}
