import { t } from '@sang/words';
import { Plus } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import {
  Button,
  CheckRow,
  ChoiceList,
  count,
  Empty,
  Field,
  LEVEL,
  type Level,
  levelOptions,
  Notice,
  SearchField,
  Sheet,
} from '@/ui';

interface Base {
  open: boolean;
  onClose: () => void;
  busy?: boolean;
  error?: string | null;
}

/** Rename anything: a video, a playlist, a room. */
export function RenameSheet({
  open,
  onClose,
  busy,
  error,
  title,
  name,
  note,
  max,
  mayBeEmpty,
  onSave,
}: Base & {
  title: string;
  name: string;
  note?: string;
  max: number;
  mayBeEmpty?: boolean;
  onSave: (name: string) => void;
}) {
  const form = useId();
  const [value, setValue] = useState(name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim() || mayBeEmpty) onSave(value.trim());
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      actions={
        <Button look="main" type="submit" form={form} busy={busy} disabled={!value.trim() && !mayBeEmpty}>
          {t('Save')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit}>
        <Field
          label={t('Name')}
          hint={note}
          error={error}
          value={value}
          maxLength={max}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          autoComplete="off"
        />
      </form>
    </Sheet>
  );
}

/** Who can see it. It is saved on tap, and says who is affected before that. */
export function LevelSheet({
  open,
  onClose,
  of,
  level,
  link,
  note,
  error,
  onLevel,
  onCopy,
}: Base & {
  of: 'room' | 'playlist' | 'video';
  level: Level;
  link?: string;
  note?: string;
  onLevel: (l: Level) => void;
  onCopy: () => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={of === 'room' ? t('Who can open this room') : t('Who can see this')}
      actions={link && level !== 'private' ? <Button onClick={onCopy}>{t('Copy link')}</Button> : undefined}
    >
      <ChoiceList label={t('Who can see it')} value={level} options={levelOptions(of)} onChange={onLevel} />
      {(error || note) && (
        <Notice tone={error ? 'bad' : 'warn'} className="mt-4">
          {error ?? note}
        </Notice>
      )}
    </Sheet>
  );
}

export interface PlaylistChoice {
  id: string;
  name: string;
  videos: number;
  level: Level;
  /** All of what's being saved, some of it, or none. */
  has: 'all' | 'some' | 'none';
  full?: boolean;
}
/** Ticks are saved at once. */
export function SaveToSheet({
  open,
  onClose,
  error,
  what,
  lists,
  onToggle,
  onNew,
}: Base & {
  what: string;
  lists: readonly PlaylistChoice[];
  onToggle: (id: string, on: boolean) => void;
  onNew: () => void;
}) {
  const [q, setQ] = useState('');
  const shown = lists.filter((l) => l.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Save to playlist')}
      note={what}
      actions={
        <Button icon={Plus} onClick={onNew}>
          {t('New playlist')}
        </Button>
      }
    >
      {lists.length > 8 && <SearchField label={t('Find a playlist')} value={q} onValue={setQ} className="mb-2" />}
      {error && (
        <Notice tone="bad" className="mb-2">
          {error}
        </Notice>
      )}
      {lists.length === 0 && <Empty title={t('No playlists of your own yet')} />}
      <ul className="divide-y divide-line">
        {shown.map((l) => (
          <li key={l.id}>
            <CheckRow
              label={l.name}
              note={[
                count(l.videos, 'video'),
                l.full ? t('Full') : t(LEVEL[l.level].label),
                ...(l.has === 'some' ? [t('some of these are in it')] : []),
              ].join(' · ')}
              on={l.has === 'all'}
              some={l.has === 'some'}
              disabled={l.full && l.has === 'none'}
              onChange={(on) => onToggle(l.id, on)}
            />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function NewPlaylistSheet({
  open,
  onClose,
  busy,
  error,
  saving,
  onCreate,
}: Base & { saving?: string; onCreate: (name: string, level: Level) => void }) {
  const form = useId();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<Level>('private');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onCreate(name.trim(), level);
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('New playlist')}
      note={saving}
      actions={
        <Button look="main" type="submit" form={form} busy={busy} disabled={!name.trim()}>
          {t('Make playlist')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit}>
        <Field
          label={t('Name')}
          value={name}
          maxLength={40}
          error={error}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          className="mb-4"
        />
        <ChoiceList label={t('Who can see it')} value={level} options={levelOptions('playlist')} onChange={setLevel} />
      </form>
    </Sheet>
  );
}
