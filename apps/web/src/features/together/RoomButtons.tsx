import { t } from '@sang/words';
import { ListVideo, MessageCircle } from 'lucide-react';
import type { RoomSession } from '@/app/room.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { FilmButton, NewDot } from '@/screens/room/Controls.tsx';
import { type Side, useStage } from '@/screens/room/stage.ts';
import { CallButton } from '../call/CallButton.tsx';
import { BarButton } from '../reactions/BarButton.tsx';

/** What the room itself has on the film: the call, the reactions, the queue and the chat. First in the `end` row. */
export function RoomButtons({ session: { client, call, chat, playback } }: { session: RoomSession }) {
  const { layout, side, setSide } = useStage();
  const room = useStore(client.room);
  const unread = useStore(chat.unread);
  const waiting = useSelect(playback.player.room, (r) => r.queue?.items.length ?? 0);
  const swap = (to: Side) => () => setSide(side === to ? null : to);
  return (
    <>
      {room?.rules.calls !== false && <CallButton call={call} />}
      {layout !== 'upright' && (
        <>
          {/* Fullscreen on an upright phone has no room for all of them. */}
          {layout !== 'tall' && (
            <>
              {/* Beside an open chat a phone has no room for it. There the chat's own button does the same. */}
              {(side !== 'chat' || layout === 'wide') && <BarButton look="clear" />}
              <FilmButton
                label={waiting ? t('Queue, {waiting} waiting', { waiting }) : t('Queue')}
                icon={ListVideo}
                on={side === 'queue'}
                onClick={swap('queue')}
              />
            </>
          )}
          <FilmButton
            label={unread ? t('Chat, {unread} new', { unread }) : t('Chat')}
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
  <div className="absolute right-0 bottom-0 flex h-12 items-center pr-[max(8px,var(--cut-r))]">
    <RoomButtons session={session} />
  </div>
);
