import type { RoomRulesOwn } from '@sang/protocol';
// Every screen on made-up data, by address.
import { Info, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Prefs } from '@/app/prefs.ts';
import { Admin } from '@/screens/admin/Admin.tsx';
import { AdminLog } from '@/screens/admin/Log.tsx';
import { Storage, type StorageView } from '@/screens/admin/Storage.tsx';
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
import { type FilmView, type Level, type Loaded, say } from '@/ui';
import { COPIES, DAY, DETAILS, EVERY_ROOM, FILMS, GOING, NOW, PEOPLE, PLAYLISTS, ROOMS, SHARED } from './data.ts';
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
  const [site, setSite] = useState({ signUps: false, calls: true, chat: true, maxPeople: 8, callMax: 6 });
  const [storage, setStorage] = useState<StorageView>({ sort: 'new', by: '', pinned: false });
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
          { rooms: ROOMS, going: GOING, playlists: PLAYLISTS, shared: SHARED },
          { rooms: [], going: [], playlists: [], shared: [] },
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
        menuOf={(r) => [[{ label: 'Details', icon: Info, onSelect: () => go(`/rooms/${r.id}`) }]]}
      />
    );
  if (first === 'rooms') {
    const r = ROOMS.find((x) => x.id === second);
    if (!r) return <NotFound />;
    return (
      <RoomDetails
        me="asha"
        of={of({ ...DETAILS, id: r.id, name: r.name, people: [...r.here], visibility: level, kept, rules })}
        onShare={() => say('Room link copied')}
        onRename={nope}
        onLevel={() => setLevel(level === 'public' ? 'private' : 'public')}
        onPeople={nope}
        onPlaylists={nope}
        onKeep={setKept}
        onRules={(c) => setRules((x) => ({ ...x, ...c }))}
        onMost={nope}
        onBlock={(n) => say(`Blocked ${n}`)}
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
                follows: p.id === 'slow' ? { what: 'Google Drive folder' } : undefined,
              }
            : null,
        )}
        menu={[
          [
            { label: 'Rename', icon: Pencil, onSelect: nope },
            { label: 'Look for new ones', icon: RefreshCw, onSelect: nope },
          ],
          [
            {
              label: 'Delete playlist',
              icon: Trash2,
              danger: true,
              note: 'Its videos stay in your Library',
              onSelect: nope,
            },
          ],
        ]}
        menuOf={menuOf}
        onPlay={nope}
        onAdd={onAdd}
        onRefresh={nope}
        download={{ label: 'Download', coming: false, onPress: nope }}
        onLevel={nope}
        onMany={nope}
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
                levelFrom: 'Friday films',
                playlists: [{ id: 'fri', name: 'Friday films', href: '/playlist/fri', mine: true }],
                copy: {
                  state: 'making',
                  job: { doing: 'Copying', state: 'running', part: 0.38, partly: 'plays up to 41 min', onCancel: nope },
                },
                device: { state: 'none' },
                sound: {
                  add: 'yes',
                  tracks: [
                    { id: 'hi', label: 'Hindi', note: '48 MB', mine: true },
                    { id: 'ta', label: 'Tamil', note: 'From ravi', mine: false },
                  ],
                  coming: [
                    { id: 1, label: 'English', job: { doing: 'Sending', state: 'running', part: 0.6, onCancel: nope } },
                  ],
                },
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
        me={{ name: 'asha', admin: true }}
        downloads={{ videos: 2, bytes: 3.4e9, running: 1 }}
        app={{ label: 'Install Sang', note: 'As an app on this device, with its own icon', onPress: nope }}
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
            here: [FILMS.paper, { ...FILMS.orbit, sub: '2.6 GB' }],
            running: [
              {
                film: FILMS.lantern,
                job: { doing: 'Downloading', state: 'running', part: 0.62, partly: '4 min left', onPause: nope },
              },
            ],
            part: [
              {
                film: FILMS.snowline,
                job: { doing: 'Paused', state: 'paused', part: 0.4, onCarryOn: nope },
              },
              {
                film: FILMS.desert,
                job: {
                  doing: '',
                  state: 'failed',
                  why: 'This device is full. It goes on when there’s space.',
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
        onResetReactions={nope}
        reactions={
          <div className="grid h-24 place-items-center rounded-film bg-raised text-label text-muted">
            The bar’s editor goes here
          </div>
        }
      />
    );
  if (second === 'account')
    return (
      <Account
        me={{ name: 'asha' }}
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
  if (path === '/admin')
    return (
      <Admin
        me="asha"
        now={NOW}
        q=""
        onQ={nope}
        of={of({
          people: PEOPLE,
          peopleTotal: 6,
          invites: [{ id: 'i', by: 'asha', createdAt: NOW, expiresAt: NOW + DAY * 0.6 }],
          rooms: EVERY_ROOM,
          settings: site,
          storage: '31 GB of 40 GB',
        })}
        onInvite={nope}
        onEndInvite={nope}
        onNewPerson={nope}
        onPerson={nope}
        onCloseRoom={nope}
        onSettings={(c) => setSite((s) => ({ ...s, ...c }))}
      />
    );
  if (path === '/admin/storage')
    return (
      <Storage
        now={NOW}
        view={storage}
        onView={(c) => setStorage((s) => ({ ...s, ...c }))}
        of={of(
          {
            copies: COPIES,
            total: COPIES.length,
            used: 33.4e9,
            limit: 40e9,
            sounds: 1.2e9,
            converting: { used: 5400, limit: 21_600 },
            people: [
              { name: 'asha', bytes: 11.3e9 },
              { name: 'mira', bytes: 14.4e9 },
              { name: 'theo', bytes: 7.7e9 },
            ],
          },
          { copies: [], total: 0, used: 0, limit: 40e9, sounds: 0, converting: null, people: [] },
        )}
        onPlay={nope}
        onShrink={nope}
        onStopShrink={nope}
        onKeep={nope}
        onOnlyMine={nope}
        onRemove={nope}
        onDelete={nope}
        onCleanUp={nope}
      />
    );
  if (path === '/admin/log')
    return (
      <AdminLog
        of={of(
          {
            lines: [
              { id: '1', who: 'asha', did: 'closed the room Cartoons', when: '21:40', day: 'Today' },
              { id: '2', who: 'asha', did: 'made theo a trusted person', when: '18:02', day: 'Today' },
              { id: '3', who: 'asha', did: 'made an invite link', when: '09:15', day: 'Yesterday' },
            ],
          },
          { lines: [] },
        )}
      />
    );
  return <NotFound />;
}
