import { CheckCheck, Download, GripVertical, ListPlus, Play, Plus, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bone,
  Button,
  count,
  cx,
  Empty,
  FilmRow,
  type FilmView,
  JobLine,
  type JobView,
  LEVEL,
  type Level,
  type Loaded,
  type MenuGroups,
  MoreMenu,
  Notice,
  Page,
  PageState,
  PageTitle,
  PickBar,
  PlaylistCover,
  type PlaylistView,
  RowBones,
  span,
  Tick,
  usePicking,
  useRowDrag,
} from '@/ui';

export interface PlaylistData extends PlaylistView {
  films: readonly FilmView[];
  mine: boolean;
  by?: string;
  level: Level;
  /** It follows a Drive folder, a YouTube playlist or a zip: changed there, not here. */
  follows?: { what: string; note?: string; checking?: boolean };
  /** Seconds, all together. */
  length?: number;
  /** Being unpacked, or downloaded whole. */
  job?: JobView;
  more?: () => void;
  loadingMore?: boolean;
}
export interface PlaylistProps {
  of: Loaded<PlaylistData | null>;
  back?: { href: string; label: string };
  menu: MenuGroups;
  menuOf: (film: FilmView) => MenuGroups;
  onPlay: (how: 'all' | 'shuffle') => void;
  onAdd: () => void;
  onRefresh: () => void;
  /** Left out where nothing can be saved on the device. */
  onDownload?: () => void;
  onLevel: () => void;
  onMove: (from: number, to: number) => void;
  onMany: (what: 'watched' | 'playlist' | 'remove', ids: readonly string[]) => void;
}

