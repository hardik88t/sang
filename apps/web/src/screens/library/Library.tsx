import { CheckCheck, Download, Film, ListPlus, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useDeferredValue, useMemo } from 'react';
import {
  Button,
  ButtonLink,
  CardBones,
  count,
  Empty,
  type FilmView,
  Filters,
  Grid,
  Heading,
  IconButton,
  List,
  type Loaded,
  type Many,
  type MenuGroups,
  More,
  Page,
  PageState,
  Pick,
  PickBar,
  PickRow,
  PlaylistCard,
  type PlaylistView,
  RowBones,
  SearchField,
  TabLinks,
  usePicking,
  useSteady,
} from '@/ui';

export type LibraryTab = 'playlists' | 'videos' | 'history' | 'shared';
export type LibrarySort = 'new' | 'az' | 'za';
/** All of it is in the address, so Back, reload and a shared link show the same thing. */
export interface LibraryView {
  tab: LibraryTab;
  sort: LibrarySort;
  level: 'any' | 'private' | 'unlisted' | 'public';
  /** Videos: only the ones in no playlist. */
  loose: boolean;
  q: string;
}
export interface LibraryData {
  playlists: readonly PlaylistView[];
  /** The page of videos, history or shared ones that the address asks for. */
  films: readonly FilmView[];
  total: number;
  more?: () => void;
  loadingMore?: boolean;
}
export interface LibraryProps {
  view: LibraryView;
  hrefFor: (change: Partial<LibraryView>) => string;
  onView: (change: Partial<LibraryView>) => void;
  of: Loaded<LibraryData>;
  menuOf: (film: FilmView) => MenuGroups;
  onAdd: () => void;
  onNewPlaylist: () => void;
  /** With many at once. */
  onMany: (what: Many, ids: readonly string[]) => void;
  /** This device can keep films. */
  downloads?: boolean;
}
const NO_FILMS: readonly FilmView[] = [];
const TABS: ReadonlyArray<{ id: LibraryTab; label: string }> = [
  { id: 'playlists', label: 'Playlists' },
  { id: 'videos', label: 'Videos' },
  { id: 'history', label: 'History' },
  { id: 'shared', label: 'Shared' },
];
const NONE: Record<LibraryTab, [string, string]> = {
  playlists: ['No playlists yet', 'Put films in order, or let a playlist follow a Drive folder or a YouTube playlist.'],
  videos: ['No videos yet', 'Every link you play shows up here. You can also add a link yourself.'],
  history: ['Nothing watched yet', 'What you watch is listed here, only for you.'],
  shared: [
    'Nothing shared with you',
    'Playlists and videos that others make public, or send you a link to, are listed here.',
  ],
};

