import { type Phrase, t } from '@sang/words';
import { type FormEvent, useRef, useState } from 'react';
import { Button, Empty, Face, Field, Sheet } from '@/ui';

export interface PeopleSheetProps {
  open: boolean;
  onClose: () => void;
  which: 'added' | 'blocked';
  names: readonly string[];
  busy?: boolean;
  /** The server's answer: "Nobody here has the username …". */
  error?: string | null;
  /** `then` once the server has said yes. */
  onAdd: (name: string, then: () => void) => void;
  onRemove: (name: string) => void;
}
const SAY: Record<PeopleSheetProps['which'], Record<'title' | 'note' | 'add' | 'off' | 'none', Phrase>> = {
  added: {
    title: 'People added',
    note: 'They can open this room even when it’s private.',
    add: 'Add',
    off: 'Remove',
    none: 'Nobody added',
  },
  blocked: {
    title: 'People blocked',
    note: 'They can’t open this room, even with its link. Someone inside is sent out at once.',
    add: 'Block',
    off: 'Unblock',
    none: 'Nobody blocked',
  },
};

export function PeopleSheet({ open, onClose, which, names, busy, error, onAdd, onRemove }: PeopleSheetProps) {
  const [name, setName] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const say = SAY[which];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    // Ready for the next one.
    onAdd(name.trim().toLowerCase(), () => {
      setName('');
      field.current?.focus();
    });
  };
  return (
    <Sheet open={open} onClose={onClose} title={t(say.title)} note={t(say.note)} tall>
      <form onSubmit={submit} className="mb-4 flex items-end gap-3">
        <Field
          ref={field}
          className="flex-1"
          label={t('Their Sang username')}
          value={name}
          error={error}
          onChange={(e) => setName(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
        />
        <Button type="submit" busy={busy} disabled={!name.trim()} tall>
          {t(say.add)}
        </Button>
      </form>
      {names.length ? (
        <ul className="divide-y divide-line">
          {names.map((n) => (
            <li key={n} className="flex min-h-14 items-center gap-3">
              <Face name={n} />
              <span className="min-w-0 flex-1 truncate">{n}</span>
              <Button
                small
                look="quiet"
                onClick={() => onRemove(n)}
                aria-label={which === 'added' ? t('Remove {name}', { name: n }) : t('Unblock {name}', { name: n })}
              >
                {t(say.off)}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={t(say.none)} />
      )}
    </Sheet>
  );
}
