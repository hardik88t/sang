import { useEffect } from 'react';
import type { RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { later } from '@/ui';
import { RoomCircles } from '../call/RoomCircles.tsx';
import { own, putBackBrightness } from '../reactions/special.ts';
import { useStageBox } from './useStageBox.ts';

const CompanionAsk = later(async () => (await import('../companion/CompanionAsk.tsx')).CompanionAsk);
const FaceRing = later(async () => (await import('../lights/FaceLight.tsx')).FaceRing);

/** The frame's `circles`, over every page: the call, and the question a second device is asked. */
export function OverRoom({ session: { client, call, companion } }: { session: RoomSession }) {
  const { mini, alone } = useStage();
  const box = useStageBox();
  const face = useStore(own.light);
  const asks = useStore(companion.asks);
  const noFaces = useStore(own.noFaces);
  useEffect(() => {
    if (mini) putBackBrightness();
  }, [mini]);
  return (
    <>
      {face && !mini && !alone && <FaceRing />}
      {/* Without them a small window with only the faces would have nothing in it. */}
      {(!noFaces || alone === 'faces') && (
        <RoomCircles room={client} call={call} player={box} mini={mini} alone={alone} />
      )}
      {asks && !mini && !alone && <CompanionAsk companion={companion} />}
    </>
  );
}
