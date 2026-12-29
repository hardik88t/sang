import { clockText } from '@sang/moments/clock';
import type { ChatClient } from '@sang/moments/web';
import type { ReactionSize } from '@sang/protocol/room';
import { SmilePlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../app/useStore.ts';
import { HoldEmoji } from '../reactions/HoldEmoji.tsx';
import { reactionSettings } from '../reactions/settings.ts';
import { Composer } from './Composer.tsx';
import type { MessageActions } from './Message.tsx';
import { MessageList } from './MessageList.tsx';
import { isMoment, typingText } from './text.ts';
import './chat.css';

const FIRST = ['❤️', '😂', '👍']; // on a message, then your own
const CHOICES = 6;

export interface ChatProps extends Omit<MessageActions, 'onReact' | 'onAgain'> {
  chat: ChatClient;
  /** Your account. */
  me: string;
  off: boolean;
  film: { id: string /** Seconds, now. */; position: () => number } | null;
  /** The row of reactions over the box is out. */
  row: boolean;
  onRow: () => void;
  onSend: (emoji: string, size: ReactionSize) => void;
  onCustomize: () => void;
}

/** While the row is out: a solid face, its eyes and mouth in the colour of the button. */
const SolidFace = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="currentColor" />
    <path
      d="M8 14s1.5 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01"
      fill="none"
      stroke="var(--button)"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
  </svg>
);

/** The room's chat, as tall as the box it's in. */
export function Chat({
  chat,
  me,
  off,
  film,
  row,
  onRow,
  onSend,
  onCustomize,
  avatar,
  onSeek,
  onQueue,
  onPlay,
}: ChatProps) {
  const lines = useStore(chat.lines);
  const typing = typingText(useStore(chat.typing));
  const { emojis } = useStore(reactionSettings);
  const choices = useMemo(() => [...new Set([...FIRST, ...emojis])].slice(0, CHOICES), [emojis]);
  const [text, setText] = useState(chat.draft);
  const actions = useMemo<MessageActions>(
    () => ({
      avatar,
      onSeek,
      onQueue,
      onPlay,
      onReact: (id, emoji) => chat.react(id, emoji),
      onAgain: (key) => chat.again(key),
    }),
    [chat, avatar, onSeek, onQueue, onPlay],
  );

  return (
    <div className="sang-chat">
      <MessageList lines={lines} me={me} film={film?.id ?? null} choices={choices} actions={actions} />
      {/* Over the last line, so nothing moves */}
      {film && isMoment(text) ? (
        <p className="sang-chat-note">
          <span>
            “.” sends this moment, <Moment position={film.position} />, for everyone to tap
          </span>
        </p>
      ) : (
        <p className="sang-chat-note" role="status">
          {typing && <span>{typing}</span>}
        </p>
      )}
      {row && (
        <div className="sang-chat-row" data-emoji-row>
          {emojis.map((emoji) => (
            <HoldEmoji
              key={emoji}
              emoji={emoji}
              className="sang-chat-emoji"
              onSend={onSend}
              onCustomize={onCustomize}
            />
          ))}
        </div>
      )}
      <Composer
        chat={chat}
        off={off}
        onText={setText}
        smiley={
          <button
            type="button"
            className="sang-chat-round"
            title="Reactions (r)"
            aria-label="Reactions"
            aria-pressed={row}
            onClick={onRow}
          >
            {row ? <SolidFace /> : <SmilePlus />}
          </button>
        }
      />
    </div>
  );
}

function Moment({ position }: { position: () => number }) {
  const [at, setAt] = useState(position);
  useEffect(() => {
    const timer = setInterval(() => setAt(position()), 500);
    return () => clearInterval(timer);
  }, [position]);
  return <b>{clockText(at)}</b>;
}
