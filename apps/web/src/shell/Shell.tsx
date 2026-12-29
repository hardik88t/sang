import { Outlet, useLocation, useRouteContext } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useRooms } from '@/screens/rooms/useRooms.ts';
import { whenQuiet } from '@/ui';
import { Frame } from './Frame.tsx';
import { type Sheets, SheetsContext } from './sheets.ts';

// Fetched when the page is quiet, so opening one never waits and Home never waits for them.
const newRoom = () => import('./NewRoomHost.tsx');
const search = () => import('./SearchHost.tsx');
const NewRoomHost = lazy(async () => ({ default: (await newRoom()).NewRoomHost }));
const SearchHost = lazy(async () => ({ default: (await search()).SearchHost }));

type Open = 'newRoom' | 'search';

/** Around every page of someone who is signed in, except the inside of a room. */
export function Shell() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const path = useLocation({ select: (l) => l.pathname });
  const rooms = useRooms();
  const views = rooms.data ?? [];
  const [open, setOpen] = useState<Open | null>(null);
  const [used, setUsed] = useState<Record<Open, boolean>>({ newRoom: false, search: false });
  const [start, setStart] = useState({ text: '' });
  const close = () => setOpen(null);
  const sheets = useMemo<Sheets>(() => {
    const show = (which: Open) => () => {
      setUsed((now) => ({ ...now, [which]: true })); // it stays from then on, so it can leave as it came
      setOpen(which);
    };
    const search = (text = '') => {
      setStart({ text });
      show('search')();
    };
    return { newRoom: show('newRoom'), add: show('newRoom'), search };
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest('input,textarea,select,[contenteditable]');
      if ((event.key === '/' && !typing) || (event.key === 'k' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        sheets.search();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheets]);
  const settled = !rooms.isPending;
  useEffect(() => {
    if (!settled) return undefined;
    return whenQuiet(() => {
      void newRoom();
      void search();
    });
  }, [settled]);
  return (
    <SheetsContext value={sheets}>
      <Frame
        path={path}
        me={{ name: viewer.username }}
        rooms={views}
        playlists={[]}
        onAdd={sheets.add}
        onSearch={() => sheets.search()}
      >
        <Outlet />
      </Frame>
      <Suspense>
        {used.search && (
          <SearchHost open={open === 'search'} start={start} rooms={views} onClose={close} onNewRoom={sheets.newRoom} />
        )}
        {used.newRoom && <NewRoomHost open={open === 'newRoom'} onClose={close} />}
      </Suspense>
    </SheetsContext>
  );
}
