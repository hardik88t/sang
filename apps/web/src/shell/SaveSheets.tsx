import { useState } from 'react';
import { LibrarySheets } from './LibrarySheets.tsx';
import type { Saving } from './sheets.ts';

/** Keeps videos in playlists they have, or in a new one. For where there are no pages around it: a room, a film alone. */
export function SaveSheets({ open, onClose, saving }: { open: boolean; onClose: () => void; saving: Saving }) {
  const [anew, setAnew] = useState(false);
  const both = { onClose, onOpen: () => setAnew(true) };
  return (
    <>
      <LibrarySheets {...both} open={open && !anew} ask={{ is: 'save', saving }} />
      {anew && <LibrarySheets {...both} open={open} ask={{ is: 'newPlaylist', saving }} />}
    </>
  );
}
