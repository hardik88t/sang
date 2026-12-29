import type { Visibility } from '@sang/protocol';
import type { Things } from '../library/bring.ts';

// What the Sang before this one answers, turned into what the Library here takes. It is an outside
// answer like any other: whatever doesn't look as expected is left out, not guessed, and nothing gets
// more open than it was.

/**
 * `zips`: names of playlists that show a zip: that site doesn't say which zip. `films`: how many it has only in its
 * own storage, a film out of a zip or a smaller copy. Neither can come along, so whoever brings their things is told.
 */
export type Found = Things & { zips: string[]; films: number };

const SITES: Record<string, string> = { drive_file: 'drive', youtube: 'yt', link: 'url' };
/** What is only in that site's storage has a made-up address there. */
const MADE_UP = /^url:https:\/\/\w+\.sang\.invalid\//;

type Loose = { [key: string]: unknown };
const isLoose = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isLoose) : []);
const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.trim().slice(0, most) : '');
const moment = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
const level = (v: unknown): Visibility => (v === 'public' || v === 'unlisted' ? v : 'private');

const comesAlong = (key: string) => /^(drive|yt|url):./.test(key) && !MADE_UP.test(key);
const anyKeyOf = ({ kind, ref }: Loose) => `${SITES[words(kind, 40)]}:${words(ref, 4096)}`;
const keyOf = (x: Loose): string[] => [anyKeyOf(x)].filter(comesAlong);

/** `library`: its answer to /api/libraries. `films`: to /api/movies. */
export function readThings(library: unknown, films: unknown): Found {
  const lib = isLoose(library) ? library : {};
  const lists = list(lib.libraries).filter((l) => l.owned === true);
  const zips: string[] = [];
  const playlists = lists.flatMap((l): Things['playlists'] => {
    const items = list(l.items);
    const name = words(l.name, 120) || 'Playlist';
    const kind = items.length === 1 ? items[0]?.kind : null;
    if (kind === 'zip') {
      zips.push(name);
      return [];
    }
    const [follows] =
      kind === 'drive_folder' || kind === 'youtube_playlist' ? [{ kind, ref: words(items[0]?.ref, 200) } as const] : [];
    return [
      {
        name,
        level: level(l.visibility),
        ...(follows ? { follows } : {}),
        videos: items.flatMap(keyOf),
        hidden: Array.isArray(l.hidden) ? l.hidden.filter((h) => typeof h === 'string') : [],
      },
    ];
  });
  const own = list(lib.media).filter((m) => m.owned === true);
  const kept = [...own, ...lists.flatMap((l) => list(l.items))].map(anyKeyOf).filter((key) => MADE_UP.test(key));
  const videos = own.flatMap((m) =>
    keyOf(m).map((key) => ({
      key,
      title: words(m.name, 200),
      // One in a playlist is seen by whoever sees the playlist, and has no level of its own.
      level: Array.isArray(m.lists) && m.lists.length ? ('private' as const) : level(m.visibility),
      addedAt: moment(m.added),
    })),
  );
  return { videos, playlists, progress: readProgress(isLoose(films) ? films : {}), zips, films: new Set(kept).size };
}

/** How many of the last films that site gives the time of. */
const RECENT = 20;

/**
 * `recent` has the last films with their times; `progress` has every film as [seconds, length], the latest first.
 * An older film gets a moment just before the last known one: in order, and never later than it was.
 * One that stands at its very end may only be marked as watched, so it gets no time at all.
 */
function readProgress({ recent, progress }: Loose): Things['progress'] {
  const last = list(recent).flatMap(({ movie, pos, duration, at }) =>
    place(words(movie, 4200), pos, duration, moment(at)),
  );
  const known = new Set(last.map(({ key }) => key));
  const oldest = last.length >= RECENT ? Math.min(...last.map(({ at }) => at)) : 0;
  const rest = Object.entries(isLoose(progress) ? progress : {}).flatMap(([key, value], i) => {
    if (known.has(key) || !Array.isArray(value)) return [];
    const [pos, duration] = value;
    return place(key, pos, duration, pos === duration ? 0 : Math.max(0, oldest - 1 - i));
  });
  return [...last, ...rest];
}

function place(key: string, position: unknown, duration: unknown, at: number): Things['progress'] {
  if (!comesAlong(key) || typeof position !== 'number' || !(position >= 0)) return [];
  const length = typeof duration === 'number' && duration > 0 ? duration : null;
  return [{ key, position: length ? Math.min(position, length) : position, duration: length, at }];
}
