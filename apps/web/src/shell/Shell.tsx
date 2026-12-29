import { useQuery } from '@tanstack/react-query';
import { Outlet, useLocation, useRouteContext } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { watchSession } from '@/app/whoIsHere.ts';
import { comingHere } from '@/features/downloads/coming.ts';
import { followLibrary, playlistsQuery } from '@/features/library/queries.ts';
import { playlistView } from '@/features/library/view.ts';
import { useRooms } from '@/screens/rooms/useRooms.ts';
import { later, useMedia, whenQuiet } from '@/ui';
import { Frame } from './Frame.tsx';
import { type SheetAsk, type Sheets, SheetsContext } from './sheets.ts';

// Fetched when the page is quiet, so opening one never waits and Home never waits for them.
const CODE = {
  newRoom: () => import('./NewRoomHost.tsx'),
  search: () => import('./SearchHost.tsx'),
  add: () => import('./AddHost.tsx'),
  library: () => import('./LibrarySheets.tsx'),
};
const NewRoomHost = later(async () => (await CODE.newRoom()).NewRoomHost);
const SearchHost = later(async () => (await CODE.search()).SearchHost);
const AddHost = later(async () => (await CODE.add()).AddHost);
const LibrarySheets = later(async () => (await CODE.library()).LibrarySheets);

/** Around every page of someone who is signed in, except the inside of a room. */
export function Shell() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const path = useLocation({ select: (l) => l.pathname });
  const rooms = useRooms();
  const downloading = useStore(comingHere);
  const views = rooms.data ?? [];
  // Only a wide window has room for their names.
  const named = useMedia('(min-width: 1200px)');
  const { data: lists } = useQuery({ ...playlistsQuery, enabled: named });
  /** The one that's open, and those that were, so that each can leave as it came. `n` makes every one a new one. */
  const [shown, setShown] = useState<Shown>({ open: 0, sheets: [] });
  const close = useCallback(() => setShown((now) => ({ ...now, open: 0 })), []);
  const sheets = useMemo<Sheets>(() => {
    const open = (ask: SheetAsk) =>
      setShown(({ sheets: before }) => {
        const n = 1 + Math.max(0, ...before.map((one) => one.n));
        return { open: n, sheets: [...before.slice(-1), { ask, n }] };
      });
    return {
      open,
      newRoom: () => open({ is: 'newRoom' }),
      add: () => open({ is: 'add' }),
      search: (text) => open({ is: 'search', text }),
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a sheet belongs to the page it was opened on
  useEffect(close, [path]);
  useEffect(followLibrary, []);
  useEffect(watchSession, []);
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
      for (const get of Object.values(CODE)) get().catch(() => {}); // It is asked for again when it's opened.
    });
  }, [settled]);
  return (
    <SheetsContext value={sheets}>
      <Frame
        path={path}
        me={{ name: viewer.username, admin: viewer.role === 'admin' }}
        rooms={views}
        downloading={downloading}
        playlists={(lists?.playlists ?? []).filter((list) => list.mine).map(playlistView)}
        onAdd={sheets.add}
        onSearch={() => sheets.search()}
      >
        <Outlet />
      </Frame>
      {shown.sheets.map(({ ask, n }) => {
        const common = { open: shown.open === n, onClose: close, onOpen: sheets.open };
        if (ask.is === 'newRoom') return <NewRoomHost key={n} {...common} bring={ask.bring} />;
        if (ask.is === 'search') return <SearchHost key={n} {...common} start={ask.text} rooms={views} />;
        if (ask.is === 'add') return <AddHost key={n} {...common} ask={ask} />;
        return <LibrarySheets key={n} {...common} ask={ask} />;
      })}
    </SheetsContext>
  );
}
interface Shown {
  /** 0: none. */
  open: number;
  sheets: { ask: SheetAsk; n: number }[];
}
