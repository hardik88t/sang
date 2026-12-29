import type { Readable } from '@sang/kit';
import type { RoomSession } from '@/app/room.ts';
import type { Picture } from '../lights/bars.ts';
import { Lights } from '../lights/Lights.tsx';
import { FilmReactions } from '../reactions/FilmReactions.tsx';

/** Between the film and its controls: the soft light beside it and everyone's reactions. It takes no presses. */
export function OverFilm({
  session,
  frame,
  picture,
  strain,
  lit,
  mini,
}: {
  session: RoomSession;
  /** The box the film is in. This is placed inside it. */
  frame: HTMLElement | null;
  /** Where the film's own picture is in it; null when that can't be seen from here (YouTube). */
  picture: Readable<Picture | null>;
  /** True while this device drops the film's frames. */
  strain: Readable<boolean>;
  /** There is a film to light: not on a companion, nor while a TV plays it. */
  lit: boolean;
  mini: boolean;
}) {
  return (
    <>
      <Lights player={frame} picture={picture} on={lit && !mini} />
      <FilmReactions room={session.client} reactions={session.reactions} mini={mini} strain={strain} />
    </>
  );
}
