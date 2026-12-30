import { type Phrase, t } from '@sang/words';
import {
  ArrowUpRight,
  ClipboardPaste,
  FileArchive,
  Files,
  Folder,
  Link2,
  ListVideo,
  type LucideIcon,
  MonitorPlay,
  Play,
  Plus,
  Sofa,
} from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { Button, Field, IconButton, LinkRow, Rows, Segments, Sheet } from '@/ui';

export type LinkKind =
  'drive-folder' | 'drive-video' | 'youtube' | 'youtube-list' | 'youtube-both' | 'zip' | 'link' | 'many' | 'sang';
/** `list`: there is nothing to play at once, and what happens instead. */
export const KIND: Record<LinkKind, { label: Phrase; icon: LucideIcon; list?: Phrase }> = {
  'drive-folder': {
    label: 'Google Drive folder',
    icon: Folder,
    list: 'It becomes a playlist that keeps up with the folder.',
  },
  'drive-video': { label: 'Google Drive video', icon: MonitorPlay },
  youtube: { label: 'YouTube video', icon: MonitorPlay },
  'youtube-list': {
    label: 'YouTube playlist',
    icon: ListVideo,
    list: 'It becomes a playlist that keeps up with the one on YouTube.',
  },
  'youtube-both': { label: 'YouTube video in a playlist', icon: ListVideo },
  zip: {
    label: 'Zip file',
    icon: FileArchive,
    list: 'It becomes a playlist of the videos inside. They play straight from the zip.',
  },
  link: { label: 'Link to a video', icon: Link2 },
  sang: { label: 'A link in Sang', icon: ArrowUpRight, list: 'It opens right here.' },
  many: { label: 'Several links', icon: Files, list: 'Each of them is added.' },
};
export interface AddChoice {
  link: string;
  name: string;
  what: 'play' | 'add' | 'room';
  /** A YouTube video opened from a playlist: the video, or all of it. */
  whole: boolean;
}
export interface AddSheetProps {
  open: boolean;
  onClose: () => void;
  /** What the link is, or null when it isn't one. Pure, so it answers while they type. */
  kindOf: (text: string) => LinkKind | null;
  start?: string;
  /** The playlist it goes into: then it's only added, not played. */
  to?: string;
  busy?: AddChoice['what'] | null;
  error?: string | null;
  /** Sang couldn't open the link, but their browser may. */
  onAnyway?: () => void;
  onAdd: (choice: AddChoice) => void;
  onNewRoom: () => void;
}

/** The + on every screen. One box takes anything; what can be done with it appears once it's known. */
export function AddSheet({
  open,
  onClose,
  kindOf,
  start = '',
  to,
  busy,
  error,
  onAnyway,
  onAdd,
  onNewRoom,
}: AddSheetProps) {
  const form = useId();
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(start);
  const [name, setName] = useState('');
  const [whole, setWhole] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const link = text.trim();
  const kind = link ? kindOf(link) : null;
  const list = kind && (to || KIND[kind].list || (kind === 'youtube-both' && whole));
  const send = (what: AddChoice['what']) => onAdd({ link, name: name.trim(), what, whole });
  const paste = async () => {
    try {
      const got = (await navigator.clipboard.readText()).trim();
      setHint(got ? null : t('Nothing copied yet'));
      if (got) setText(got);
    } catch {
      setHint(t('Hold the box and choose Paste'));
      box.current?.focus();
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (kind) send(list ? 'add' : 'play');
  };
  const Kind = kind && KIND[kind];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={to ? t('Add to {list}', { list: to }) : t('Play or add')}
      actions={
        kind ? (
          <>
            <Button
              type={list ? 'submit' : 'button'}
              form={list ? form : undefined}
              look={list ? 'main' : 'plain'}
              busy={busy === 'add'}
              onClick={list ? undefined : () => send('add')}
            >
              {kind === 'sang' ? t('Open') : to ? t('Add') : t('Add to Library')}
            </Button>
            {!list && (
              <Button look="main" type="submit" form={form} icon={Play} busy={busy === 'play'}>
                {t('Play')}
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      <form id={form} onSubmit={submit}>
        <Field
          ref={box}
          label={t('A link to a video, a Drive folder, YouTube or a zip')}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setHint(null);
          }}
          placeholder="https://"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          error={error ?? hint ?? (link && !kind ? t('That isn’t a link') : null)}
          end={<IconButton label={t('Paste')} icon={ClipboardPaste} onClick={paste} />}
        />
        {Kind && (
          <div className="mt-4 space-y-4">
            <p role="status" className="flex items-center gap-3 text-label">
              <span className="grid size-10 shrink-0 place-items-center rounded-field bg-raised text-muted">
                <Kind.icon size={20} aria-hidden />
              </span>
              <span>
                <span className="block font-semibold">{t(Kind.label)}</span>
                {Kind.list && !to && <span className="block text-muted">{t(Kind.list)}</span>}
              </span>
            </p>
            {kind === 'youtube-both' && !to && (
              <Segments
                label={t('Which')}
                value={whole ? 'all' : 'one'}
                onChange={(v) => setWhole(v === 'all')}
                options={[
                  { value: 'one', label: t('This video') },
                  { value: 'all', label: t('Whole playlist') },
                ]}
              />
            )}
            {onAnyway && (
              <Button small icon={Plus} onClick={onAnyway}>
                {t('Add it anyway')}
              </Button>
            )}
            {kind !== 'many' && kind !== 'sang' && (
              <Field
                label={t('Name (optional)')}
                hint={t('Only its name in Sang. Without one it keeps its own.')}
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
              />
            )}
            {!list && <LinkRowButton onClick={() => send('room')} />}
          </div>
        )}
      </form>
      {!link && !to && (
        <div className="mt-4">
          <Rows>
            <LinkRow
              icon={Sofa}
              label={t('New room')}
              note={t('Then share its link with whoever should come')}
              onClick={onNewRoom}
            />
          </Rows>
        </div>
      )}
    </Sheet>
  );
}

const LinkRowButton = ({ onClick }: { onClick: () => void }) => (
  <div className="border-line border-t">
    <LinkRow icon={Sofa} label={t('Watch it in a room')} note={t('A new one, or one of yours')} onClick={onClick} />
  </div>
);
