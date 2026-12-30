import { type Item, QUEUE_MAX, routes, type SPEEDS } from '@sang/protocol';
import type { Along } from '@sang/sync';
import { heard, t } from '@sang/words';
import { api, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import type { Pick } from '@/app/room.ts';
import { count, say } from '@/ui';
import { offerCopy } from '../library/offerCopy.ts';
import { playlistFrom } from '../library/playlistFrom.ts';
import type { Player } from '../playback/player/player.ts';
import type { RoomNow } from '../playback/player/state.ts';

/** What is brought to the queue: one video, or all of a playlist, in its order. */
export interface Brought {
  items: Item[];
  /** The playlist's. */
  name?: string;
  /** The first one starts there. */
  at?: number | undefined;
}
export const itemOf = ({ key, title }: { key: string; title: string }): Item => ({ key, title: title.slice(0, 140) });

/** Sang remembers a link that was opened, so it's in the Library from now on. */
export async function openLink(link: string) {
  const got = await api(routes.library.add, { links: [link] });
  for (const { path } of [routes.library.videos, routes.playlists.list])
    void queryClient.invalidateQueries({ queryKey: [path] });
  offerCopy(got);
  return got;
}

/** To mix a playlist, this many of it are looked at. */
const MIXED_FROM = 500;

/** A playlist as it plays, from this video on or all of it: as many as a queue holds, and one to begin with. */
async function ofPlaylist(id: string, { from, mixed = false }: { from?: string; mixed?: boolean } = {}) {
  const most = mixed ? MIXED_FROM : QUEUE_MAX + 1;
  const all = async () => {
    const items: Item[] = [];
    for await (const videos of playlistFrom(id, mixed ? undefined : from)) {
      items.push(...videos.map(itemOf));
      if (items.length >= most) break;
    }
    return items.slice(0, most);
  };
  const [{ name }, items] = await Promise.all([api(routes.playlists.get, { id }), all()]);
  return { name, items };
}
/** What comes after a video in its playlist: in order, or all the others in any. */
export async function following(id: string, key: string, mixed = false): Promise<Brought> {
  const { name, items } = await ofPlaylist(id, { from: key, mixed });
  const rest = items.filter((item) => item.key !== key);
  return { name, items: (mixed ? shuffled(rest) : rest).slice(0, QUEUE_MAX) };
}
export function shuffled<T>(list: readonly T[], random = Math.random): T[] {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j] as T, mixed[i] as T];
  }
  return mixed;
}
const ofVideo = async (key: string): Promise<Brought> => ({
  items: [itemOf(await api(routes.library.video, { key }))],
});
/** What someone picked to watch, with what comes after it. */
async function ofPick({ key, list, shuffle, at }: Pick): Promise<Brought> {
  const [first, rest] = await Promise.all([ofVideo(key), list ? following(list, key, shuffle) : { items: [] }]);
  return { ...rest, items: [...first.items, ...rest.items], at };
}
async function ofLink(link: string): Promise<Brought> {
  const { videos, playlists, problems } = await openLink(link);
  const [list] = playlists;
  if (list) return ofPlaylist(list.id);
  if (!videos.length) throw new Error(problems[0] ? heard(problems[0].text) : t('Sang can’t open that link'));
  return { items: videos.map(itemOf) };
}

/** Puts the first one on for everyone, and the others after it. */
export function putOn(player: Player, { items: [item, ...rest], name, at }: Brought): boolean {
  if (!item) return false;
  const queue = rest.length ? { queue: { items: rest, earlier: [], ...(name ? { name } : {}) } } : {};
  return player.ask({ do: 'put', item, play: true, ...(at ? { pos: at } : {}), ...queue });
}

/** After what waits already. With nothing on, the first one starts. */
export function queueUp(player: Player, brought: Brought) {
  if (!player.room.get().film && !player.room.get().view?.opening) return putOn(player, brought);
  const { items, name } = brought;
  if (!player.ask({ do: 'add', items, ...(name ? { name } : {}) })) return false;
  say(
    t('In the queue: {title}', {
      title: name ?? (items.length === 1 && items[0] ? items[0].title : count(items.length, 'video')),
    }),
  );
  return true;
}

/** For whatever was pressed: finds it, then does it. What went wrong is said. */
async function then(player: Player, find: Promise<Brought>, act: typeof putOn): Promise<boolean> {
  try {
    const brought = await find;
    if (brought.items.length && act(player, brought)) return true;
    say(brought.items.length ? t('No connection just now') : t('There are no videos in it'), { bad: true });
  } catch (error) {
    say(error instanceof Error && error.constructor === Error ? error.message : sentence(error), { bad: true });
  }
  return false;
}
export const playLink = (player: Player, link: string) => then(player, ofLink(link), putOn);
export const queueLink = (player: Player, link: string) => then(player, ofLink(link), queueUp);
/** A film picked in the Library, for the room they are in: after what waits, or for everyone right now. */
export type Way = 'next' | 'now';
export const bring = (player: Player, pick: Pick, way: Way) =>
  then(player, ofPick(pick), way === 'now' ? putOn : queueUp);

/** What a room's address brings along: `?add=KEY`, or `?playlist=ID`. The room is only just being joined. */
export async function bringAlong(player: Player, what: { add?: string | undefined; playlist?: string | undefined }) {
  const find = what.playlist ? ofPlaylist(what.playlist) : what.add ? ofVideo(what.add) : null;
  if (!find) return;
  find.catch(() => {}); // said below, once the room is there
  await joined(player);
  await then(player, find, queueUp);
}
const once = ({ room }: Player, is: (now: RoomNow) => boolean) =>
  new Promise<void>((done) => {
    if (is(room.get())) return done();
    const stop = room.subscribe(() => {
      if (!is(room.get())) return;
      stop();
      done();
    });
  });
export const joined = (player: Player) => once(player, (now) => now.online && now.view !== null);

/** What was on somewhere else: the film with its second and its queue, and how fast it went. */
export interface Taken {
  along: Along;
  rate: number;
}
export function take(player: Player): Taken | null {
  const along = player.takeAlong();
  return along && { along, rate: player.room.get().view?.rate ?? 1 };
}
/** Goes on with it here. */
export async function goOn(player: Player, { along, rate }: Taken) {
  if (!player.ask(along) || rate === 1) return;
  // The speed belongs to the film, so it has to be on first.
  await once(player, (now) => now.film?.key === along.item.key && !now.view?.opening);
  player.do({ do: 'rate', rate: rate as (typeof SPEEDS)[number] });
}
