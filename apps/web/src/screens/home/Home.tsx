import { t } from '@sang/words';
import { CloudOff, HardDrive, Link2, Plus, Sofa } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Bone,
  Button,
  ButtonLink,
  CardBones,
  cx,
  FilmCard,
  type FilmView,
  Grid,
  Heading,
  type Icon,
  type Loaded,
  type MenuGroups,
  Notice,
  Page,
  PageState,
  type PlaylistView,
  RoomChip,
  RoomDoor,
  type RoomView,
  Shelf,
  Wordmark,
} from '@/ui';

export interface HomeData {
  /** Busiest first. */
  rooms: readonly RoomView[];
  /** What they were in the middle of, the last one first. */
  going: readonly FilmView[];
  /** The pinned or last used ones, with their first films. */
  playlists: ReadonlyArray<PlaylistView & { films: readonly FilmView[] }>;
  /** Their own that are in no playlist: a link they added a minute ago is here. */
  loose: readonly FilmView[];
  shared: readonly FilmView[];
}
export interface HomeProps {
  of: Loaded<HomeData>;
  /** Films that play with no internet: shown in place of the rest while there is none. */
  downloads: readonly FilmView[];
  menuOf: (film: FilmView) => MenuGroups;
  onNewRoom: () => void;
  onAdd: () => void;
  onJoinByLink: () => void;
  /** Something to know, above it all. */
  notice?: ReactNode;
}

export function Home({ of: all, downloads, menuOf, onNewRoom, notice, ...first }: HomeProps) {
  // Connected to something, but not to Sang: what's here plays all the same.
  const cutOff = all.state === 'loading' ? all.tried : all.state === 'failed' && !all.text;
  const of: typeof all = cutOff && downloads.length ? { state: 'offline' } : all;
  return (
    <Page
      title={t('Home')}
      mark={
        <span className="side:hidden">
          <Wordmark />
        </span>
      }
    >
      {notice}
      <PageState
        of={of}
        skeleton={<HomeBones />}
        offline={<Offline films={downloads} menuOf={menuOf} cutOff={cutOff ? all : null} />}
      >
        {(d) => {
          const live = d.rooms.filter((r) => r.here.length > 0);
          const quiet = d.rooms.filter((r) => r.here.length === 0);
          const films = [d.going, d.playlists, d.loose, d.shared].some((some) => some.length > 0);
          if (!d.rooms.length && !films) return <FirstTime onNewRoom={onNewRoom} {...first} />;
          return (
            <>
              <Live rooms={live} />
              {d.going.length > 0 && (
                <Shelf title={t('Continue')} more={{ href: '/library?tab=history', label: t('you watched') }}>
                  {d.going.map((f, i) => (
                    <FilmCard key={f.id} film={f} menu={menuOf(f)} eager={i < 3} />
                  ))}
                </Shelf>
              )}
              <section className="mb-8">
                <Heading more={d.rooms.length > 5 ? { href: '/rooms', label: t('rooms') } : undefined}>
                  {live.length ? t('Your other rooms') : t('Rooms')}
                </Heading>
                <div className="no-bar -mx-(--edge-x) flex gap-3 overflow-x-auto px-(--edge-x) *:shrink-0 tablet:flex-wrap">
                  {quiet.slice(0, 8).map((r) => (
                    <RoomChip key={r.id} room={r} className="w-60" />
                  ))}
                  <button
                    type="button"
                    onClick={onNewRoom}
                    className="flex w-44 items-center gap-3 rounded-film border border-edge/50 border-dashed p-2.5 font-semibold text-label mouse:hover:bg-surface active:bg-surface"
                  >
                    <span className="grid size-11 place-items-center rounded-emblem bg-raised">
                      <Plus size={20} aria-hidden />
                    </span>
                    {t('New room')}
                  </button>
                </div>
              </section>
              {!films && (
                <section aria-labelledby="ways">
                  <h2 id="ways" className="sr-only">
                    {t('More to start with')}
                  </h2>
                  <ul className="grid max-w-3xl grid-cols-1 gap-3 tablet:grid-cols-2">
                    <MoreWays {...first} />
                  </ul>
                </section>
              )}
              {d.playlists.slice(0, 6).map((l) => (
                <Shelf key={l.id} title={l.name} more={{ href: l.href, label: t('in {name}', { name: l.name }) }}>
                  {l.films.map((f) => (
                    <FilmCard key={f.id} film={f} menu={menuOf(f)} />
                  ))}
                </Shelf>
              ))}
              {d.loose.length > 0 && (
                <Shelf
                  title={t('Your videos')}
                  more={{ href: '/library?tab=videos&loose=true', label: t('your videos in no playlist') }}
                >
                  {d.loose.map((f) => (
                    <FilmCard key={f.id} film={f} menu={menuOf(f)} />
                  ))}
                </Shelf>
              )}
              {d.shared.length > 0 && (
                <Shelf title={t('Shared with you')} more={{ href: '/library?tab=shared', label: t('shared with you') }}>
                  {d.shared.map((f) => (
                    <FilmCard key={f.id} film={f} menu={menuOf(f)} />
                  ))}
                </Shelf>
              )}
            </>
          );
        }}
      </PageState>
    </Page>
  );
}

