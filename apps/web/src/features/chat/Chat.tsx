import type { ReactionSize } from '@sang/moments/emojis';
import type { ChatClient } from '@sang/moments/web';
import { Smile, SmilePlus } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { HoldEmoji } from '../reactions/HoldEmoji';
import { reactionSettings } from '../reactions/settings';
import { Composer } from './Composer';
import type { MessageActions } from './Message';
import { MessageList } from './MessageList';
import { isMoment, typingText } from './text';
import './chat.css';

const FIRST = ['❤️', '😂', '👍'];   // on a message, then your own
const CHOICES = 6;

export interface ChatProps extends Omit<MessageActions, 'onReact'> {
  chat: ChatClient;
  /** Your account. */
  me: string;
  off: boolean;
  film: { id: string; /** Seconds, now. */ position: () => number } | null;
  clock: (seconds: number) => string;
  /** The row of reactions over the box is out. */
  row: boolean;
  onRow: () => void;
  onSend: (emoji: string, size: ReactionSize) => void;
  onCustomize: () => void;
}

/** The room's chat, as tall as the box it's in. */
export function Chat({ chat, me, off, film, clock, row, onRow, onSend, onCustomize, avatar, onSeek, onQueue, onPlay }: ChatProps) {
  const lines = useSyncExternalStore(chat.lines.subscribe, chat.lines.get);
  const typing = typingText(useSyncExternalStore(chat.typing.subscribe, chat.typing.get));
  const { emojis } = useSyncExternalStore(reactionSettings.subscribe, reactionSettings.get);
  const choices = useMemo(() => [...new Set([...FIRST, ...emojis])].slice(0, CHOICES), [emojis]);
  const [text, setText] = useState(chat.draft);
  const actions = useMemo<MessageActions>(
    () => ({ avatar, onSeek, onQueue, onPlay, onReact: (id, emoji) => chat.react(id, emoji) }),
    [chat, avatar, onSeek, onQueue, onPlay],
  );

  return (
    <div className="sang-chat">
      <MessageList lines={lines} me={me} film={film?.id ?? null} choices={choices} actions={actions} />
      {/* Over the last line, so nothing moves */}
      {film && isMoment(text)
        ? <p className="sang-chat-note"><span>“.” sends this moment, <Moment position={film.position} clock={clock} />, for everyone to tap</span></p>
        : <p className="sang-chat-note" role="status">{typing && <span>{typing}</span>}</p>}
      {row && (
        <div className="sang-chat-row" data-emoji-row>
          {emojis.map((emoji) => <HoldEmoji key={emoji} emoji={emoji} className="sang-chat-emoji" onSend={onSend} onCustomize={onCustomize} />)}
        </div>
      )}
      <Composer
        chat={chat} off={off} onText={setText}
        smiley={<button type="button" className="sang-chat-round" title="Reactions (r)" aria-label="Reactions" aria-pressed={row} onClick={onRow}>{row ? <Smile /> : <SmilePlus />}</button>}
      />
    </div>
  );
}

function Moment({ position, clock }: { position: () => number; clock: (seconds: number) => string }) {
  const [at, setAt] = useState(position);
  useEffect(() => {
    const timer = setInterval(() => setAt(position()), 500);
    return () => clearInterval(timer);
  }, [position]);
  return <b>{clock(at)}</b>;
}
