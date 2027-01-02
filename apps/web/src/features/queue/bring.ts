import { type Item, QUEUE_MAX, type QueueCommand, routes, type SPEEDS } from '@sang/protocol';
import type { Along } from '@sang/sync';
import { heard, t } from '@sang/words';
import { api, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import type { Pick } from '@/app/room.ts';
import { count, say } from '@/ui';
import { offerCopy } from '../library/offerCopy.ts';
import { type Following, playlistFrom } from '../library/playlistFrom.ts';
import type { Player } from '../playback/player/player.ts';
import type { RoomNow } from '../playback/player/state.ts';

/** What is brought to the queue: one video, or all of a playlist, in its order. */
export interface Brought {
  items: Item[];
  /** What comes before them in the playlist. */
  earlier?: Item[];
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

/** To mix a playlist, or to find a video in it, this many of it are looked at. */
const LOOKED_AT = 500;

async function gather(videos: AsyncGenerator<Following[]>, enough: (items: Item[]) => boolean): Promise<Item[]> {
  const items: Item[] = [];
  for await (const some of videos) {
    items.push(...some.map(itemOf));
    if (enough(items)) break;
  }
  return items;
}
/** A playlist as it plays: as much of it as a queue holds. */
async function ofPlaylist(id: string): Promise<Brought> {
  const [{ name }, items] = await Promise.all([
    api(routes.playlists.get, { id }),
    gather(playlistFrom(id), (got) => got.length >= QUEUE_MAX),
  ]);
  return { name, items: items.slice(0, QUEUE_MAX) };
}
/** The playlist around a video: what comes after it and what before, in order, or all the others in any. */
export async function following(id: string, key: string, mixed = false): Promise<Brought & { earlier: Item[] }> {
  const at = (items: Item[]) => items.findIndex((item) => item.key === key);
  const around = async () => {
    const items = await gather(
      playlistFrom(id, key, true),
      (got) => got.length >= LOOKED_AT || (!mixed && at(got) >= 0 && got.length - at(got) >= QUEUE_MAX),
    );
    // So far down that it wasn't among them: then from there on.
    return mixed || at(items) >= 0 ? items : gather(playlistFrom(id, key), (got) => got.length >= QUEUE_MAX);
  };
  const [{ name }, items] = await Promise.all([api(routes.playlists.get, { id }), around()]);
  if (mixed) {
    const others = shuffled(items.filter((item) => item.key !== key));
    return { name, items: others.slice(0, QUEUE_MAX), earlier: [] };
  }
  const on = at(items);
  return on < 0
    ? { name, items: [], earlier: [] }
    : { name, items: items.slice(on + 1, on + QUEUE_MAX), earlier: items.slice(0, on).slice(-QUEUE_MAX) };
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
/** What someone picked to watch, with the playlist around it. */
async function ofPick({ key, list, shuffle, at }: Pick): Promise<Brought> {
  const [first, rest] = await Promise.all([
    ofVideo(key),
    list ? following(list, key, shuffle) : { items: [] as Item[] },
  ]);
  return { ...rest, items: [...first.items, ...rest.items], at };
}
async function ofLink(link: string): Promise<Brought> {
  const { videos, playlists, problems } = await openLink(link);
  const [list] = playlists;
  if (list) return ofPlaylist(list.id);
  if (!videos.length) throw new Error(problems[0] ? heard(problems[0].text) : t('Sang can’t open that link'));
  return { items: videos.map(itemOf) };
}

/** Puts the first one on for everyone, with the others around it, in place of the whole queue. */
export function putOn(player: Player, { items: [item, ...rest], earlier = [], name, at }: Brought): boolean {
  if (!item) return false;
  const queue = rest.length || earlier.length ? { queue: { items: rest, earlier, ...(name ? { name } : {}) } } : {};
  return player.ask({ do: 'put', item, play: true, ...(at ? { pos: at } : {}), ...queue });
}

/** After what waits already. With nothing on and nothing waiting, the first one starts. */
export function queueUp(player: Player, brought: Brought) {
  const { film, view, queue } = player.room.get();
  if (!film && !view?.opening && !queue?.items.length) return putOn(player, brought);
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
    if (brought.items.length) return act(player, brought); // the player says when there's no connection
    say(t('There are no videos in it'), { bad: true });
  } catch (error) {
    say(error instanceof Error && error.constructor === Error ? error.message : sentence(error), { bad: true });
  }
  return false;
}
export const playLink = (player: Player, link: string) => then(player, ofLink(link), putOn);
export const queueLink = (player: Player, link: string) => then(player, ofLink(link), queueUp);
/** A film they picked, for the room they are in: after what waits, or for everyone right now in place of it. */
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
/** Goes on with it here: in place of what there is, or as `how` says. */
export async function goOn(player: Player, { along, rate }: Taken, how: QueueCommand = along) {
  if (!player.ask(how) || rate === 1) return;
  // The speed belongs to the film, so it has to be on first.
  await once(player, (now) => now.film?.key === along.item.key && !now.view?.opening);
  player.do({ do: 'rate', rate: rate as (typeof SPEEDS)[number] });
}
