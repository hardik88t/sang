import { Dices } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import {
  Button,
  CheckRow,
  ChoiceList,
  count,
  Emblem,
  Field,
  IconButton,
  LEVEL,
  type Level,
  LinkRow,
  levelOptions,
  Notice,
  Rows,
  Sheet,
  StepperRow,
} from '@/ui';
import { ROOM_NAME_MAX, suggestName } from './names.ts';

export interface NewRoomChoice {
  name: string;
  level: Level;
  /** null: as many as this Sang lets into a room. */
  people: number | null;
  playlists: string[];
}
export interface NewRoomProps {
  open: boolean;
  onClose: () => void;
  /** "Then plays The Lantern Keeper": it was opened from a film. */
  film?: string;
  mostPeople: number;
  playlists: ReadonlyArray<{ id: string; name: string; videos: number }>;
  busy?: boolean;
  error?: string | null;
  onCreate: (room: NewRoomChoice) => void;
}

/** A name and one button. Everything else has a good answer already and is one tap away. */
export function NewRoom({ open, onClose, film, mostPeople, playlists, busy, error, onCreate }: NewRoomProps) {
  const form = useId();
  const [name, setName] = useState(() => suggestName());
  const [level, setLevel] = useState<Level>('unlisted');
  const [people, setPeople] = useState(Math.min(4, mostPeople));
  const [shared, setShared] = useState<string[]>([]);
  const [part, setPart] = useState<'main' | 'level' | 'playlists'>('main');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim())
      onCreate({ name: name.trim(), level, people: people >= mostPeople ? null : people, playlists: shared });
  };
  if (part === 'level') {
    return (
      <Sheet open={open} onClose={onClose} onBack={() => setPart('main')} title="Who can open this room">
        <ChoiceList
          label="Who can open this room"
          value={level}
          options={levelOptions('room')}
          onChange={(l) => {
            setLevel(l);
            setPart('main');
          }}
        />
      </Sheet>
    );
  }
  if (part === 'playlists') {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        onBack={() => setPart('main')}
        title="Playlists to share in it"
        note="People in the room can play from these. Without any, each person sees only their own Library."
        actions={
          <Button look="main" onClick={() => setPart('main')}>
            Done
          </Button>
        }
      >
        <ul className="divide-y divide-line">
          {playlists.map((p) => (
            <li key={p.id}>
              <CheckRow
                label={p.name}
                note={count(p.videos, 'video')}
                on={shared.includes(p.id)}
                onChange={(on) => setShared((s) => (on ? [...s, p.id] : s.filter((id) => id !== p.id)))}
              />
            </li>
          ))}
        </ul>
      </Sheet>
    );
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New room"
      note={film ? `It opens with ${film}.` : undefined}
      actions={
        <Button look="main" type="submit" form={form} busy={busy} disabled={!name.trim()}>
          Make the room
        </Button>
      }
    >
      <form id={form} onSubmit={submit}>
        <div className="mb-6 flex items-end gap-4">
          <Emblem name={name} size={76} />
          <Field
            className="min-w-0 flex-1"
            label="Name"
            value={name}
            maxLength={ROOM_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
            autoComplete="off"
            enterKeyHint="done"
            end={<IconButton label="Another name" icon={Dices} onClick={() => setName(suggestName(name))} />}
          />
        </div>
        <Rows>
          <LinkRow
            icon={LEVEL[level].icon}
            label="Who can open it"
            value={LEVEL[level].label}
            onClick={() => setPart('level')}
          />
          <StepperRow
            label="Most people"
            note={people >= mostPeople ? 'As many as Sang allows' : undefined}
            value={people}
            min={2}
            max={mostPeople}
            onChange={setPeople}
          />
          {playlists.length > 0 && (
            <LinkRow
              label="Playlists to share in it"
              value={shared.length ? shared.length : 'None'}
              onClick={() => setPart('playlists')}
            />
          )}
        </Rows>
        {error && <Notice tone="bad">{error}</Notice>}
      </form>
    </Sheet>
  );
}
