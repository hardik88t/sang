// A room's queue: what plays after this video. It belongs to the room and goes
// away with it; a playlist is the kept kind. Here: what a queued video is, and
// the groups the room's picker shows.
import type { LibrarySource, LibrarySummary, MovieItem, QueueItem } from '@sang/core';
import { api } from './api';
import { itemFromKey, refOf, type LibraryActions } from './media';
import { folderRows } from '@/components/library/items';

const YOUTUBE = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/;
const DRIVE_FILE = /^https?:\/\/(?:drive|docs)\.google\.com\/(?:file\/(?:u\/\d+\/)?d\/|(?:open|uc)\?(?:[^#\s]*&)?id=)([\w-]{20,})/;

/** The key a link plays by: the same video has one key, however its link is written. */
export function keyOfLink(url: string): string {
  const yt = YOUTUBE.exec(url);
  const drive = DRIVE_FILE.exec(url);
  return yt ? `yt:${yt[1]}` : drive ? `drive:${drive[1]}` : `url:${url}`;
}

/** A queued video as something a playlist can hold. null for the PC's own files. */
export const queueSource = (q: Pick<QueueItem, 'movie' | 'url' | 'title'>): LibrarySource | null =>
  itemFromKey(q.movie || (q.url ? keyOfLink(q.url) : ''), q.title || undefined);

export function movedTo<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [it] = out.splice(from, 1);
  if (it !== undefined) out.splice(Math.max(0, Math.min(out.length, to)), 0, it);
  return out;
}

/** What a saved queue holds: the video playing, then the queue, each video once. `left`: how many can't go in a playlist. */
export function queueToSave(now: LibrarySource | null, queue: QueueItem[], playing = Boolean(now)): { items: LibrarySource[]; left: number } {
  const items: LibrarySource[] = [];
  let left = playing && !now ? 1 : 0;
  for (const s of [...(now ? [now] : []), ...queue.map(queueSource)]) {
    if (!s) left++;
    else if (!items.some((x) => refOf(x) === refOf(s))) items.push(s);
  }
  return { items, left };
}

/** Make the playlist, one video at a time in order, so one that can't be added doesn't stop the rest. */
export async function saveQueue(lib: Pick<LibraryActions, 'create' | 'refresh' | 'videos' | 'hosted'>, name: string, items: LibrarySource[]): Promise<{ id: string; saved: number; failed: number }> {
  const id = await lib.create(name);
  let saved = 0;
  try {
    for (const s of items) {
      const mine = lib.hosted ? lib.videos.find((v) => v.mediaId && refOf(v) === refOf(s)) : undefined;
      try {
        await api.updateLibrary(id, { add: mine?.mediaId ? { media: mine.mediaId } : { link: s.url || s.id || '', ...(s.name ? { title: s.name } : {}) } });
        saved++;
      } catch { /* counted below */ }
    }
  } finally {
    lib.refresh();
  }
  return { id, saved, failed: items.length - saved };
}

export interface PickerGroup {
  key: string;
  name: string;
  films: MovieItem[];
}

const inFolder = (movies: MovieItem[], lib: string, col: string) =>
  folderRows(movies.filter((m) => (m.in || []).some((w) => w.lib === lib && w.col === col && !w.hidden)), lib).map((r) => r.movie);

/** The room's videos by playlist, a folder on its own in episode order; then those in no playlist. */
export function pickerGroups(movies: MovieItem[], libraries: LibrarySummary[]): PickerGroup[] {
  const groups = new Map<string, PickerGroup & { lib: string; col?: string }>();
  for (const m of movies) {
    const places = (m.in || [{ lib: '', rel: m.path }]).filter((w) => !w.hidden);
    for (const w of places) {
      const key = `${w.lib}|${w.col || ''}`;
      if (!groups.has(key)) {
        const name = w.colName || libraries.find((l) => l.id === w.lib)?.name || (w.lib === '@shared' ? 'Shared with you' : w.lib === '@mine' ? 'Your videos' : 'Videos');
        groups.set(key, { key, name, films: [], lib: w.lib, ...(w.col ? { col: w.col } : {}) });
      }
      const g = groups.get(key)!;
      if (!g.films.includes(m)) g.films.push(m);
    }
  }
  const place = (lib: string) => {
    const i = libraries.findIndex((l) => l.id === lib);
    return i >= 0 ? i : lib === '@mine' ? 1e6 : lib === '@shared' ? 1e6 + 1 : 1e6 - 1;
  };
  return [...groups.values()]
    .sort((a, b) => place(a.lib) - place(b.lib))
    .map(({ key, name, films, lib, col }) => ({ key, name, films: col ? inFolder(films, lib, col) : films }));
}

/** The video after this one in the folder it came from. null when it isn't from a folder, or is its last. */
export function nextInFolder(movies: MovieItem[], movie: string | null | undefined): MovieItem | null {
  const w = movies.find((m) => m.path === movie)?.in?.find((x) => x.col && !x.hidden);
  if (!w?.col) return null;
  const list = inFolder(movies, w.lib, w.col).filter((m) => m.playable || m.drive || m.path === movie);
  return list[list.findIndex((m) => m.path === movie) + 1] || null;
}