/** Rooms with people in them come before everything: it's what only Sang has. */
function Live({ rooms }: { rooms: readonly RoomView[] }) {
  const [a, ...rest] = rooms;
  if (!a) return null;
  if (!rest.length) {
    return (
      <section className="mb-9">
        <h2 className="sr-only">{t('Live now')}</h2>
        <RoomDoor room={a} big className="max-w-3xl flat:max-w-[108dvh]" />
      </section>
    );
  }
  return (
    <section
      aria-labelledby="live"
      className={cx(
        'no-bar -mx-(--edge-x) -my-8 mb-1 grid snap-x snap-mandatory scroll-px-(--edge-x) auto-cols-[min(88vw,640px)] grid-flow-col gap-4 overflow-x-auto px-(--edge-x) py-8 *:snap-start',
        // On a phone's side the whole card stays in sight, its button too.
        'flat:auto-cols-[min(88vw,108dvh)] laptop:auto-cols-fr',
      )}
    >
      <h2 id="live" className="sr-only">
        {t('Live now')}
      </h2>
      {rooms.slice(0, 3).map((r, i) => (
        <RoomDoor key={r.id} room={r} big={i === 0} />
      ))}
    </section>
  );
}

function Way({
  icon: IconOf,
  title,
  children,
  action,
}: {
  icon: Icon;
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <li className="flex flex-col items-start gap-3 rounded-film bg-surface p-5">
      <span className="grid size-11 place-items-center rounded-full bg-raised">
        <IconOf size={22} aria-hidden />
      </span>
      <div className="flex-1">
        <h3 className="font-voice text-heading">{title}</h3>
        <p className="mt-0.5 text-label text-muted">{children}</p>
      </div>
      {action}
    </li>
  );
}

type Ways = Pick<HomeProps, 'onAdd' | 'onJoinByLink'>;
/** These stay until there are films to show. */
const MoreWays = ({ onAdd, onJoinByLink }: Ways) => (
  <>
    <Way icon={HardDrive} title={t('Bring your films')} action={<Button onClick={onAdd}>{t('Add a link')}</Button>}>
      {t('A Drive folder, a YouTube video or playlist, or a link to a video.')}
    </Way>
    <Way
      icon={Link2}
      title={t('Join a friend')}
      action={<Button onClick={onJoinByLink}>{t('Paste their link')}</Button>}
    >
      {t('Someone sent you a room? Open it here.')}
    </Way>
  </>
);

/** Nobody is new for long, so this is one screen with three ways in, not a tour. */
function FirstTime({ onNewRoom, ...others }: { onNewRoom: () => void } & Ways) {
  return (
    <section className="mx-auto max-w-4xl py-4 side:py-10">
      <h2 className="text-balance font-voice text-display">{t('Films, together, wherever everyone is.')}</h2>
      <p className="mt-2 max-w-prose text-body text-muted">
        {t('A room keeps everyone on the same second of the same film. You talk, react and laugh in it.')}
      </p>
      <ul className="mt-6 grid grid-cols-1 gap-3 tablet:grid-cols-3">
        <Way
          icon={Sofa}
          title={t('Make a room')}
          action={
            <Button look="main" onClick={onNewRoom}>
              {t('New room')}
            </Button>
          }
        >
          {t('Then send its link to whoever should come.')}
        </Way>
        <MoreWays {...others} />
      </ul>
    </section>
  );
}

function Offline({
  films,
  menuOf,
  cutOff,
}: {
  films: readonly FilmView[];
  menuOf: HomeProps['menuOf'];
  /** It's Sang that can't be reached. */
  cutOff: HomeProps['of'] | null;
}) {
  return (
    <>
      <Notice
        className="mb-6"
        action={
          cutOff ? (
            <Button
              small
              busy={cutOff.state !== 'failed' || cutOff.busy}
              onClick={cutOff.state === 'failed' ? cutOff.retry : undefined}
            >
              {t('Try again')}
            </Button>
          ) : (
            <ButtonLink small href="/you/downloads">
              {t('Downloads')}
            </ButtonLink>
          )
        }
      >
        {cutOff ? t('Sang can’t be reached.') : t('You’re offline.')}{' '}
        {films.length
          ? t('These films are on this device, so they play anyway.')
          : t('Films you download play without internet too.')}
      </Notice>
      {films.length > 0 ? (
        <Grid>
          <h2 className="sr-only">{t('On this device')}</h2>
          {films.map((f) => (
            <FilmCard key={f.id} film={f} menu={menuOf(f)} />
          ))}
        </Grid>
      ) : (
        <p className="flex items-center gap-2 text-label text-muted">
          <CloudOff size={18} aria-hidden /> {t('Nothing is downloaded on this device yet.')}
        </p>
      )}
    </>
  );
}

const HomeBones = () => (
  <>
    <Bone round="film" className="mb-9 aspect-video max-w-3xl" />
    <Bone className="mb-4 h-5 w-32" />
    <div className="-mx-(--edge-x) mb-8 grid auto-cols-[min(58vw,232px)] grid-flow-col gap-3 overflow-hidden px-(--edge-x) tablet:gap-4">
      <CardBones n={6} />
    </div>
    <Bone className="mb-4 h-5 w-24" />
    <div className="flex gap-3 overflow-hidden">
      {['a', 'b', 'c', 'd'].map((n) => (
        <div key={n} className="flex w-60 shrink-0 items-center gap-3 p-2.5">
          <Bone round="emblem" className="size-11" />
          <Bone className="h-3.5 w-28" />
        </div>
      ))}
    </div>
  </>
);
