// The places someone marked in the film that's on, from their account: only they see them, on all their devices.
import { createStore, type Readable } from '@sang/kit';
import { routes } from '@sang/protocol';
import { SHARED } from '@sang/protocol/room';
import { t } from '@sang/words';
import { api, sentence } from '@/app/api.ts';
import { currentRoom } from '@/app/room.ts';
import { say } from '@/ui';
import type { Player } from './player/player.ts';

interface Marks {
  film: string;
  /** Seconds, in order. */
  at: readonly number[];
}
const store = createStore<Marks | null>(null);
export const filmMarks: Readable<Marks | null> = store;

const mayHave = (film: string) => !film.startsWith(SHARED);

/** When a film comes on. */
export async function lookAtMarks(film: string) {
  if (store.get()?.film === film) return;
  store.set({ film, at: [] });
  if (!mayHave(film)) return;
  const got = await api(routes.films.marks, { key: film }).catch(() => null);
  if (got && store.get()?.film === film) store.update((now) => now && { film, at: join(now.at, got.marks) });
}
const join = (a: readonly number[], b: readonly number[]) => [...new Set([...a, ...b])].toSorted((x, y) => x - y);

/** It's there, or gone, at once, and as it was when it couldn't be kept. */
async function put(film: string, at: number, on: boolean) {
  const was = store.get();
  if (was?.film !== film) return;
  store.set({ film, at: on ? join(was.at, [at]) : was.at.filter((one) => one !== at) });
  const room = currentRoom.get()?.id;
  try {
    const { marks } = await api(routes.films.mark, { key: film, at, on, ...(room ? { room } : {}) });
    if (store.get()?.film === film) store.set({ film, at: marks });
  } catch (error) {
    if (store.get()?.film === film) store.set(was);
    say(sentence(error), { bad: true });
  }
}

export function addMark(player: Player) {
  const film = player.room.get().film?.key;
  if (!film) return;
  if (!mayHave(film)) return say(t('A film from someone’s device can’t keep marks'));
  return put(film, Math.floor(player.time()), true);
}
export const takeMark = (film: string, at: number) => put(film, at, false);
