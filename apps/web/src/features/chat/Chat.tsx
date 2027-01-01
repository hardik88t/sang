import { clockText } from '@sang/moments/clock';
import type { ChatClient } from '@sang/moments/web';
import type { ReactionSize } from '@sang/protocol/room';
import { t } from '@sang/words';
import { SmilePlus } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { mix } from '@/ui';
import { HoldEmoji } from '../reactions/HoldEmoji.tsx';
import { SolidFace } from '../reactions/SolidFace.tsx';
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
  /** That row, or the bar over the film, is out: the button beside the box brings it and puts it away. null: no button. */
  reacting: boolean | null;
  onReacting: () => void;
  onSend: (emoji: string, size: ReactionSize) => void;
  onCustomize: () => void;
  /** Lies over the corner of the messages. */
  help?: ReactNode;
}

/** The room's chat, as tall as the box it's in. */
export function Chat({
  chat,
  me,
  off,
  film,
  row,
  reacting,
  onReacting,
  onSend,
  onCustomize,
  onSeek,
  onQueue,
  onPlay,
  help,
}: ChatProps) {
  const lines = useStore(chat.lines);
  const typing = typingText(useStore(chat.typing));
  const { emojis } = useStore(reactionSettings);
  const choices = useMemo(() => [...new Set([...FIRST, ...emojis])].slice(0, CHOICES), [emojis]);
  const [text, setText] = useState(chat.draft);
  const actions = useMemo<MessageActions>(
    () => ({
      onSeek,
      onQueue,
      onPlay,
      onReact: (id, emoji) => chat.react(id, emoji),
      onAgain: (key) => chat.again(key),
    }),
    [chat, onSeek, onQueue, onPlay],
  );

  return (
    <div className="sang-chat">
      <MessageList lines={lines} me={me} film={film?.id ?? null} choices={choices} actions={actions} />
      {help}
      {/* Over the last line, so nothing moves */}
      {film && isMoment(text) ? (
        <p className="sang-chat-note">
          <span>
            {mix('“.” sends this moment, {time}, for everyone to tap', { time: <Moment position={film.position} /> })}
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
          reacting !== null && (
            <button
              type="button"
              className="sang-chat-round tap"
              title={t('Reactions (r)')}
              aria-label={t('Reactions')}
              aria-pressed={reacting}
              onClick={onReacting}
            >
              {reacting ? <SolidFace /> : <SmilePlus />}
            </button>
          )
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
