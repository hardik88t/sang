import type { ReactionSize } from '@sang/protocol/room';
import { useCallback, useEffect } from 'react';
import { prefs } from '@/app/prefs.ts';
import type { RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { ChatPopups } from '../chat/ChatPopups.tsx';
import { EmojiBar } from '../reactions/EmojiBar.tsx';
import { listenForReactionKeys } from '../reactions/keys.ts';
import { reactionSettings } from '../reactions/settings.ts';

/**
 * The frame's `over`, with the whole film to move in: the emoji bar, and new messages while the chat is
 * closed. A phone held upright has neither: its chat, with the row of reactions, is always there.
 */
export function OverControls({
  session: { client, chat, reactions },
  onCustomize,
}: {
  session: RoomSession;
  onCustomize: () => void;
}) {
  const { layout, side, setSide } = useStage();
  const { bar } = useStore(reactionSettings);
  const { toasts } = useStore(prefs);
  const room = useStore(client.room);
  const chatOpen = side === 'chat';
  const alone = !chatOpen && layout !== 'upright';
  const send = useCallback((emoji: string, size: ReactionSize) => reactions.send(emoji, size), [reactions]);
  useEffect(() => listenForReactionKeys((emoji) => send(emoji, 1), chatOpen), [send, chatOpen]);
  return (
    <>
      <ChatPopups chat={chat} show={toasts && alone && room?.rules.chat !== false} onOpen={() => setSide('chat')} />
      <EmojiBar show={bar && alone} onSend={send} onCustomize={onCustomize} />
    </>
  );
}
