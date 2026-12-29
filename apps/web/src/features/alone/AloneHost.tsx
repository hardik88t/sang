import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { Library, ListVideo, LoaderCircle, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { native } from '@/app/native.ts';
import { meQuery } from '@/app/queries.ts';
import { type AloneFilm, type AloneSession, currentAlone, stopAlone } from '@/app/room.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { FilmButton } from '@/screens/room/Controls.tsx';
import { RoomFrame } from '@/screens/room/RoomFrame.tsx';
import { useStage } from '@/screens/room/stage.ts';
import { Button, ButtonLink, later } from '@/ui';
import { useDownloadLine } from '../downloads/useDownloadLine.ts';
import { useSmallWindow } from '../phone/useSmallWindow.ts';
import type { Player } from '../playback/player/player.ts';
import { useFilm } from '../playback/view/useFilm.tsx';
import { aloneMenu } from './menu.ts';

const Together = later(async () => (await import('./Together.tsx')).Together);

/** The film someone watches alone, drawn beside the pages: whole on its own address, small in a corner on every other. */
export function AloneHost() {
  const session = useStore(currentAlone);
  return session && <Alone session={session} />;
}

function Alone({ session }: { session: AloneSession }) {
  const { playback } = session;
  const router = useRouter();
  const navigate = useNavigate();
  const path = useLocation({ select: (location) => location.pathname });
  const mini = !path.startsWith('/watch/');
  const now = useStore(session.film);
  const me = useQuery(meQuery).data?.viewer?.username ?? '';
  const [together, setTogether] = useState(false);
  const open = () => void navigate({ to: '/watch/$key', params: { key: now.key }, search: {} });

  // The queue moved on: the address says what is on, so that loading the page again brings the same film.
  // Only then. When the address changes first, someone picked another film, and it isn't on yet.
  useEffect(() => {
    const { film } = session;
    return film.subscribe(() => {
      const { is, key } = film.get();
      const { pathname } = router.state.location;
      if (is === 'on' && pathname.startsWith('/watch/') && pathname !== `/watch/${key}`)
        void navigate({ to: '/watch/$key', params: { key }, search: {}, replace: true });
    });
  }, [session, router, navigate]);
  // Nothing plays in the corner, so nothing is there.
  useEffect(() => {
    if (mini && now.is === 'failed') stopAlone();
  }, [mini, now]);
  useEffect(() => {
    if (mini) setTogether(false);
  }, [mini]);

  const small = () => (router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' }));
  const stop = () => {
    stopAlone();
    if (!mini) small();
  };
  const film = useFilm({
    playback,
    native: native(),
    me,
    onSmall: small,
    empty: () => <Nothing film={now} onAgain={() => session.play({ key: now.key })} />,
    buttons: <QueueButton player={playback.player} />,
  });
  const download = useDownloadLine(playback.player);
  const overApps = useSmallWindow(film.slots.running);
  return (
    <>
      <RoomFrame
        room={null}
        {...film.slots}
        mini={mini}
        alone={overApps}
        menu={aloneMenu({
          addVideos: film.does.addVideos,
          download,
          together: () => setTogether(true),
          settings: () => void navigate({ to: '/you/settings' }),
          stop,
        })}
        over={film.over}
        side={{ queue: film.queue }}
        onSmall={small}
        onOpen={open}
        onLeave={stop}
        onShare={() => setTogether(true)}
      />
      {film.sheets}
      <Together open={together} onClose={() => setTogether(false)} session={session} />
    </>
  );
}

/** Before there is a film, or instead of one. */
function Nothing({ film, onAgain }: { film: AloneFilm; onAgain: () => void }) {
  return (
    <div className="grid size-full place-content-center justify-items-center gap-3 p-4 text-center">
      {film.is === 'failed' ? (
        <>
          <p className="max-w-md font-semibold text-label text-on-film side:text-body">{film.text}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button look="main" small icon={RotateCcw} onClick={onAgain}>
              Try again
            </Button>
            <ButtonLink look="film" small icon={Library} href="/library">
              Library
            </ButtonLink>
          </div>
        </>
      ) : (
        <LoaderCircle
          size={44}
          aria-label="Opening the film"
          className="animate-spin text-on-film opacity-100 transition-opacity delay-300 duration-(--enter) [animation-duration:1.4s] starting:opacity-0"
        />
      )}
    </div>
  );
}

function QueueButton({ player }: { player: Player }) {
  const { layout, side, setSide } = useStage();
  const waiting = useSelect(player.room, (r) => r.queue?.items.length ?? 0);
  if (layout === 'upright') return null; // it's right under the film
  return (
    <FilmButton
      label={waiting ? `Queue, ${waiting} waiting` : 'Queue'}
      icon={ListVideo}
      on={side === 'queue'}
      onClick={() => setSide(side === 'queue' ? null : 'queue')}
    />
  );
}
