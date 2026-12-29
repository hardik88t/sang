import type { ShownLine } from '@sang/moments/web';
import { ListPlus } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { MessageReacts } from './MessageReacts';
import { pieces, videoLink } from './text';

export interface MessageActions {
  avatar: (name: string) => ReactNode;
  /** Moves the whole room. */
  onSeek: (seconds: number) => void;
  onQueue: (link: string) => void;
  onPlay: (link: string) => void;
  onReact: (id: string, emoji: string) => void;
}

/** One line of the chat. `actions` stays the same object, so a new line draws only itself. */
export const Message = memo(function Message({ line, me, film, choices, actions }: {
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
    <li className="sang-chat-line" data-waiting={line.waiting} title={line.waiting && 'Goes when the connection is back'}>
      {actions.avatar(from.name)}
      <div className="sang-chat-body">
        <div className="sang-chat-text">
          <b data-mine={from.id === me || undefined}>{from.name}</b>
          <span>
            {pieces(line.text).map((piece, i) => (piece.at !== undefined && (!line.film || line.film === film)
              ? <button key={i} type="button" className="sang-chat-time" title={`Seek room to ${piece.text}`} onClick={() => actions.onSeek(piece.at!)}>{piece.text}</button>
              : piece.text))}
          </span>
        </div>
        {link && (
          <div className="sang-chat-link">
            <span>{link}</span>
            <button type="button" onClick={() => actions.onQueue(link)}><ListPlus /> Queue</button>
            <button type="button" data-main onClick={() => actions.onPlay(link)}>Play</button>
          </div>
        )}
        {!line.waiting && <MessageReacts reacts={line.reacts} me={me} choices={choices} onReact={(emoji) => actions.onReact(line.id, emoji)} />}
      </div>
    </li>
  );
});
