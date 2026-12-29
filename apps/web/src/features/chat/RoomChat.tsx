import type { ReactionSize } from '@sang/protocol/room';
import { useCallback, useEffect } from 'react';
import type { RoomSession } from '@/app/room.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { chatRow } from '../reactions/settings.ts';
import { Chat, type ChatProps } from './Chat.tsx';

/** The room's chat, for the place it is given. While it's on the page, what's written counts as read. */
export function RoomChat({
  session: { client, chat, reactions },
  onCustomize,
  ...rest
}: { session: RoomSession } & Pick<ChatProps, 'film' | 'onSeek' | 'onQueue' | 'onPlay' | 'onCustomize'>) {
  const room = useStore(client.room);
  const id = useStore(client.me);
  const me = useSelect(client.people, (people) => people.find((p) => p.id === id)?.account ?? '');
  const row = useStore(chatRow);
  const onSend = useCallback((emoji: string, size: ReactionSize) => reactions.send(emoji, size), [reactions]);
  useEffect(() => {
    chat.shown(true);
    return () => chat.shown(false);
  }, [chat]);
  return (
    <Chat
      {...rest}
      chat={chat}
      me={me}
      off={room?.rules.chat === false}
      row={row}
      onRow={() => chatRow.set(!row)}
      onSend={onSend}
      onCustomize={onCustomize}
    />
  );
}
