import type { Film, KeptFilm } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { currentRoom } from '@/app/room.ts';
import type { Reason } from '../playback/player/reasons.ts';
import { ASK_MS, keepFilm, keptQuery } from './kept.ts';

/** Sang asks the film's site itself, and makes of it what every device plays. That's no help with the rest. */
const HELPS: ReadonlySet<Reason> = new Set(['format', 'picture', 'gone', 'refused', 'server', 'unknown']);
/** There may be a copy a moment later. */
const WAITS: ReadonlySet<KeptFilm['state']> = new Set(['none', 'coming', 'failed']);

export interface Copy {
  /** What to say while it's on its way. */
  coming?: string;
  /** Why it didn't come. */
  why?: string;
  keep?: () => void;
}

/** Sang's own copy of a film that doesn't play here. `here`: it came while someone waited for it. */
export function useCopy(film: Film | null, broken: Reason | undefined, here: () => void): Copy {
  const key = film?.key ?? '';
  const room = currentRoom.get()?.id;
  const helps = Boolean(film && broken && HELPS.has(broken));
  const { data } = useQuery({
    ...keptQuery(key, room),
    enabled: helps,
    // Someone else in the room may ask for it as well.
    refetchInterval: ({ state }) => (state.data && WAITS.has(state.data.state) ? ASK_MS : false),
  });
  const waited = useRef(false);
  const state = helps ? data?.state : undefined;
  useEffect(() => {
    if (state === 'ready' && waited.current) here();
    waited.current = Boolean(state && WAITS.has(state));
  }, [state, here]);

  if (!helps || !data) return {};
  const { work, why } = data;
  if (state === 'coming') {
    const far = work?.state === 'running' && work.pct ? ` · ${Math.floor(work.pct)}%` : '';
    return { coming: `Sang is getting a copy. The film goes on here when it’s ready${far}` };
  }
  if (state === 'failed') return why ? { why: `Sang couldn’t copy it: ${why}${why.endsWith('?') ? '' : '.'}` } : {};
  return state === 'none' ? { keep: () => void keepFilm(key, room) } : {};
}
