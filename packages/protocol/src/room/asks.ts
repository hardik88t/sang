/**
 * What a room may ask the server for. The server answers in apps/server/src/rooms/asks.ts,
 * a room on one page (solo) through the same routes the page uses, a test with made-up ones.
 */
export interface Asks {
  /** May this account play this here, and what is it? Never an address: those are signed for each viewer. */
  'film.open': { in: { key: string; title?: string; account: string }; out: OpenedFilm };
  /** Where everyone here is in a film. */
  'progress.save': { in: { accounts: string[]; key: string; at: number; length: number | null }; out: undefined };
}

export type OpenedFilm =
  | {
      ok: true;
      key: string;
      title: string;
      kind: 'film' | 'youtube';
      /** Changes when the file behind the key does. */
      version?: string;
      length?: number;
      thumb?: string;
      /** It can't be played after this (a one-time link). */
      until?: number;
    }
  | { ok: false; text: string };
