import type { ChatClient } from '@sang/moments/web';
import { type ReactNode, useEffect, useState } from 'react';
import { useStore } from '../../app/useStore.ts';
import './chat.css';

const LAST_MS = 4_500;
const MOST = 3;

/** What the others write while the chat is away, over the film for a moment. Tapping one opens the chat. */
export function ChatPopups({
  chat,
  show,
  raised,
  avatar,
  onOpen,
}: {
  chat: ChatClient;
  show: boolean;
  /** The film's controls are out: it stands above them. */
  raised: boolean;
  avatar: (name: string, size: number) => ReactNode;
  onOpen: () => void;
}) {
  const [popups, setPopups] = useState<readonly { id: string; name: string; text: string }[]>([]);
  useEffect(() => {
    if (!show) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = chat.onMessage(({ id, from, text }) => {
      setPopups((was) => [...was.slice(1 - MOST), { id, name: from?.name ?? '', text }]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setPopups((was) => was.filter((p) => p.id !== id));
      }, LAST_MS);
      timers.add(timer);
    });
    return () => {
      stop();
      timers.forEach(clearTimeout);
      setPopups([]);
    };
  }, [chat, show]);
  if (!popups.length) return null;
  return (
    <div className="sang-chat-popups" data-raised={raised || undefined}>
      {popups.map(({ id, name, text }) => (
        <button
          key={id}
          type="button"
          data-chat-pop
          title="Open the chat"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {avatar(name, 18)}
          <span>
            <b>{name}</b> {text}
          </span>
        </button>
      ))}
    </div>
  );
}

/** On the chat's button: there's something you haven't read. */
export function UnreadDot({ chat }: { chat: ChatClient }) {
  const unread = useStore(chat.unread);
  return unread ? <span className="sang-chat-unread" role="status" aria-label={`${unread} unread`} /> : null;
}