export function Library({ view, hrefFor, onView, of, menuOf, onAdd, onNewPlaylist, onMany, downloads }: LibraryProps) {
  const films = of.state === 'ready' ? of.data.films : NO_FILMS;
  // Hundreds of rows follow a moment after what was tapped or typed, and never hold it up.
  const later = useDeferredValue(films);
  const rows = later.length ? later : films;
  const menu = useSteady(menuOf);
  const picking = usePicking(useMemo(() => films.map((f) => f.id), [films]));
  const q = useDeferredValue(view.q);
  const narrowed = Boolean(q) || view.level !== 'any' || view.loose;
  const many = (what: Many) => () => {
    onMany(what, [...picking.ids]);
    picking.stop();
  };
  // Nothing to look through yet.
  const blank = of.state === 'ready' && !narrowed && !films.length && !of.data.playlists.length;
  const [title, text] = NONE[view.tab];
  const nothing: ReactNode = narrowed ? (
    <Empty
      icon={Film}
      title={q ? `Nothing matches “${q}”` : 'Nothing here like that'}
      action={<Button onClick={() => onView({ q: '', level: 'any', loose: false })}>Show everything</Button>}
    />
  ) : (
    <Empty
      icon={Film}
      title={title}
      action={
        view.tab === 'playlists' ? (
          <>
            <Button look="main" onClick={onNewPlaylist}>
              New playlist
            </Button>
            <ButtonLink href={hrefFor({ tab: 'videos' })}>See your videos</ButtonLink>
          </>
        ) : view.tab === 'videos' ? (
          <Button look="main" onClick={onAdd}>
            Add a link
          </Button>
        ) : undefined
      }
    >
      {text}
    </Empty>
  );
  return (
    <Page
      title="Library"
      actions={
        <>
          <Button icon={Plus} onClick={view.tab === 'playlists' ? onNewPlaylist : onAdd} className="max-side:hidden">
            {view.tab === 'playlists' ? 'New playlist' : 'Add a link'}
          </Button>
          <IconButton
            label={view.tab === 'playlists' ? 'New playlist' : 'Add a link'}
            icon={Plus}
            onClick={view.tab === 'playlists' ? onNewPlaylist : onAdd}
            className="side:hidden"
          />
        </>
      }
    >
      <TabLinks label="Library" current={view.tab} tabs={TABS.map((t) => ({ ...t, href: hrefFor({ tab: t.id }) }))} />
      {!blank && (
        <div className="mt-3 mb-4 side:flex side:items-center side:gap-2">
          <SearchField
            className="side:min-w-40 side:max-w-80 side:flex-1"
            label="Search your Library"
            value={view.q}
            onValue={(v) => onView({ q: v })}
          />
          {view.tab !== 'history' && (
            <Filters className="mt-2 side:mt-0">
              <Pick label="Order" value={view.sort} onChange={(e) => onView({ sort: e.target.value as LibrarySort })}>
                <option value="new">Newest</option>
                <option value="az">A to Z</option>
                <option value="za">Z to A</option>
              </Pick>
              {(view.tab === 'videos' || view.tab === 'playlists') && (
                <Pick
                  label="Who can see it"
                  value={view.level}
                  onChange={(e) => onView({ level: e.target.value as LibraryView['level'] })}
                >
                  <option value="any">Any level</option>
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public</option>
                </Pick>
              )}
              {view.tab === 'videos' && (
                <Button
                  small
                  aria-pressed={view.loose}
                  onClick={() => onView({ loose: !view.loose })}
                  look={view.loose ? 'chosen' : 'plain'}
                >
                  Not in a playlist
                </Button>
              )}
            </Filters>
          )}
        </div>
      )}
      <PageState
        of={of}
        skeleton={
          view.tab === 'playlists' ? (
            <Grid>
              <CardBones n={8} />
            </Grid>
          ) : (
            <RowBones n={8} />
          )
        }
      >
        {(d) => {
          if (view.tab === 'playlists') {
            return d.playlists.length ? (
              <>
                <h2 className="sr-only">Playlists</h2>
                <Grid>
                  {d.playlists.map((l) => (
                    <PlaylistCard key={l.id} list={l} />
                  ))}
                </Grid>
              </>
            ) : (
              nothing
            );
          }
          return (
            <>
              {view.tab === 'shared' && d.playlists.length > 0 && (
                <section className="mb-8">
                  <Heading>Playlists</Heading>
                  <Grid>
                    {d.playlists.map((l) => (
                      <PlaylistCard key={l.id} list={l} />
                    ))}
                  </Grid>
                </section>
              )}
              {d.films.length > 0 ? (
                <>
                  {view.tab === 'shared' && d.playlists.length > 0 ? (
                    <Heading>Videos</Heading>
                  ) : (
                    <h2 className="sr-only">Videos</h2>
                  )}
                  <p className="numbers mb-2 text-muted text-small">{count(d.total, 'video')}</p>
                  <List>
                    {rows.map((f) => (
                      <PickRow
                        key={f.id}
                        film={f}
                        menuOf={menu}
                        picking={picking.rows.on}
                        picked={picking.rows.has(f.id)}
                        onPick={picking.pick}
                      />
                    ))}
                  </List>
                  {d.more && <More onMore={d.more} busy={d.loadingMore} after={rows.length} />}
                </>
              ) : (
                !(view.tab === 'shared' && d.playlists.length) && nothing
              )}
            </>
          );
        }}
      </PageState>
      <PickBar
        picking={picking}
        actions={[
          { label: 'Watched', icon: CheckCheck, onClick: many('watched') },
          { label: 'Playlist', icon: ListPlus, onClick: many('playlist') },
          ...(downloads ? [{ label: 'Download', icon: Download, onClick: many('download') }] : []),
          { label: 'Remove', icon: Trash2, danger: true, onClick: many('remove') },
        ]}
      />
    </Page>
  );
}
