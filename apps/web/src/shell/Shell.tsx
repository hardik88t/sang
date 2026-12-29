import { useQuery } from '@tanstack/react-query';
import { Outlet, useLocation, useRouteContext } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { followLibrary, playlistsQuery } from '@/features/library/queries.ts';
import { playlistView } from '@/features/library/view.ts';
import { useRooms } from '@/screens/rooms/useRooms.ts';
import { roomView } from '@/screens/rooms/view.ts';
import { useMedia, whenQuiet } from '@/ui';
import { Frame } from './Frame.tsx';
import { type SheetAsk, type Sheets, SheetsContext } from './sheets.ts';

// Fetched when the page is quiet, so opening one never waits and Home never waits for them.
const CODE = {
  newRoom: () => import('./NewRoomHost.tsx'),
  search: () => import('./SearchHost.tsx'),
  add: () => import('./AddHost.tsx'),
  library: () => import('./LibrarySheets.tsx'),
};
const NewRoomHost = lazy(async () => ({ default: (await CODE.newRoom()).NewRoomHost }));
const SearchHost = lazy(async () => ({ default: (await CODE.search()).SearchHost }));
const AddHost = lazy(async () => ({ default: (await CODE.add()).AddHost }));
const LibrarySheets = lazy(async () => ({ default: (await CODE.library()).LibrarySheets }));

/** Around every page of someone who is signed in, except the inside of a room. */
export function Shell() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const path = useLocation({ select: (l) => l.pathname });
  const rooms = useRooms();
  const views = useMemo(
    () => (rooms.data ?? []).map((r) => roomView(r, viewer.username)),
    [rooms.data, viewer.username],
  );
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
      search: () => open({ is: 'search' }),
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a sheet belongs to the page it was opened on
  useEffect(close, [path]);
  useEffect(followLibrary, []);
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
      for (const get of Object.values(CODE)) void get();
    });
  }, [settled]);
  return (
    <SheetsContext value={sheets}>
      <Frame
        path={path}
        me={{ name: viewer.username }}
        rooms={views}
        playlists={(lists?.playlists ?? []).filter((list) => list.mine).map(playlistView)}
        onAdd={sheets.add}
        onSearch={sheets.search}
      >
        <Outlet />
      </Frame>
      {shown.sheets.map(({ ask, n }) => {
        const common = { open: shown.open === n, onClose: close, onOpen: sheets.open };
        return (
          <Suspense key={n}>
            {ask.is === 'newRoom' ? (
              <NewRoomHost {...common} bring={ask.bring} />
            ) : ask.is === 'search' ? (
              <SearchHost {...common} rooms={views} />
            ) : ask.is === 'add' ? (
              <AddHost {...common} ask={ask} />
            ) : (
              <LibrarySheets {...common} ask={ask} />
            )}
          </Suspense>
        );
      })}
    </SheetsContext>
  );
}
interface Shown {
  /** 0: none. */
  open: number;
  sheets: { ask: SheetAsk; n: number }[];
}
