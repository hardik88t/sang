import type { RoomSession } from '@/app/room.ts';
import { RoomCircles } from '../call/RoomCircles.tsx';
import { CompanionAsk } from '../companion/CompanionPieces.tsx';

/**
 * Over the whole page, also while the film is in the mini player: the call's circles, and the question
 * a second device is asked. Place it outside the film's own frame.
 */
export function OverRoom({ session, frame, mini }: { session: RoomSession; frame: HTMLElement | null; mini: boolean }) {
  return (
    <>
      <RoomCircles room={session.client} call={session.call} player={frame} mini={mini} />
      {!mini && <CompanionAsk companion={session.companion} />}
    </>
  );
}
