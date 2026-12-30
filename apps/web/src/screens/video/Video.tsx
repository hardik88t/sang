import { t } from '@sang/words';
import {
  AudioLines,
  Bookmark,
  CheckCheck,
  Download,
  ExternalLink,
  FileDown,
  ListPlus,
  ListVideo,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Bone,
  Button,
  Empty,
  IconButton,
  JobLine,
  type JobView,
  LEVEL,
  type Level,
  LinkRow,
  type Loaded,
  Page,
  PageState,
  RowBones,
  Rows,
  RowText,
  SwitchRow,
} from '@/ui';
import { Top } from './Top.tsx';

export interface VideoData {
  id: string;
  title: string;
  poster?: string | null;
  length?: number | null;
  at?: number;
  watched: boolean;
  mine: boolean;
  /** "Google Drive", "YouTube", "Link", "Zip". */
  source: { label: string; href?: string };
  trouble?: string;
  level: Level;
  /** It takes its level from a playlist then. */
  levelFrom?: string;
  playlists: ReadonlyArray<{ id: string; name: string; href: string; mine: boolean }>;
  /** The copy Sang keeps. `fixed`: someone else's. Left out, like the two below it, where there is no such thing. */
  copy?: { state: 'none' | 'kept' | 'making' | 'never'; note?: string; job?: JobView; fixed?: boolean };
  device?: { state: 'none' | 'part' | 'here'; note?: string; job?: JobView };
  /** Sound people brought to it. `add`: whether they may too. off: this Sang has nowhere to keep it. */
  sound?: {
    add: 'yes' | 'no' | 'off';
    tracks: ReadonlyArray<{ id: string; label: string; note: string; mine: boolean }>;
    /** On their way there. */
    coming: ReadonlyArray<{ id: number; label: string; job: JobView }>;
  };
}
export interface VideoProps {
  of: Loaded<VideoData | null>;
  back?: { href: string; label: string };
  onPlay: (from: 'here' | 'start') => void;
  onRoom: () => void;
  onRename: () => void;
  onWatched: (on: boolean) => void;
  onLevel: () => void;
  onPlaylist: () => void;
  onOutOf: (playlist: string) => void;
  onCopy?: (keep: boolean) => void;
  onDownload?: (keep: boolean) => void;
  onExport?: () => void;
  onSound?: (what: { add: readonly File[] } | { remove: { id: string; label: string } }) => void;
  /** Left out when it isn't on any list of theirs by itself. */
  onRemove?: () => void;
}

export function Video(p: VideoProps) {
  const { of } = p;
  return (
    <Page
      title={of.state === 'ready' && of.data ? of.data.title : t('Video')}
      hero
      back={p.back ?? { href: '/library?tab=videos', label: t('Library') }}
      width="detail"
    >
      <PageState
        of={of}
        skeleton={
          <>
            <Bone round="film" className="mb-6 aspect-video max-w-2xl" />
            <RowBones n={4} />
          </>
        }
      >
        {(v) => {
          if (!v)
            return (
              <Empty
                title={t('There’s no video here')}
                action={
                  <Button look="main" onClick={() => history.back()}>
                    {t('Go back')}
                  </Button>
                }
              >
                {t('It was removed, or it’s private.')}
              </Empty>
            );
          return (
            <>
              <Top of={v} onPlay={p.onPlay} onRoom={p.onRoom} />
              <div className="gap-x-6 tablet:flat:grid tablet:flat:grid-cols-2 laptop:grid laptop:grid-cols-2 laptop:gap-x-9">
                <div>
                  <Rows title={t('Yours')}>
                    <SwitchRow
                      icon={CheckCheck}
                      label={t('Watched')}
                      note={t('Only for you. It isn’t added to your history')}
                      checked={v.watched}
                      onChange={p.onWatched}
                    />
                    <LinkRow
                      icon={ListPlus}
                      label={t('Save to playlist')}
                      value={v.playlists.length || undefined}
                      onClick={p.onPlaylist}
                    />
                    {v.mine && (
                      <LinkRow
                        icon={Pencil}
                        label={t('Rename')}
                        note={t('Only its name in Sang changes')}
                        onClick={p.onRename}
                      />
                    )}
                    {v.mine && (
                      <LinkRow
                        icon={LEVEL[v.level].icon}
                        label={t('Who can see it')}
                        note={v.levelFrom ? t('It follows {list}', { list: v.levelFrom }) : undefined}
                        value={t(LEVEL[v.level].label)}
                        onClick={p.onLevel}
                      />
                    )}
                    {v.source.href && (
                      <a
                        href={v.source.href}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-14 items-center gap-4 py-2.5"
                      >
                        <RowText
                          icon={ExternalLink}
                          label={
                            v.source.label === t('Link')
                              ? t('Open the link')
                              : t('Open in {site}', { site: v.source.label })
                          }
                        />
                      </a>
                    )}
                  </Rows>
                  {v.playlists.length > 0 && (
                    <Rows title={t('In these playlists')}>
                      {v.playlists.map((l) => (
                        <div key={l.id} className="flex items-center gap-2">
                          <LinkRow icon={ListVideo} label={l.name} href={l.href} />
                          {l.mine && (
                            <Button
                              small
                              look="quiet"
                              onClick={() => p.onOutOf(l.id)}
                              aria-label={t('Take out of {name}', { name: l.name })}
                            >
                              {t('Take out')}
                            </Button>
                          )}
                        </div>
                      ))}
                    </Rows>
                  )}
                </div>
                <div>
                  {(v.device || v.copy || p.onExport) && (
                    <Rows title={t('Keep it')}>
                      {v.device && p.onDownload && (
                        <Keep
                          icon={Download}
                          label={t('On this device')}
                          job={v.device.job}
                          note={
                            v.device.note ??
                            (v.device.state === 'here'
                              ? t('Plays without internet')
                              : t('Plays without internet, inside Sang'))
                          }
                          on={v.device.state === 'here'}
                          add={t('Download')}
                          remove={t('Delete')}
                          onChange={p.onDownload}
                        />
                      )}
                      {v.copy &&
                        (v.copy.state === 'never' ? (
                          <div className="flex min-h-14 items-center gap-4 py-2.5 text-muted">
                            <RowText icon={Bookmark} label={t('In Sang')} note={v.copy.note} />
                          </div>
                        ) : (
                          <Keep
                            icon={Bookmark}
                            label={t('In Sang')}
                            job={v.copy.job}
                            note={v.copy.note ?? t('Sang’s own copy, so it plays even if the link stops')}
                            on={v.copy.state === 'kept'}
                            fixed={v.copy.fixed}
                            add={t('Keep a copy')}
                            remove={t('Delete')}
                            onChange={(keep) => p.onCopy?.(keep)}
                          />
                        ))}
                      {p.onExport && (
                        <LinkRow
                          icon={FileDown}
                          label={t('Export file')}
                          note={t('A normal video file, outside Sang')}
                          onClick={p.onExport}
                        />
                      )}
                    </Rows>
                  )}
                  {v.sound && <Sound sound={v.sound} on={p.onSound} />}
                </div>
              </div>
              {p.onRemove && (
                <Button look="danger" icon={Trash2} onClick={p.onRemove}>
                  {v.mine ? t('Remove from Library') : t('Take off my list')}
                </Button>
              )}
            </>
          );
        }}
      </PageState>
    </Page>
  );
}

