import type { RoomSession } from '@/app/room.ts';
import { useStage } from '@/screens/room/stage.ts';
import { RoomCircles } from '../call/RoomCircles.tsx';
import { CompanionAsk } from '../companion/CompanionAsk.tsx';
import { useStageBox } from './useStageBox.ts';

/** The frame's `circles`, over every page: the call, and the question a second device is asked. */
export function OverRoom({ session: { client, call, companion } }: { session: RoomSession }) {
  const { mini, alone } = useStage();
  return (
    <>
      <RoomCircles room={client} call={call} player={useStageBox()} mini={mini} alone={alone} />
      {!mini && !alone && <CompanionAsk companion={companion} />}
    </>
  );
}
