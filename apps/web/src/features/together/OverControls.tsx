import type { ReactionSize } from '@sang/protocol/room';
import { useCallback, useEffect } from 'react';
import { prefs } from '@/app/prefs.ts';
import type { RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { ChatPopups } from '../chat/ChatPopups.tsx';
import { EmojiBar } from '../reactions/EmojiBar.tsx';
import { listenForReactionKeys } from '../reactions/keys.ts';
import { reactionSettings } from '../reactions/settings.ts';

/**
 * Above the film's controls, with the whole frame to move in. What stands at the bottom keeps clear of them by
 * `--foot`, which the frame sets to the height they take just now: the emoji bar, and new messages while the chat is closed.
 */
export function OverControls({
  session: { client, chat, reactions },
  chatOpen,
  upright,
  onChat,
  onCustomize,
}: {
  session: RoomSession;
  chatOpen: boolean;
  /** A phone held upright: the row in the chat is there for that, the bar would cover the film. */
  upright: boolean;
  onChat: () => void;
  onCustomize: () => void;
}) {
  const { bar } = useStore(reactionSettings);
  const { toasts } = useStore(prefs);
  const room = useStore(client.room);
  const send = useCallback((emoji: string, size: ReactionSize) => reactions.send(emoji, size), [reactions]);
  useEffect(() => listenForReactionKeys((emoji) => send(emoji, 1), chatOpen), [send, chatOpen]);
  return (
    <>
      <ChatPopups chat={chat} show={toasts && !chatOpen && room?.rules.chat !== false} onOpen={onChat} />
      <EmojiBar show={bar && !upright && !chatOpen} onSend={send} onCustomize={onCustomize} />
    </>
  );
}
