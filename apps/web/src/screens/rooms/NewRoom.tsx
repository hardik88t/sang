import { NEW_ROOM_PEOPLE } from '@sang/protocol';
import { t } from '@sang/words';
import { Dices, ListVideo, Users } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import {
  Button,
  ChoiceList,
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
import { type PlaylistOption, PlaylistsSheet } from './PlaylistsSheet.tsx';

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
  playlists: readonly PlaylistOption[];
  /** What their rooms are called, so that the next one sounds different. */
  taken?: readonly string[];
  busy?: boolean;
  error?: string | null;
  onCreate: (room: NewRoomChoice) => void;
}

/** A name and one button. Everything else has a good answer already and is one tap away. */
export function NewRoom({
  open,
  onClose,
  film,
  mostPeople,
  playlists,
  taken = [],
  busy,
  error,
  onCreate,
}: NewRoomProps) {
  const form = useId();
  const [name, setName] = useState(() => suggestName(taken));
  const [level, setLevel] = useState<Level>('unlisted');
  const [people, setPeople] = useState(Math.min(NEW_ROOM_PEOPLE, mostPeople));
  const [shared, setShared] = useState<string[]>([]);
  const [part, setPart] = useState<'main' | 'level' | 'playlists'>('main');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim())
      onCreate({ name: name.trim(), level, people: people >= mostPeople ? null : people, playlists: shared });
  };
  if (part === 'level') {
    return (
      <Sheet open={open} onClose={onClose} onBack={() => setPart('main')} title={t('Who can open this room')}>
        <ChoiceList
          label={t('Who can open this room')}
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
    const back = () => setPart('main');
    return (
      <PlaylistsSheet
        open={open}
        onClose={onClose}
        onBack={back}
        onDone={back}
        playlists={playlists}
        shared={shared}
        onShared={setShared}
      />
    );
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('New room')}
      note={
        film
          ? t('It opens with {film}. It’s gone soon after everyone has left, unless you keep it on its page.', { film })
          : undefined
      }
      actions={
        <Button look="main" type="submit" form={form} busy={busy} disabled={!name.trim()}>
          {t('Make the room')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit}>
        <div className="mb-6 flex items-end gap-4">
          <Emblem name={name} size={76} />
          <Field
            className="min-w-0 flex-1"
            label={t('Name')}
            value={name}
            maxLength={ROOM_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
            autoComplete="off"
            enterKeyHint="done"
            end={
              <IconButton
                label={t('Another name')}
                icon={Dices}
                onClick={() => setName(suggestName([...taken, name]))}
              />
            }
          />
        </div>
        <Rows>
          <LinkRow
            icon={LEVEL[level].icon}
            label={t('Who can open it')}
            value={t(LEVEL[level].label)}
            onClick={() => setPart('level')}
          />
          <StepperRow
            icon={Users}
            label={t('Most people')}
            note={people >= mostPeople ? t('As many as Sang allows') : undefined}
            value={people}
            min={2}
            max={mostPeople}
            onChange={setPeople}
          />
          {playlists.length > 0 && (
            <LinkRow
              icon={ListVideo}
              label={t('Playlists to share in it')}
              value={shared.length ? shared.length : t('None')}
              onClick={() => setPart('playlists')}
            />
          )}
        </Rows>
        {error && <Notice tone="bad">{error}</Notice>}
      </form>
    </Sheet>
  );
}
