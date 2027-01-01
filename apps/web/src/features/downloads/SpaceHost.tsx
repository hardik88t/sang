import { useMemo } from 'react';
import { currentAlone, currentRoom } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { device, type FilmHere } from './device.ts';
import { filmOn } from './lowSpace.ts';
import { SpaceSheet } from './SpaceSheet.tsx';
import { clearable } from './space.ts';
import { useFilmsHere } from './useDevice.ts';

const NONE: readonly FilmHere[] = [];

/** The sheet with the films that are here now. */
export function SpaceHost({ open, onClose }: { open: boolean; onClose: () => void }) {
  const films = useFilmsHere() ?? NONE;
  useStore(currentRoom);
  useStore(currentAlone);
  const on = filmOn();
  const { watched, own } = useMemo(() => clearable(films, on), [films, on]);
  const clear = async (some: readonly FilmHere[]) => {
    // What began to play since the sheet was drawn stays.
    const now = filmOn();
    await Promise.all(some.filter(({ key }) => key !== now).map(({ key }) => device.remove(key)));
    await device.again();
  };
  return <SpaceSheet open={open} onClose={onClose} watched={watched} own={own} onClear={clear} />;
}
