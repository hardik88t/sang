import type { UserEvent } from '@sang/protocol';
import { EventChannel, webSocket } from '@sang/room-client';

const address = (path: string) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`;
export const socketTo = (path: string) => webSocket(address(path));

/** What the server tells this account outside a room: a job moved on, the Library changed, a room went live. */
export const userEvents = new EventChannel<UserEvent>({ connect: socketTo('/ws/me') });
