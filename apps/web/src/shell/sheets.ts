import type { PlaylistCard, VideoCard } from '@sang/protocol';
import { createContext, use } from 'react';
import type { ForRoom } from '@/features/library/places.ts';

/** What comes with it into a room. */
export interface IntoRoom {
  title: string;
  what: ForRoom;
}
/** What's saved to a playlist: some videos, or all of another one. */
export type Saving = { title: string } & ({ keys: readonly string[] } | { playlist: string });

/** Everything that opens over a page, whichever page it is. */
export type SheetAsk =
  | { is: 'newRoom'; bring?: IntoRoom }
  | { is: 'search'; text?: string | undefined }
  | {
      is: 'add';
      text?: string;
      /** The playlist it goes into. */
      to?: { id: string; name: string };
      /** Don't wait for a button. */
      now?: 'play' | 'add';
    }
  | LibraryAsk;
export type LibraryAsk =
  | { is: 'intoRoom'; bring: IntoRoom }
  | { is: 'save'; saving: Saving }
  | { is: 'newPlaylist'; saving?: Saving }
  | { is: 'renameVideo'; video: VideoCard }
  | { is: 'videoLevel'; video: VideoCard }
  | {
      is: 'removeVideos';
      keys: readonly string[];
      title: string;
      /** `by`: the admin takes away what someone else shared. */
      from: 'library' | 'history' | { by: string };
      done?: () => void;
    }
  | { is: 'removeSound'; id: string; label: string }
  | { is: 'renamePlaylist'; list: PlaylistCard }
  | { is: 'playlistLevel'; list: PlaylistCard }
  | { is: 'deletePlaylist'; list: PlaylistCard; done?: () => void };

export interface Sheets {
  open: (ask: SheetAsk) => void;
  newRoom: () => void;
  add: () => void;
  /** `text`: already typed, such as a link shared from another app. */
  search: (text?: string) => void;
}
const none = () => {};
export const SheetsContext = createContext<Sheets>({ open: none, newRoom: none, add: none, search: none });
export const useSheets = (): Sheets => use(SheetsContext);