function Sound({
  sound: { add, tracks, coming },
  on,
}: {
  sound: NonNullable<VideoData['sound']>;
  on: VideoProps['onSound'];
}) {
  if (add === 'no' && !tracks.length) return null;
  return (
    <Rows
      title={t('Sound')}
      note={
        add === 'yes'
          ? t(
              'More languages for this video. What you add is there for everyone you share it with, and in rooms where you put it on.',
            )
          : t('More languages for this video. Each person picks their own while it plays.')
      }
    >
      {tracks.map(({ id, label, note, mine }) => (
        <div key={id} className="flex min-h-14 items-center gap-4 py-2">
          <RowText icon={AudioLines} label={label} note={note} />
          {mine && (
            <IconButton
              label={t('Remove the track {label}', { label })}
              icon={Trash2}
              onClick={() => on?.({ remove: { id, label } })}
            />
          )}
        </div>
      ))}
      {coming.map(({ id, label, job }) => (
        <div key={id} className="py-2.5">
          <div className="flex min-h-9 items-center gap-4">
            <RowText icon={AudioLines} label={label} />
            {job.state === 'failed' && job.onCancel && (
              <IconButton label={t('Don’t add {label}', { label })} icon={X} onClick={job.onCancel} />
            )}
          </div>
          <JobLine job={job} className="mt-1 pl-9" />
        </div>
      ))}
      {add === 'yes' && (
        <label className="flex min-h-14 cursor-pointer items-center gap-4 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-accent-text">
          <RowText
            icon={Upload}
            label={t('Add a sound track')}
            note={t('mp3, m4a, wav, ogg, opus, aac or flac, up to 300 MB')}
          />
          <input
            type="file"
            accept="audio/*,.m4a,.opus,.flac"
            multiple
            className="sr-only"
            onChange={({ target }) => {
              if (target.files?.length) on?.({ add: [...target.files] });
              target.value = '';
            }}
          />
        </label>
      )}
      {add === 'off' && (
        <div className="flex min-h-14 items-center gap-4 py-2.5 text-muted">
          <RowText icon={Upload} label={t('Add a sound track')} note={t('This Sang has nowhere to keep them yet')} />
        </div>
      )}
    </Rows>
  );
}

function Keep({
  icon,
  label,
  note,
  on,
  fixed,
  job,
  add,
  remove,
  onChange,
}: {
  icon: typeof Download;
  label: string;
  note: string;
  on: boolean;
  /** It isn't theirs to change. */
  fixed?: boolean | undefined;
  job?: JobView;
  add: string;
  remove: string;
  onChange: (keep: boolean) => void;
}) {
  // What's here can be deleted while something is made of it. Before that, the job has its own buttons.
  const isHere = on || !job;
  return (
    <div className="py-2.5">
      <div className="flex min-h-9 items-center gap-4">
        <RowText icon={icon} label={label} note={isHere ? note : undefined} />
        {isHere && !fixed && (
          <Button small onClick={() => onChange(!on)}>
            {on ? remove : add}
          </Button>
        )}
      </div>
      {job && <JobLine job={job} className="mt-1 pl-9" />}
    </div>
  );
}
