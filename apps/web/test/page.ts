import type { TestPage, TestRoom } from '@sang/room/testing';
import { RoomClient } from '@sang/room-client';

/** A page's real connection to a room on made-up time. Make the features' sides, then `join`. */
export function pageIn(room: TestRoom, account: string) {
  let socket = '';
  const client = new RoomClient({
    timers: room.timers,
    connect: (to) => {
      const page = {
        account,
        silent: false,
        hear: (messages: unknown[]) => to.heard(JSON.stringify(messages)),
        ended: (_: string, code: number) => to.closed(code),
      } as unknown as TestPage;
      socket = room.connect(page, account);
      room.timers.after(0, () => to.opened());
      return {
        send: (say) => room.from(socket, { say }),
        close: (end) => room.from(socket, { end }),
      };
    },
  });
  return {
    client,
    join: () => {
      client.join();
      room.advance(1);
    },
    /** The room loses it. The page hasn't noticed. */
    cut: () => room.from(socket, { end: 1006 }),
  };
}
