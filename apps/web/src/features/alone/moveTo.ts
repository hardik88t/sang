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
  const { item, queue } = taken.along;
  player.ask({ do: 'add', items: [item, ...(queue?.items ?? [])] });
  say(`In the queue: ${item.title}`, {
    action: { label: 'Play it now', onClick: () => void goOn(player, taken) },
  });
}
