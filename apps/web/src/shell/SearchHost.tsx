import { useNavigate } from '@tanstack/react-router';
import { Moon, Settings2, Sofa, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { matcher, ownLink } from '@/screens/search/match.ts';
import { type Found, Search } from '@/screens/search/Search.tsx';
import { happening, people, type RoomView } from '@/ui';

/** What search looks through: rooms and things to do, and the Library once its thread's list is in. */
export function SearchHost({
  open,
  rooms,
  onClose,
  onNewRoom,
}: {
  open: boolean;
  rooms: readonly RoomView[];
  onClose: () => void;
  onNewRoom: () => void;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const theme = useStore(prefs).theme;
  const asFound = (r: RoomView): Found => ({
    id: r.id,
    kind: 'room',
    title: r.name,
    sub: r.here.length ? `${people(r.here)} · ${happening(r)}` : happening(r),
    href: r.href,
  });
  const actions = useMemo<Found[]>(() => {
    const dark = theme !== 'light';
    return [
      { id: 'room', kind: 'do', title: 'New room', icon: Sofa, onSelect: onNewRoom },
      {
        id: 'theme',
        kind: 'do',
        title: dark ? 'Light theme' : 'Dark theme',
        icon: dark ? Sun : Moon,
        onSelect: () => setPref('theme', dark ? 'light' : 'dark'),
      },
      { id: 'settings', kind: 'do', title: 'Settings', icon: Settings2, href: '/you/settings' },
    ];
  }, [theme, onNewRoom]);
  const hit = matcher(q);
  const own = ownLink(q, location.origin);
  return (
    <Search
      open={open}
      onClose={() => {
        setQ('');
        onClose();
      }}
      q={q}
      onQ={setQ}
      recent={[...rooms.slice(0, 4).map(asFound), ...actions]}
      link={own ? { label: 'A link in Sang', open: 'Open', onOpen: () => void navigate({ href: own } as never) } : null}
      of={{
        state: 'ready',
        data: [
          { title: 'Rooms', items: rooms.filter((r) => hit(r.name, r.here.join(' '), r.film?.title)).map(asFound) },
          { title: 'Do', items: actions.filter((a) => hit(a.title)) },
        ],
      }}
    />
  );
}
