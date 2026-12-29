import { ListVideo, MessageCircle } from 'lucide-react';
import type { RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { FilmButton, NewDot } from '@/screens/room/Controls.tsx';
import { type Side, useStage } from '@/screens/room/stage.ts';
import { CallButton } from '../call/CallButton.tsx';

/** What the room itself has on the film: the call, what's up next and the chat. First in the controls' `end` row. */
export function RoomButtons({ session: { client, call, chat } }: { session: RoomSession }) {
  const { layout, side, setSide } = useStage();
  const room = useStore(client.room);
  const unread = useStore(chat.unread);
  const swap = (to: Side) => () => setSide(side === to ? null : to);
  return (
    <>
      {room?.rules.calls !== false && <CallButton call={call} />}
      {layout !== 'upright' && (
        <>
          <FilmButton label="Queue" icon={ListVideo} on={side === 'queue'} onClick={swap('queue')} />
          <FilmButton
            label={unread ? `Chat, ${unread} new` : 'Chat'}
            icon={MessageCircle}
            on={side === 'chat'}
            onClick={swap('chat')}
            dot={unread > 0 && <NewDot />}
          />
        </>
      )}
    </>
  );
}

/** The same while no film is on, and so no player's controls. */
export const NoFilmControls = ({ session }: { session: RoomSession }) => (
  <div className="absolute inset-x-0 bottom-0 flex h-12 items-center justify-end pr-[max(8px,env(safe-area-inset-right))]">
    <RoomButtons session={session} />
  </div>
);
