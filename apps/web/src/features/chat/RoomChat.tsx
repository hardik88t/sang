import type { ReactionSize } from '@sang/protocol/room';
import { useCallback, useEffect } from 'react';
import type { RoomSession } from '@/app/room.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { useMedia } from '@/ui';
import { chatRow } from '../reactions/settings.ts';
import { Chat, type ChatProps } from './Chat.tsx';
import { KeyboardHelp } from './keyboard/KeyboardHelp.tsx';

/**
 * The room's chat, for its place beside the film. It stays there while the queue or the people lie over it,
 * so what's written counts as read only while it can be seen.
 */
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
  const { side, mini, layout } = useStage();
  const open = side === 'chat' && !mini;
  const off = room?.rules.chat === false;
  const finger = useMedia('(pointer: coarse)');
  useEffect(() => {
    chat.shown(open);
    return () => chat.shown(false);
  }, [chat, open]);
  return (
    <Chat
      {...rest}
      chat={chat}
      me={me}
      off={off}
      help={<KeyboardHelp fits={open && finger && !off && layout === 'side'} />}
      row={row}
      onRow={() => chatRow.set(!row)}
      onSend={onSend}
      onCustomize={onCustomize}
    />
  );
}
