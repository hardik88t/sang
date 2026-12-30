import type { ChatClient } from '@sang/moments/web';
import { t } from '@sang/words';
import { ArrowUp } from 'lucide-react';
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

const LOW = 36;
const HIGH = 104; // then it scrolls

/** The box to write in. `smiley`: the button that opens the row of reactions. */
export function Composer({
  chat,
  off,
  smiley,
  onText,
}: {
  chat: ChatClient;
  /** The room's rules turned the chat off. */
  off: boolean;
  smiley: ReactNode;
  /** What's in the box now, for the hint above it. */
  onText: (text: string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(chat.draft);
  const write = (next: string) => {
    chat.draft = next;
    setText(next);
    onText(next);
  };
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (chat.say(text)) write('');
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: it's as tall as the words need, so when they change
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = `${LOW}px`;
    el.style.height = `${Math.min(HIGH, el.scrollHeight)}px`;
  }, [text]);

  return (
    <form className="sang-chat-composer" onSubmit={send}>
      {smiley}
      {off ? (
        <p>{t('Chat is off in this room')}</p>
      ) : (
        <>
          <label className="sang-chat-box">
            <textarea
              ref={box}
              rows={1}
              maxLength={1_000}
              value={text}
              placeholder={t('Chat…')}
              aria-label={t('Chat message')}
              enterKeyHint="send"
              onChange={(e) => {
                write(e.target.value);
                if (e.target.value.trim()) chat.typed();
              }}
              onKeyDown={(e) => {
                // Enter also picks a word while one is being composed.
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                send();
              }}
            />
          </label>
          {/* Pressing it leaves the cursor, and a phone's keyboard, where they are */}
          <button
            type="submit"
            className="sang-chat-send tap"
            disabled={!text.trim()}
            title={t('Send')}
            aria-label={t('Send')}
            onPointerDown={(e) => e.preventDefault()}
          >
            <ArrowUp />
          </button>
        </>
      )}
    </form>
  );
}
