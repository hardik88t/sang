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
  Play,
  RotateCcw,
  Sofa,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Bone,
  Button,
  clock,
  Empty,
  IconButton,
  JobLine,
  type JobView,
  LEVEL,
  type Level,
  LinkRow,
  type Loaded,
  left,
  Page,
  PageState,
  PageTitle,
  RowBones,
  Rows,
  RowText,
  Still,
  SwitchRow,
  span,
} from '@/ui';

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
      title={of.state === 'ready' && of.data ? of.data.title : 'Video'}
      hero
      back={p.back ?? { href: '/library?tab=videos', label: 'Library' }}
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
                title="There’s no video here"
                action={
                  <Button look="main" onClick={() => history.back()}>
                    Go back
                  </Button>
                }
              >
                It was removed, or it’s private.
              </Empty>
            );
          const resumes = Boolean(v.at && v.at > 30 && !v.watched);
          return (
            <>
              <div className="mb-8 grid items-center gap-6 laptop:grid-cols-[minmax(0,520px)_1fr] laptop:gap-9">
                <button
                  type="button"
                  onClick={() => p.onPlay('here')}
                  // The same as the Play button beside it, so only fingers and mice need it.
                  aria-hidden
                  tabIndex={-1}
                  className="group rounded-film"
                >
                  <Still
                    title={v.title}
                    src={v.poster}
                    length={v.length}
                    progress={v.length && v.at ? v.at / v.length : 0}
                    watched={v.watched}
                    eager
                    className="shadow-lamp"
                  >
                    <span aria-hidden className="absolute inset-0 grid place-items-center">
                      <span className="grid size-16 place-items-center rounded-full bg-film-shade transition-[scale] duration-(--quick) mouse:group-hover:scale-108">
                        <Play size={28} className="translate-x-0.5 fill-current text-on-film" />
                      </span>
                    </span>
                  </Still>
                </button>
                <div className="min-w-0">
                  <PageTitle>{v.title}</PageTitle>
                  <p className="mt-1.5 text-label text-muted">
                    {v.source.label}
                    {v.length ? ` · ${span(v.length)}` : ''}
                    {resumes && v.length && v.at ? ` · ${left(v.at, v.length)}` : ''}
                  </p>
                  {v.trouble && <p className="mt-1.5 text-label text-warn">{v.trouble}</p>}
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button look="main" icon={Play} onClick={() => p.onPlay('here')}>
                      {resumes && v.at ? `Go on from ${clock(v.at)}` : 'Play'}
                    </Button>
                    <Button icon={Sofa} onClick={p.onRoom}>
                      Watch in a room
                    </Button>
                    {resumes && (
                      <Button icon={RotateCcw} onClick={() => p.onPlay('start')}>
                        From the start
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              <div className="laptop:grid laptop:grid-cols-2 laptop:gap-x-9">
                <div>
                  <Rows title="Yours">
                    <SwitchRow
                      icon={CheckCheck}
                      label="Watched"
                      note="Only for you. It isn’t added to your history"
                      checked={v.watched}
                      onChange={p.onWatched}
                    />
                    <LinkRow
                      icon={ListPlus}
                      label="Save to playlist"
                      value={v.playlists.length || undefined}
                      onClick={p.onPlaylist}
                    />
                    {v.mine && (
                      <LinkRow icon={Pencil} label="Rename" note="Only its name in Sang changes" onClick={p.onRename} />
                    )}
                    {v.mine && (
                      <LinkRow
                        icon={LEVEL[v.level].icon}
                        label="Who can see it"
                        note={v.levelFrom ? `It follows ${v.levelFrom}` : undefined}
                        value={LEVEL[v.level].label}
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
                          label={v.source.label === 'Link' ? 'Open the link' : `Open in ${v.source.label}`}
                        />
                      </a>
                    )}
                  </Rows>
                  {v.playlists.length > 0 && (
                    <Rows title="In these playlists">
                      {v.playlists.map((l) => (
                        <div key={l.id} className="flex items-center gap-2">
                          <LinkRow icon={ListVideo} label={l.name} href={l.href} />
                          {l.mine && (
                            <Button
                              small
                              look="quiet"
                              onClick={() => p.onOutOf(l.id)}
                              aria-label={`Take out of ${l.name}`}
                            >
                              Take out
                            </Button>
                          )}
                        </div>
                      ))}
                    </Rows>
                  )}
                </div>
                <div>
                  {(v.device || v.copy || p.onExport) && (
                    <Rows title="Keep it">
                      {v.device && p.onDownload && (
                        <Keep
                          icon={Download}
                          label="On this device"
                          job={v.device.job}
                          note={
                            v.device.note ??
                            (v.device.state === 'here'
                              ? 'Plays without internet'
                              : 'Plays without internet, inside Sang')
                          }
                          on={v.device.state === 'here'}
                          add="Download"
                          remove="Delete"
                          onChange={p.onDownload}
                        />
                      )}
                      {v.copy &&
                        (v.copy.state === 'never' ? (
                          <div className="flex min-h-14 items-center gap-4 py-2.5 text-muted">
                            <RowText icon={Bookmark} label="In Sang" note={v.copy.note} />
                          </div>
                        ) : (
                          <Keep
                            icon={Bookmark}
                            label="In Sang"
                            job={v.copy.job}
                            note={v.copy.note ?? 'Sang’s own copy, so it plays even if the link stops'}
                            on={v.copy.state === 'kept'}
                            fixed={v.copy.fixed}
                            add="Keep a copy"
                            remove="Delete"
                            onChange={(keep) => p.onCopy?.(keep)}
                          />
                        ))}
                      {p.onExport && (
                        <LinkRow
                          icon={FileDown}
                          label="Export file"
                          note="A normal video file, outside Sang"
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
                  {v.mine ? 'Remove from Library' : 'Take off my list'}
                </Button>
              )}
            </>
          );
        }}
      </PageState>
    </Page>
  );
}

const NEW_SOUND = 'Add a sound track';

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
      title="Sound"
      note={
        add === 'yes'
          ? 'More languages for this video. What you add is there for everyone you share it with, and in rooms where you put it on.'
          : 'More languages for this video. Each person picks their own while it plays.'
      }
    >
      {tracks.map(({ id, label, note, mine }) => (
        <div key={id} className="flex min-h-14 items-center gap-4 py-2">
          <RowText icon={AudioLines} label={label} note={note} />
          {mine && (
            <IconButton
              label={`Remove the track ${label}`}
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
              <IconButton label={`Don’t add ${label}`} icon={X} onClick={job.onCancel} />
            )}
          </div>
          <JobLine job={job} className="mt-1 pl-9" />
        </div>
      ))}
      {add === 'yes' && (
        <label className="flex min-h-14 cursor-pointer items-center gap-4 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-accent-text">
          <RowText icon={Upload} label={NEW_SOUND} note="mp3, m4a, wav, ogg, opus, aac or flac, up to 300 MB" />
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
          <RowText icon={Upload} label={NEW_SOUND} note="This Sang has nowhere to keep them yet" />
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
