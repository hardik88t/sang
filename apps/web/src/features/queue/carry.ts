// What goes from one player to another: the film with its second and its queue. Small, since every film watched alone
// needs it; what finds videos is in bring.ts.
import type { Item, QueueCommand, SPEEDS } from '@sang/protocol';
import type { Along } from '@sang/sync';
import type { Player } from '../playback/player/player.ts';
import type { RoomNow } from '../playback/player/state.ts';

export const itemOf = ({ key, title }: { key: string; title: string }): Item => ({ key, title: title.slice(0, 140) });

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
