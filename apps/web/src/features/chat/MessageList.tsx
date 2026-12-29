import type { ShownLine } from '@sang/moments/web';
import { ArrowDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Message, type MessageActions } from './Message';

const AT_END = 24;                  // px from the end that still count as there

/** Follows the newest line only while you're there: reading back, nothing moves under you. */
export function MessageList({ lines, me, film, choices, actions }: {
  lines: readonly ShownLine[];
  me: string;
  film: string | null;
  choices: readonly string[];
  actions: MessageActions;
}) {
  const list = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  const last = useRef<string | undefined>(undefined);
  const [more, setMore] = useState(false);

  const toEnd = () => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  const scrolled = () => {
    const el = list.current!;
    following.current = el.scrollHeight - el.scrollTop - el.clientHeight < AT_END;
    if (following.current) setMore(false);
  };

  useLayoutEffect(() => {
    const newest = lines.at(-1);
    const isNew = newest && newest.id !== last.current;
    last.current = newest?.id;
    if (isNew && newest.from?.id === me) following.current = true;      // you just sent it
    if (following.current) toEnd();
    else if (isNew && newest.from) setMore(true);
  }, [lines, me]);

  // The keyboard or the row of reactions takes some of its height: the end stays in sight.
  useEffect(() => {
    const sizes = new ResizeObserver(() => { if (following.current) toEnd(); });
    sizes.observe(list.current!);
    return () => sizes.disconnect();
  }, []);

  return (
    <div className="sang-chat-lines">
      <ol ref={list} data-hold-menu role="log" aria-label="Chat" tabIndex={0} onScroll={scrolled}>
        {lines.map((line) => <Message key={line.cid ?? line.id} line={line} me={me} film={film} choices={choices} actions={actions} />)}
      </ol>
      {more && (
        <button type="button" className="sang-chat-more" onClick={() => { following.current = true; setMore(false); toEnd(); }}>
          <ArrowDown /> New messages
        </button>
      )}
    </div>
  );
}
