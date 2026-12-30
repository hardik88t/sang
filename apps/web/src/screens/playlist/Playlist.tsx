import { t } from '@sang/words';
import { CheckCheck, Download, ListPlus, Pause, Play, Plus, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import {
  Bone,
  Button,
  count,
  Empty,
  type FilmView,
  Heading,
  LEVEL,
  type Level,
  type Loaded,
  type Many,
  type MenuGroups,
  More,
  MoreMenu,
  Notice,
  Page,
  PageState,
  PageTitle,
  PickBar,
  PickRow,
  PlaylistCover,
  type PlaylistView,
  RowBones,
  span,
  usePicking,
  useRowDrag,
  useSteady,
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
  /** All of it, on this device. Null where nothing of it can be. */
  download: { label: string; coming: boolean; onPress: () => void } | null;
  /** Only its owner says who sees it. */
  onLevel?: () => void;
  onMove: (from: number, to: number) => void;
  onMany: (what: Many, ids: readonly string[]) => void;
  /** This device can keep films. */
  downloads?: boolean;
}

const NO_FILMS: readonly FilmView[] = [];

export function Playlist({
  of,
  back = { href: '/library', label: t('Library') },
  menu,
  menuOf,
  onPlay,
  onAdd,
  onRefresh,
  download,
  onLevel,
  onMove,
  onMany,
  downloads,
}: PlaylistProps) {
  const data = of.state === 'ready' ? of.data : null;
  const films = data?.films ?? NO_FILMS;
  const [sorting, setSorting] = useState(false);
  // Hundreds of rows follow a moment after what was tapped. One that was moved is in its new place at once.
  const later = useDeferredValue(films);
  const rows = sorting || !later.length ? films : later;
  const menuFor = useSteady(menuOf);
  const picking = usePicking(useMemo(() => films.map((f) => f.id), [films]));
  const drag = useRowDrag({
    count: films.length,
    row: () => document.querySelector<HTMLElement>('[data-row]')?.offsetHeight ?? 80,
    scroller: () => document.scrollingElement as HTMLElement | null,
    edge: [90, 110],
    onMove,
  });
  const many = (what: Many) => () => {
    onMany(what, [...picking.ids]);
    picking.stop();
  };
  return (
    <Page
      title={data?.name ?? t('Playlist')}
      hero
      back={back}
      actions={data && <MoreMenu name={data.name} groups={menu} className="-mr-2.5 side:mr-0" />}
    >
      <PageState of={of} skeleton={<PlaylistBones />}>
        {(d) =>
          !d ? (
            <Empty
              title={t('There’s no playlist here')}
              action={
                <Button look="main" onClick={() => history.back()}>
                  {t('Go back')}
                </Button>
              }
            >
              {t('It was deleted, or it’s private.')}
            </Empty>
          ) : (
            <div className="gap-6 tablet:flat:grid tablet:flat:grid-cols-[280px_1fr] laptop:grid laptop:grid-cols-[336px_1fr] laptop:gap-10">
              <div className="mb-6 laptop:sticky laptop:top-8 laptop:self-start">
                <PlaylistCover name={d.name} posters={d.posters} className="mb-4 max-laptop:max-w-sm flat:max-w-44" />
                <PageTitle>{d.name}</PageTitle>
                <p className="mt-1 text-label text-muted">
                  {count(d.videos, 'video')}
                  {d.length ? ` · ${span(d.length)}` : ''}
                  {d.by && ` · ${t('by {owner}', { owner: d.by })}`}
                </p>
                <div className="mt-4 flex gap-2">
                  <Button look="main" icon={Play} disabled={!films.length} onClick={() => onPlay('all')} grow>
                    {t('Play all')}
                  </Button>
                  <Button icon={Shuffle} disabled={films.length < 2} onClick={() => onPlay('shuffle')} grow>
                    {t('Shuffle')}
                  </Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {d.follows ? (
                    <Button small icon={RefreshCw} busy={d.follows.checking} onClick={onRefresh}>
                      {t('Look for new ones')}
                    </Button>
                  ) : (
                    d.mine && (
                      <Button small icon={Plus} onClick={onAdd} aria-label={t('Add videos')}>
                        {t('Add')}
                      </Button>
                    )
                  )}
                  {download && (
                    <Button small icon={download.coming ? Pause : Download} onClick={download.onPress}>
                      {download.label}
                    </Button>
                  )}
                  {onLevel && (
                    <Button small icon={LEVEL[d.level].icon} onClick={onLevel}>
                      {t(LEVEL[d.level].label)}
                    </Button>
                  )}
                </div>
                {d.follows && (
                  <p className="mt-4 text-muted text-small">
                    {t('Shows what’s in its {source}, so change it there.', { source: d.follows.what })}{' '}
                    {d.follows.note}
                  </p>
                )}
              </div>
              <div className="min-w-0">
                {films.length === 0 ? (
                  <Empty
                    title={t('Nothing here yet')}
                    action={
                      d.mine && !d.follows ? (
                        <Button look="main" onClick={onAdd}>
                          {t('Add videos')}
                        </Button>
                      ) : undefined
                    }
                  >
                    {d.follows
                      ? t('Its {source} has no videos in it.', { source: d.follows.what })
                      : t('Pick some from your Library, or paste a link.')}
                  </Empty>
                ) : (
                  <>
                    <Heading
                      action={
                        d.mine &&
                        !d.follows &&
                        films.length > 1 && (
                          <Button small look="quiet" aria-pressed={sorting} onClick={() => setSorting((v) => !v)}>
                            {sorting ? t('Done') : t('Reorder')}
                          </Button>
                        )
                      }
                    >
                      {t('Videos')}
                    </Heading>
                    {sorting && (
                      <Notice className="mb-2">{t('Move a video by its handle, or with the arrow keys on it.')}</Notice>
                    )}
                    <ol data-moving={drag.dragging >= 0 || undefined}>
                      {rows.map((f, i) => (
                        <PickRow
                          key={f.id}
                          film={f}
                          menuOf={menuFor}
                          picking={picking.rows.on}
                          picked={picking.rows.has(f.id)}
                          onPick={picking.pick}
                          {...(sorting && {
                            handle: drag.handle,
                            i,
                            of: rows.length,
                            held: drag.dragging === i,
                            shift: drag.shift(i),
                          })}
                        />
                      ))}
                    </ol>
                    {d.more && <More onMore={d.more} busy={d.loadingMore} after={rows.length} />}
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
          { label: t('Watched'), icon: CheckCheck, onClick: many('watched') },
          { label: t('Playlist'), icon: ListPlus, onClick: many('playlist') },
          ...(downloads ? [{ label: t('Download'), icon: Download, onClick: many('download') }] : []),
          ...(data?.mine && !data.follows ? [{ label: t('Take out'), icon: Trash2, onClick: many('remove') }] : []),
        ]}
      />
    </Page>
  );
}

const PlaylistBones = () => (
  <div className="gap-6 tablet:flat:grid tablet:flat:grid-cols-[280px_1fr] laptop:grid laptop:grid-cols-[336px_1fr] laptop:gap-10">
    <div className="mb-6">
      <Bone round="film" className="aspect-video max-laptop:max-w-sm" />
      <Bone className="mt-5 h-8 w-3/4" />
      <Bone className="mt-3 h-3.5 w-1/3" />
      <div className="mt-5 flex gap-2">
        <Bone round="full" className="h-(--control) flex-1" />
        <Bone round="full" className="h-(--control) flex-1" />
      </div>
    </div>
    <div>
      <RowBones n={6} />
    </div>
  </div>
);
