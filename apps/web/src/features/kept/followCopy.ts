import type { KeptFilm } from '@sang/protocol';
import { heard, t } from '@sang/words';
import { QueryObserver } from '@tanstack/react-query';
import { queryClient } from '@/app/queries.ts';
import { currentRoom } from '@/app/room.ts';
import type { Reason } from '../playback/player/reasons.ts';
import { ASK_MS, keepFilm, keptQuery } from './kept.ts';

/** Sang asks the film's site itself, and makes of it what every device plays. That's no help with the rest. */
const HELPS: ReadonlySet<Reason> = new Set(['format', 'picture', 'gone', 'refused', 'server', 'unknown']);
/** There may be a copy a moment later. */
const WAITS: ReadonlySet<KeptFilm['state']> = new Set(['none', 'coming', 'failed']);

/** What a copy in Sang can do for a film that doesn't play here. */
export interface Copy {
  /** What to say while it's on its way. */
  coming?: string;
  /** Why it didn't come. */
  why?: string;
  keep?: () => void;
}

function copyOf({ state, work, why }: KeptFilm, keep: () => void): Copy {
  if (state === 'coming') {
    const far = work?.state === 'running' && work.pct ? ` · ${Math.floor(work.pct)}%` : '';
    return { coming: `${t('Sang is getting a copy. The film goes on here when it’s ready')}${far}` };
  }
  if (state === 'failed') return why ? { why: t('Sang couldn’t copy it: {why}', { why: sentenceOf(heard(why)) }) } : {};
  return state === 'none' ? { keep } : {};
}

const sentenceOf = (why: string) => (/[.?]$/.test(why) ? why : `${why}.`);

/** Tells how it stands with that copy until the signal. `here`: it came while someone waited for it. */
export function followCopy(
  { key, broken }: { key: string; broken: Reason },
  { tell, here, signal }: { tell: (copy: Copy) => void; here: () => void; signal: AbortSignal },
): void {
  if (!HELPS.has(broken) || signal.aborted) return;
  const room = currentRoom.get()?.id;
  let waited = false;
  const answers = new QueryObserver(queryClient, {
    ...keptQuery(key, room),
    // Someone else in the room may ask for it as well.
    refetchInterval: ({ state }) => (state.data && WAITS.has(state.data.state) ? ASK_MS : false),
  });
  const look = ({ data }: { data: KeptFilm | undefined }) => {
    if (!data) return;
    tell(copyOf(data, () => void keepFilm(key, room)));
    if (data.state === 'ready' && waited) here();
    waited = WAITS.has(data.state);
  };
  signal.addEventListener('abort', answers.subscribe(look));
  look(answers.getCurrentResult());
}
