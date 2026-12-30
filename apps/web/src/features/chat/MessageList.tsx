import type { ShownLine } from '@sang/moments/web';
import { t } from '@sang/words';
import { ArrowDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Message, type MessageActions } from './Message.tsx';
import { comingsAndGoings } from './moved.ts';

const toEnd = (el: HTMLElement | null) => {
  if (el) el.scrollTop = el.scrollHeight;
};
const AT_END = 24; // px from the end that still count as there

/** Follows the newest line only while you're there: reading back, nothing moves under you. */
export function MessageList({
  lines,
  me,
  film,
  choices,
  actions,
}: {
  lines: readonly ShownLine[];
  me: string;
  film: string | null;
  choices: readonly string[];
  actions: MessageActions;
}) {
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const last = useRef<string | undefined>(undefined);
  const [more, setMore] = useState(false);
  const shown = useMemo(() => comingsAndGoings(lines), [lines]);

  const scrolled = (el: HTMLElement) => {
    following.current = el.scrollHeight - el.scrollTop - el.clientHeight < AT_END;
    if (following.current) setMore(false);
  };

  useLayoutEffect(() => {
    const newest = lines.at(-1);
    const isNew = newest && newest.id !== last.current;
    last.current = newest?.id;
    if (isNew && newest.from?.account === me) following.current = true; // you just sent it
    if (following.current) toEnd(list.current);
    else if (isNew && newest.from) setMore(true);
  }, [lines, me]);

  // The keyboard or the row of reactions takes some of its height: the end stays in sight.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const sizes = new ResizeObserver(() => {
      if (following.current) toEnd(list.current);
    });
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);

  return (
    <div className="sang-chat-lines">
      <div ref={list} data-hold-menu role="log" aria-label={t('Chat')} onScroll={(e) => scrolled(e.currentTarget)}>
        <ol>
          {shown.map((line) => (
            <Message key={line.key ?? line.id} line={line} me={me} film={film} choices={choices} actions={actions} />
          ))}
        </ol>
      </div>
      {more && (
        <button
          type="button"
          className="sang-chat-more"
          onClick={() => {
            following.current = true;
            setMore(false);
            toEnd(list.current);
          }}
        >
          <ArrowDown /> {t('New messages')}
        </button>
      )}
    </div>
  );
}
