import { useState } from 'react';
import { LibrarySheets } from '@/shell/LibrarySheets.tsx';
import type { Saving } from '@/shell/sheets.ts';

/** Keeps what's on and what waits: in playlists they have, or in a new one. */
export function SaveQueue({ open, onClose, saving }: { open: boolean; onClose: () => void; saving: Saving }) {
  const [anew, setAnew] = useState(false);
  const both = { onClose, onOpen: () => setAnew(true) };
  return (
    <>
      <LibrarySheets {...both} open={open && !anew} ask={{ is: 'save', saving }} />
      {anew && <LibrarySheets {...both} open={open} ask={{ is: 'newPlaylist', saving }} />}
    </>
  );
}
