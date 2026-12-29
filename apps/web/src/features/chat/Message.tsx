import type { ShownLine } from '@sang/moments/web';
import { ListPlus } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { MessageReacts } from './MessageReacts.tsx';
import { pieces, videoLink } from './text.ts';

export interface MessageActions {
  /** Someone's picture, this many pixels across. */
  avatar: (name: string, size: number) => ReactNode;
  /** Moves the whole room. */
  onSeek: (seconds: number) => void;
  onQueue: (link: string) => void;
  onPlay: (link: string) => void;
  onReact: (id: string, emoji: string) => void;
  onAgain: (key: string) => void;
}

/** One line of the chat. `actions` stays the same object, so a new line draws only itself. */
export const Message = memo(function Message({
  line,
  me,
  film,
  choices,
  actions,
}: {
  line: ShownLine;
  me: string;
  /** What's on now: a moment of another film goes nowhere. */
  film: string | null;
  choices: readonly string[];
  actions: MessageActions;
}) {
  if (!line.from) return <li className="sang-chat-said">{line.text}</li>;
  const { from } = line;
  const link = videoLink(line.text);
  return (
    <li
      className="sang-chat-line"
      data-waiting={line.still === 'waiting' || undefined}
      title={line.still === 'waiting' ? 'Goes when the connection is back' : undefined}
    >
      {actions.avatar(from.name, 21)}
      <div className="sang-chat-body">
        <div className="sang-chat-text">
          <b data-mine={from.account === me || undefined}>{from.name}</b>
          <span>
            {pieces(line.text).map(({ from: at, text, seconds }) =>
              seconds !== undefined && (!line.film || line.film === film) ? (
                <button
                  key={at}
                  type="button"
                  className="sang-chat-time"
                  title={`Seek room to ${text}`}
                  onClick={() => actions.onSeek(seconds)}
                >
                  {text}
                </button>
              ) : (
                text
              ),
            )}
          </span>
        </div>
        {link && (
          <div className="sang-chat-link">
            <span>{link}</span>
            <button type="button" onClick={() => actions.onQueue(link)}>
              <ListPlus /> Queue
            </button>
            <button type="button" data-main onClick={() => actions.onPlay(link)}>
              Play
            </button>
          </div>
        )}
        {line.still === 'failed' && line.key && (
          <button type="button" className="sang-chat-again" onClick={() => actions.onAgain(line.key ?? '')}>
            Not sent. Try again
          </button>
        )}
        {!line.still && (
          <MessageReacts
            reacts={line.reacts}
            me={me}
            choices={choices}
            onReact={(emoji) => actions.onReact(line.id, emoji)}
          />
        )}
      </div>
    </li>
  );
});
