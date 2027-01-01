import { ChatClient, ReactionsClient } from '@sang/moments/web';
import { RoomClient } from '@sang/room-client';
import { deviceName } from '@/app/device.ts';
import { socketTo } from '@/app/events.ts';
import { native } from '@/app/native.ts';
import { currentRoom, type RoomSession, setRoom } from '@/app/room.ts';
import { openCall } from '../call/open.ts';
import { callWithFilm } from '../call/withFilm.ts';
import { companionMemory, openCompanion } from '../companion/companion.ts';
import { startPlayback } from '../playback/playback.ts';
import { serverFilms } from '../playback/source.ts';
import { reasonsOf } from './people.ts';
import { tellDoing } from './tellDoing.ts';

const memory = (id: string) => ({
  get: () => sessionStorage.getItem(`room:${id}`),
  set: (resume: string | null) =>
    resume === null ? sessionStorage.removeItem(`room:${id}`) : sessionStorage.setItem(`room:${id}`, resume),
});

/** Goes into a room, leaving the one before. In that room already: nothing happens. */
export function enterRoom(id: string): RoomSession {
  const now = currentRoom.get();
  if (now?.id === id) return now;
  const client = new RoomClient({
    connect: socketTo(`/ws/rooms/${encodeURIComponent(id)}`),
    device: deviceName(),
    memory: memory(id),
  });
  // Each feature makes its own side of the room here, before `join`: a room says everything once.
  const playback = startPlayback(client, { native: native(), source: serverFilms({ room: id }) });
  const { player } = playback;
  const { call, close } = openCall(client, player);
  const chat = new ChatClient(client);
  const reactions = new ReactionsClient(client);
  const companion = openCompanion(client, companionMemory(id));
  player.setCompanion(companion.on.get());
  const doing = tellDoing(client, playback);
  const stops = [
    doing.stop,
    doing.all.subscribe(() => playback.reasons.set(reasonsOf(doing.all.get()))),
    callWithFilm(call, player),
    companion.on.subscribe(() => player.setCompanion(companion.on.get())),
  ];
  const session: RoomSession = {
    id,
    client,
    playback,
    call,
    chat,
    reactions,
    companion,
    doing: doing.all,
    end() {
      for (const stop of stops) stop();
      playback.stop();
      close();
      chat.dispose();
      reactions.dispose();
      client.leave();
    },
  };
  setRoom(session);
  client.join();
  return session;
}
