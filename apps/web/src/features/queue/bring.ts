import { type Item, routes } from '@sang/protocol';
import { api, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import { count, say } from '@/ui';
import type { Player } from '../playback/player/player.ts';

/** What is brought to the queue: one video, or all of a playlist, in its order. */
export interface Brought {
  items: Item[];
  /** The playlist's. */
  name?: string;
}
export const itemOf = ({ key, title }: { key: string; title: string }): Item => ({ key, title: title.slice(0, 140) });

/** Sang remembers a link that was opened, so it's in the Library from now on. */
export async function openLink(link: string) {
  const got = await api(routes.library.add, { links: [link] });
  for (const { path } of [routes.library.videos, routes.playlists.list])
    void queryClient.invalidateQueries({ queryKey: [path] });
  return got;
}

export async function ofPlaylist(id: string): Promise<Brought> {
  const [{ name }, { videos }] = await Promise.all([
    api(routes.playlists.get, { id }),
    api(routes.library.videos, { in: id }),
  ]);
  return { items: videos.map(itemOf), name };
}
export const ofVideo = async (key: string): Promise<Brought> => ({
  items: [itemOf(await api(routes.library.video, { key }))],
});
async function ofLink(link: string): Promise<Brought> {
  const { videos, playlists, problems } = await openLink(link);
  const [list] = playlists;
  if (list) return ofPlaylist(list.id);
  if (!videos.length) throw new Error(problems[0]?.text ?? 'Sang can’t open that link');
  return { items: videos.map(itemOf) };
}

/** Puts the first one on for everyone, and the others after it. */
export function putOn(player: Player, { items: [item, ...rest], name }: Brought): boolean {
  if (!item) return false;
  const queue = rest.length ? { queue: { items: rest, earlier: [], ...(name ? { name } : {}) } } : {};
  return player.ask({ do: 'put', item, play: true, ...queue });
}

/** After what waits already. With nothing on, the first one starts. */
export function queueUp(player: Player, brought: Brought) {
  if (!player.room.get().film && !player.room.get().view?.opening) return putOn(player, brought);
  const { items, name } = brought;
  if (!player.ask({ do: 'add', items, ...(name ? { name } : {}) })) return false;
  say(`In the queue: ${name ?? (items.length === 1 ? items[0]?.title : count(items.length, 'video'))}`);
  return true;
}

/** For whatever was pressed: finds it, then does it. What went wrong is said. */
async function then(player: Player, find: Promise<Brought>, act: typeof putOn) {
  try {
    const brought = await find;
    if (!brought.items.length) return say('There are no videos in it', { bad: true });
    if (!act(player, brought)) say('No connection just now', { bad: true });
  } catch (error) {
    say(error instanceof Error && error.constructor === Error ? error.message : sentence(error), { bad: true });
  }
}
export const playLink = (player: Player, link: string) => then(player, ofLink(link), putOn);
export const queueLink = (player: Player, link: string) => then(player, ofLink(link), queueUp);

/** What a room's address brings along: `?add=KEY`, or `?playlist=ID`. The room is only just being joined. */
export async function bringAlong(player: Player, what: { add?: string | undefined; playlist?: string | undefined }) {
  const find = what.playlist ? ofPlaylist(what.playlist) : what.add ? ofVideo(what.add) : null;
  if (!find) return;
  find.catch(() => {}); // said below, once the room is there
  await joined(player);
  await then(player, find, queueUp);
}
const joined = (player: Player) =>
  new Promise<void>((done) => {
    const { room } = player;
    const there = () => room.get().online && room.get().view !== null;
    if (there()) return done();
    const stop = room.subscribe(() => {
      if (!there()) return;
      stop();
      done();
    });
  });
