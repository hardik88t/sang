import { type FormEvent, useState } from 'react';
import { Button, Empty, Face, Field, Sheet } from '@/ui';

export interface PeopleSheetProps {
  open: boolean;
  onClose: () => void;
  which: 'added' | 'blocked';
  names: readonly string[];
  busy?: boolean;
  /** The server's answer: "Nobody here has the username …". */
  error?: string | null;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
}
const SAY = {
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
  const say = SAY[which];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onAdd(name.trim().toLowerCase());
  };
  return (
    <Sheet open={open} onClose={onClose} title={say.title} note={say.note} tall>
      <form onSubmit={submit} className="mb-4 flex items-end gap-3">
        <Field
          className="flex-1"
          label="Their Sang username"
          value={name}
          error={error}
          onChange={(e) => setName(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
        />
        <Button type="submit" busy={busy} disabled={!name.trim()} className="h-12 mouse:h-11">
          {say.add}
        </Button>
      </form>
      {names.length ? (
        <ul className="divide-y divide-line">
          {names.map((n) => (
            <li key={n} className="flex min-h-14 items-center gap-3">
              <Face name={n} />
              <span className="min-w-0 flex-1 truncate">{n}</span>
              <Button small look="quiet" onClick={() => onRemove(n)} aria-label={`${say.off} ${n}`}>
                {say.off}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={say.none} />
      )}
    </Sheet>
  );
}
