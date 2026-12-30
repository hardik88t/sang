import { ListPlus, Plus, Sofa } from 'lucide-react';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './theme.css';
import { AddSheet, type LinkKind } from '@/screens/library/AddSheet.tsx';
import { NewRoom } from '@/screens/rooms/NewRoom.tsx';
import { type Found, Search } from '@/screens/search/Search.tsx';
import { Frame } from '@/shell/Frame.tsx';
import { LinkProvider, pageIsUp, say, Toasts } from '@/ui';
import { FILMS, ME, PLAYLISTS, ROOMS } from './data.ts';
import { EntryScreen } from './entry.tsx';
import { RoomScreen } from './room.tsx';
import { go, RouterLink, useUrl } from './router.tsx';
import { Screen } from './screens.tsx';

const kindOf = (t: string): LinkKind | null => {
  if (!/^https:\/\/\S+\.\S+/.test(t)) return null;
  if (/drive\.google\.com\/drive\/folders/.test(t)) return 'drive-folder';
  if (/drive\.google\.com/.test(t)) return 'drive-video';
  if (/youtu/.test(t)) return /list=/.test(t) ? (/v=/.test(t) ? 'youtube-both' : 'youtube-list') : 'youtube';
  return /\.zip(\?|$)/.test(t) ? 'zip' : 'link';
};

function App() {
  const url = useUrl();
  const query = url.searchParams;
  const state = query.get('state');
  const [sheet, setSheet] = useState<'add' | 'room' | 'search' | null>(null);
  const [q, setQ] = useState('');
  document.documentElement.dataset.theme = query.get('theme') === 'light' ? 'light' : 'dark';
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input,textarea,select');
      if ((e.key === '/' && !typing) || (e.key === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setSheet('search');
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const close = () => setSheet(null);
  const path = url.pathname;
  const hit = (t: string) => t.toLowerCase().includes(q.trim().toLowerCase());
  const found: Array<{ title: string; items: Found[] }> = [
    {
      title: 'Rooms',
      items: ROOMS.filter((r) => hit(r.name)).map((r) => ({
        id: r.id,
        kind: 'room',
        title: r.name,
        href: r.href,
        sub: r.here.length ? 'People are inside' : r.last,
      })),
    },
    {
      title: 'Playlists',
      items: PLAYLISTS.filter((r) => hit(r.name)).map((r) => ({
        id: r.id,
        kind: 'playlist',
        title: r.name,
        href: r.href,
        sub: `${r.videos} videos`,
      })),
    },
    {
      title: 'Videos',
      items: Object.values(FILMS)
        .filter((f) => hit(f.title))
        .map((f) => ({ id: f.id, kind: 'video', title: f.title, href: f.href, poster: f.poster, sub: f.sub })),
    },
  ];
  const doing: Found[] = [
    { id: 'room', kind: 'do', title: 'New room', icon: Sofa, onSelect: () => setSheet('room') },
    { id: 'add', kind: 'do', title: 'Add a link', icon: Plus, onSelect: () => setSheet('add') },
    { id: 'list', kind: 'do', title: 'New playlist', icon: ListPlus, onSelect: () => say('New playlist') },
  ];
  if (/^\/(signin|invite)/.test(path)) return <EntryScreen path={path} query={query} />;
  const inRoom = path.startsWith('/r/');
  // As in the app: the room is there on every page while someone is in it, and only changes its shape.
  const room = (inRoom || query.get('mini') !== null) && <RoomScreen query={query} mini={!inRoom} />;
  if (inRoom) return room;
  return (
    <>
      <Frame
        path={path}
        me={{ name: ME, admin: true }}
        rooms={state === 'empty' ? [] : ROOMS}
        playlists={state === 'empty' ? [] : PLAYLISTS}
        downloading={1}
        onAdd={() => setSheet('add')}
        onSearch={() => setSheet('search')}
      >
        <Screen
          key={path}
          path={path}
          query={query}
          state={state}
          onNewRoom={() => setSheet('room')}
          onAdd={() => setSheet('add')}
        />
        <AddSheet
          open={sheet === 'add'}
          onClose={close}
          kindOf={kindOf}
          onAdd={(c) => {
            close();
            say(`${c.what}: ${c.link}`);
          }}
          onNewRoom={() => setSheet('room')}
        />
        <NewRoom
          open={sheet === 'room'}
          onClose={close}
          mostPeople={8}
          playlists={PLAYLISTS}
          onCreate={(r) => {
            close();
            say(`${r.name} is ready`);
            go('/rooms/friday');
          }}
        />
        <Search
          open={sheet === 'search'}
          onClose={close}
          q={q}
          onQ={setQ}
          recent={[...(found[2]?.items.slice(0, 4) ?? []), ...doing]}
          of={{ state: 'ready', data: found }}
          link={
            kindOf(q)
              ? {
                  label: 'Link to a video',
                  open: 'Play',
                  onOpen: () => say('Playing'),
                  onAdd: () => say('Added to your Library'),
                }
              : null
          }
        />
      </Frame>
      {room}
    </>
  );
}
createRoot(document.getElementById('app') as HTMLElement).render(
  <StrictMode>
    <LinkProvider value={RouterLink}>
      <App />
      <Toasts />
    </LinkProvider>
  </StrictMode>,
);
pageIsUp(); // everything here is made up, so there is nothing to wait for