export function Playlist({
  of,
  back = { href: '/library', label: 'Library' },
  menu,
  menuOf,
  onPlay,
  onAdd,
  onRefresh,
  onDownload,
  onLevel,
  onMove,
  onMany,
}: PlaylistProps) {
  const data = of.state === 'ready' ? of.data : null;
  const films = data?.films ?? [];
  const [sorting, setSorting] = useState(false);
  const picking = usePicking(useMemo(() => films.map((f) => f.id), [films]));
  const drag = useRowDrag({
    count: films.length,
    row: () => document.querySelector<HTMLElement>('[data-row]')?.offsetHeight ?? 80,
    scroller: () => document.scrollingElement as HTMLElement | null,
    edge: [90, 110],
    onMove,
  });
  const many = (what: 'watched' | 'playlist' | 'remove') => () => {
    onMany(what, [...picking.ids]);
    picking.stop();
  };
  return (
    <Page
      title={data?.name ?? 'Playlist'}
      hero
      back={back}
      actions={data && <MoreMenu name={data.name} groups={menu} className="-mr-2.5 side:mr-0" />}
    >
      <PageState of={of} skeleton={<PlaylistBones />}>
        {(d) =>
          !d ? (
            <Empty
              title="There’s no playlist here"
              action={
                <Button look="main" onClick={() => history.back()}>
                  Go back
                </Button>
              }
            >
              It was deleted, or it’s private.
            </Empty>
          ) : (
            <div className="laptop:grid laptop:grid-cols-[320px_1fr] laptop:gap-10">
              <div className="mb-6 laptop:sticky laptop:top-8 laptop:self-start">
                <PlaylistCover name={d.name} posters={d.posters} className="mb-4 max-laptop:max-w-sm" />
                <PageTitle>{d.name}</PageTitle>
                <p className="mt-1 text-label text-muted">
                  {count(d.videos, 'video')}
                  {d.length ? ` · ${span(d.length)}` : ''}
                  {d.by && ` · by ${d.by}`}
                </p>
                <div className="mt-4 flex gap-2">
                  <Button
                    look="main"
                    icon={Play}
                    disabled={!films.length}
                    onClick={() => onPlay('all')}
                    className="flex-1"
                  >
                    Play all
                  </Button>
                  <Button
                    icon={Shuffle}
                    disabled={films.length < 2}
                    onClick={() => onPlay('shuffle')}
                    className="flex-1"
                  >
                    Shuffle
                  </Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {d.follows ? (
                    <Button small icon={RefreshCw} busy={d.follows.checking} onClick={onRefresh}>
                      Look for new ones
                    </Button>
                  ) : (
                    d.mine && (
                      <Button small icon={Plus} onClick={onAdd}>
                        Add videos
                      </Button>
                    )
                  )}
                  {onDownload && (
                    <Button small icon={Download} disabled={!films.length} onClick={onDownload}>
                      Download
                    </Button>
                  )}
                  {d.mine && (
                    <Button small icon={LEVEL[d.level].icon} onClick={onLevel}>
                      {LEVEL[d.level].label}
                    </Button>
                  )}
                </div>
                {d.job && <JobLine job={d.job} className="mt-4 rounded-film bg-surface p-4" />}
                {d.follows && (
                  <p className="mt-4 text-muted text-small">
                    Shows what’s in its {d.follows.what}, so change it there. {d.follows.note}
                  </p>
                )}
              </div>
              <div className="min-w-0">
                {films.length === 0 ? (
                  <Empty
                    title="Nothing here yet"
                    action={
                      d.mine && !d.follows ? (
                        <Button look="main" onClick={onAdd}>
                          Add videos
                        </Button>
                      ) : undefined
                    }
                  >
                    {d.follows
                      ? `Its ${d.follows.what} has no videos in it.`
                      : 'Pick some from your Library, or paste a link.'}
                  </Empty>
                ) : (
                  <>
                    {d.mine && !d.follows && films.length > 1 && (
                      <div className="mb-1 flex justify-end">
                        <Button small look="quiet" aria-pressed={sorting} onClick={() => setSorting((v) => !v)}>
                          {sorting ? 'Done' : 'Reorder'}
                        </Button>
                      </div>
                    )}
                    {sorting && (
                      <Notice className="mb-2">Move a video by its handle, or with the arrow keys on it.</Notice>
                    )}
                    <h2 className="sr-only">Videos</h2>
                    <ol>
                      {films.map((f, i) => (
                        <FilmRow
                          key={f.id}
                          data-row
                          film={f}
                          menu={sorting ? undefined : menuOf(f)}
                          picked={picking.has(f.id)}
                          lead={picking.on ? <Tick on={picking.has(f.id)} /> : undefined}
                          onPick={picking.on ? () => picking.toggle(f.id) : undefined}
                          onHold={sorting ? undefined : () => picking.toggle(f.id)}
                          style={
                            drag.dragging >= 0
                              ? {
                                  translate: `0 ${drag.shift(i)}px`,
                                  transition: drag.dragging === i ? 'none' : 'translate var(--quick)',
                                  zIndex: drag.dragging === i ? 2 : undefined,
                                }
                              : undefined
                          }
                          className={cx(drag.dragging === i && 'bg-raised shadow-float')}
                          tail={
                            sorting && (
                              <button
                                type="button"
                                aria-label={`Move ${f.title}, number ${i + 1} of ${films.length}`}
                                className="z-1 grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted"
                                onPointerDown={(e) => drag.handle.down(e, i)}
                                onPointerMove={drag.handle.move}
                                onPointerUp={drag.handle.up}
                                onPointerCancel={drag.handle.cancel}
                                onKeyDown={(e) => drag.handle.key(e, i)}
                              >
                                <GripVertical size={20} aria-hidden />
                              </button>
                            )
                          }
                        />
                      ))}
                    </ol>
                    {d.more && (
                      <div className="mt-6 flex justify-center">
                        <Button busy={d.loadingMore} onClick={d.more}>
                          Show more
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )
        }
      </PageState>
      <PickBar
        picking={picking}
        actions={[
          { label: 'Watched', icon: CheckCheck, onClick: many('watched') },
          { label: 'Playlist', icon: ListPlus, onClick: many('playlist') },
          ...(data?.mine && !data.follows ? [{ label: 'Take out', icon: Trash2, onClick: many('remove') }] : []),
        ]}
      />
    </Page>
  );
}

const PlaylistBones = () => (
  <div className="laptop:grid laptop:grid-cols-[320px_1fr] laptop:gap-10">
    <div className="mb-6">
      <Bone className="aspect-video rounded-film max-laptop:max-w-sm" />
      <Bone className="mt-5 h-8 w-3/4" />
      <Bone className="mt-3 h-3.5 w-1/3" />
      <div className="mt-5 flex gap-2">
        <Bone className="h-(--control) flex-1 rounded-full" />
        <Bone className="h-(--control) flex-1 rounded-full" />
      </div>
    </div>
    <div>
      <RowBones n={6} />
    </div>
  </div>
);
