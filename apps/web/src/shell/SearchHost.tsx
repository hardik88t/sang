import { t } from '@sang/words';
import { useQuery } from '@tanstack/react-query';
import { Moon, Settings2, Sofa, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useGo } from '@/app/go.ts';
import { shown } from '@/app/loaded.ts';
import { prefs, setPref } from '@/app/prefs.ts';
import { useSettled } from '@/app/useSettled.ts';
import { useStore } from '@/app/useStore.ts';
import { kindOf } from '@/features/library/pasted.ts';
import { homeQuery, playlistsQuery } from '@/features/library/queries.ts';
import { useVideos } from '@/features/library/useVideos.ts';
import { filmView, playlistView } from '@/features/library/view.ts';
import { KIND } from '@/screens/library/AddSheet.tsx';
import { matcher, ownLink } from '@/screens/search/match.ts';
import { type Found, Search } from '@/screens/search/Search.tsx';
import { count, type FilmView, happening, people, type RoomView } from '@/ui';
import type { SheetAsk } from './sheets.ts';

const MOST_VIDEOS = 12;

const asRoom = (room: RoomView): Found => ({
  id: room.id,
  kind: 'room',
  title: room.name,
  sub: room.here.length ? `${people(room.here)} · ${happening(room)}` : happening(room),
  href: room.href,
});
const asVideo = ({ id, title, sub, href, poster }: FilmView): Found => ({
  id,
  kind: 'video',
  title,
  sub,
  href,
  poster: poster ?? null,
});

/** One box for all of Sang: rooms, playlists, videos, things to do, and links. */
export function SearchHost({
  open,
  start = '',
  rooms,
  onClose,
  onOpen,
}: {
  open: boolean;
  /** What is typed already when it opens. */
  start?: string | undefined;
  rooms: readonly RoomView[];
  onClose: () => void;
  onOpen: (ask: SheetAsk) => void;
}) {
  const go = useGo();
  const [q, setQ] = useState(start);
  const theme = useStore(prefs).theme;
  const actions = useMemo<Found[]>(() => {
    const dark = theme !== 'light';
    return [
      { id: 'room', kind: 'do', title: t('New room'), icon: Sofa, onSelect: () => onOpen({ is: 'newRoom' }) },
      {
        id: 'theme',
        kind: 'do',
        title: dark ? t('Light theme') : t('Dark theme'),
        icon: dark ? Sun : Moon,
        onSelect: () => setPref('theme', dark ? 'light' : 'dark'),
      },
      { id: 'settings', kind: 'do', title: t('Settings'), icon: Settings2, href: '/you/settings' },
    ];
  }, [theme, onOpen]);

  const own = ownLink(q, location.origin);
  const kind = own ? null : kindOf(q);
  const words = useSettled(q.trim());
  const asked = open && words.length > 0 && !own && !kind;
  const lists = useQuery({ ...playlistsQuery, enabled: open });
  const { data: home } = useQuery({ ...homeQuery, enabled: open });
  const videos = useVideos({ in: 'all', q: words.slice(0, 100) }, asked);

  const hit = matcher(q);
  // What's known here answers at the first letter. The videos come when the server has looked.
  const near = [
    { title: t('Rooms'), items: rooms.filter((r) => hit(r.name, r.here.join(' '), r.film?.title)).map(asRoom) },
    {
      title: t('Playlists'),
      items: (lists.data?.playlists ?? [])
        .filter((list) => hit(list.name, list.by))
        .map(playlistView)
        .map(
          ({ id, name, href, videos: n, sub }): Found => ({
            id,
            kind: 'playlist',
            title: name,
            sub: `${count(n, 'video')} · ${sub}`,
            href,
          }),
        ),
    },
  ];
  const doing = { title: t('Do'), items: actions.filter((action) => hit(action.title)) };
  const found = [...near, doing];
  const films = shown(videos, (data) => [
    ...near,
    { title: t('Videos'), items: data.videos.slice(0, MOST_VIDEOS).map((video) => asVideo(filmView(video))) },
    doing,
  ]);
  const something = found.some((group) => group.items.length > 0);
  return (
    <Search
      open={open}
      onClose={() => {
        setQ('');
        onClose();
      }}
      q={q}
      onQ={setQ}
      recent={[
        ...rooms.slice(0, 3).map(asRoom),
        ...(home?.going ?? []).slice(0, 3).map((video) => asVideo(filmView(video))),
        ...actions,
      ]}
      link={
        own
          ? { label: t('A link in Sang'), open: t('Open'), onOpen: () => go(own) }
          : kind && {
              label: t(KIND[kind].label),
              ...(KIND[kind].list
                ? { open: t('Add to Library'), onOpen: () => onOpen({ is: 'add', text: q, now: 'add' }) }
                : {
                    open: t('Play'),
                    onOpen: () => onOpen({ is: 'add', text: q, now: 'play' }),
                    onAdd: () => onOpen({ is: 'add', text: q, now: 'add' }),
                  }),
            }
      }
      of={films.state !== 'ready' && something ? { state: 'ready', data: found } : films}
    />
  );
}
