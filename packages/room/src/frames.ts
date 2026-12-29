import type { RoomOut } from '@sang/protocol';

/** The longest thing a page may say: a call's description with all its candidates fits. */
const MOST_CHARS = 64_000;

/** A frame holds one message or a list of them. null: neither. */
export function readFrame(frame: string): Record<string, unknown>[] | null {
  if (frame.length > MOST_CHARS) return null;
  try {
    const read: unknown = JSON.parse(frame);
    const list = Array.isArray(read) ? read : [read];
    return list.every((m) => typeof m === 'object' && m !== null) ? (list as Record<string, unknown>[]) : null;
  } catch {
    return null;
  }
}

/** Collects what one step says, so that each connection gets it as one frame. */
export class Outgoing {
  #waiting = new Map<string, RoomOut[]>();

  push(socket: string, message: RoomOut) {
    const list = this.#waiting.get(socket);
    if (!list) return void this.#waiting.set(socket, [message]);
    // Only the last list of people matters.
    const old = message.t === 'room.people' ? list.findIndex((m) => m.t === 'room.people') : -1;
    if (old >= 0) list.splice(old, 1);
    list.push(message);
  }

  forget(socket: string) {
    this.#waiting.delete(socket);
  }

  flush(send: (socket: string, frame: string) => void) {
    const all = [...this.#waiting];
    this.#waiting.clear();
    for (const [socket, list] of all) send(socket, JSON.stringify(list.length === 1 ? list[0] : list));
  }
}
