import type { HowBig } from '@sang/moments/web';
import { useCallback } from 'react';
import type { RoomSession } from '@/app/room.ts';
import { useStage } from '@/screens/room/stage.ts';
import { specialOf, worksHere } from './special.ts';

/** What a tapped or held emoji does: it's sent to everyone, or a tap on a special one does its own thing here. */
export function useReact(session: RoomSession): (emoji: string, big: HowBig) => void {
  const { wake } = useStage();
  return useCallback(
    (emoji, big) => {
      const what = big.held === undefined ? specialOf(emoji) : null;
      if (!what || !worksHere(emoji)) return session.reactions.send(emoji, big);
      if (what === 'mark') wake(); // the film's line is where it goes
      void import('./doSpecial.ts').then((it) => it.doSpecial(what, session)).catch(() => {});
    },
    [session, wake],
  );
}
