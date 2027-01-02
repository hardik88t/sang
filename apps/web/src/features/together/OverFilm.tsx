import { createStore, type Readable } from '@sang/kit';
import type { RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { later } from '@/ui';
import type { Picture } from '../lights/bars.ts';
import { Lights } from '../lights/Lights.tsx';
import { FilmReactions } from '../reactions/FilmReactions.tsx';
import { own } from '../reactions/special.ts';
import { useStageBox } from './useStageBox.ts';

const FaceBars = later(async () => (await import('../lights/FaceLight.tsx')).FaceBars);
const UNSEEN = createStore<Picture | null>(null);
const NEVER = createStore(false);

/** The frame's `floating`, between the film and its controls: the soft light beside it and everyone's reactions. */
export function OverFilm({
  session: { client, reactions },
  lit = false,
  picture = UNSEEN,
  strain = NEVER,
}: {
  session: RoomSession;
  /** There is a film to light: not on a companion, nor while a TV plays it. */
  lit?: boolean;
  /** Where the film's own picture is in its box; null when that can't be seen from here (YouTube). */
  picture?: Readable<Picture | null>;
  /** True while this device drops the film's frames. */
  strain?: Readable<boolean>;
}) {
  const { mini } = useStage();
  const box = useStageBox();
  const face = useStore(own.light);
  return (
    <>
      <Lights player={box} picture={picture} on={lit && !mini && !face} />
      {face && !mini && <FaceBars player={box} picture={picture} />}
      <FilmReactions room={client} reactions={reactions} mini={mini} strain={strain} />
    </>
  );
}
