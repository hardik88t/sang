import { t } from '@sang/words';
import type { AloneSession } from '@/app/room.ts';
import { say } from '@/ui';
import { goOn, joined, take } from '../queue/bring.ts';
import { enterRoom } from '../room/enter.ts';

/** Takes what someone watches alone into a room, and them with it. What others watch there goes on. */
export async function moveTo(id: string, { playback }: AloneSession, go: () => Promise<void>) {
  const taken = take(playback.player);
  await go();
  const { player } = enterRoom(id).playback;
  await joined(player);
  if (!taken) return;
  const { client } = enterRoom(id);
  const others = client.people.get().length > 1;
  const { film } = player.room.get();
  if (!film || !others) return goOn(player, taken);
  const { item, queue, pos } = taken.along;
  player.ask({ do: 'add', items: [item, ...(queue?.items ?? [])] });
  // It's in the room's queue by now, which stays as it is.
  const play = () => {
    const mine = player.room.get().queue?.items.findLast(({ key }) => key === item.key);
    if (mine) void goOn(player, taken, { do: 'jump', item: mine.id, ...(pos ? { pos } : {}) });
  };
  say(t('In the queue: {title}', { title: item.title }), { action: { label: t('Play it now'), onClick: play } });
}
