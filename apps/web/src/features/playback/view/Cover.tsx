import { t } from '@sang/words';
import { Bookmark, CirclePlay, Library, LoaderCircle, PictureInPicture2, RotateCcw, Tv, VolumeX } from 'lucide-react';
import { type ReactNode, useEffect, useEffectEvent, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { Button } from '@/ui';
import type { Copy } from '../../kept/followCopy.ts';
import type { Playback } from '../playback.ts';
import type { Reason } from '../player/reasons.ts';
import type { Movie } from '../player/state.ts';

/** Shows itself only when it lasts: most waits are over before anyone would read about them. */
function Slowly({ ms, children }: { ms: number; children: ReactNode }) {
  const [now, setNow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setNow(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return now && children;
}

/** Large enough to go around the play button, which may show at the same time. */
const Spinner = ({ size }: { size: number }) => (
  <LoaderCircle
    size={size}
    strokeWidth={size > 40 ? 3 : 2}
    absoluteStrokeWidth
    aria-hidden
    className="animate-spin text-on-film [animation-duration:1.4s]"
  />
);

/** What covers the picture when there is none of it to see: the poster, and that it's coming. Gets no touches.
    `said`: words on the film tell already what it waits for, and on a phone they need the ring's place. */
export function Cover({ playback: { player }, said }: { playback: Playback; said: boolean }) {
  const { mini } = useStage();
  const movie = useStore(player.movie);
  const { view } = useStore(player.room);
  const opening = view?.opening ?? null;
  const poster = movie.opened?.poster ?? movie.film?.thumb ?? null;
  const { stage, on, covered, loading, pct, tap } = movie;
  const away = on === 'tv' || movie.small;
  const hidden = stage === 'opening' || stage === 'failed' || covered || away || (stage === 'none' && opening);
  const comingIn = stage === 'none' && !view;
  const words = opening
    ? t('Opening {title}', { title: opening.title })
    : pct !== null
      ? t('Getting it ready to play here · {pct}%', { pct })
      : null;
  return (
    <div className="pointer-events-none absolute inset-0">
      {hidden && (
        <div data-cover className="absolute inset-0 bg-black">
          {poster && <img src={poster} alt="" className="size-full object-contain opacity-55" />}
        </div>
      )}
      {(stage === 'opening' || (loading && stage === 'on' && !said && !tap) || opening || comingIn) && (
        <Slowly ms={stage === 'on' || comingIn ? 700 : 250} key={stage}>
          <div className="absolute inset-0 grid place-items-center">
            <Spinner size={mini ? 24 : 84} />
            {!mini && words && (
              <p className="words-on-film absolute inset-x-4 top-[calc(50%+48px)] text-center font-semibold text-label">
                {words}
              </p>
            )}
          </div>
        </Slowly>
      )}
    </div>
  );
}

/** On a low picture it stands between the buttons above and those below. */
function Card({ children, title }: { children?: ReactNode; title: string }) {
  return (
    <section
      aria-label={title}
      className="pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-3 px-4 pt-12 pb-14 text-center [@container_(min-height:330px)]:py-4"
    >
      <p className="words-on-film line-clamp-3 max-w-md text-balance font-semibold text-label side:text-body">
        {title}
      </p>
      {/* Three of them fit beside each other on an upright phone when they're only words. */}
      <div className="pointer-events-auto flex flex-wrap justify-center gap-2 [@container_(max-width:480px)]:[&:has(>:nth-child(3))_svg]:hidden">
        {children}
      </div>
    </section>
  );
}

/** The code for it comes with the first film that doesn't play: most do. */
function useCopy(key: string | undefined, broken: Reason | undefined, here: () => void): Copy {
  const [copy, tell] = useState<Copy>({});
  const isHere = useEffectEvent(here);
  useEffect(() => {
    if (!key || !broken) return undefined;
    const gone = new AbortController();
    import('../../kept/followCopy.ts').then(
      ({ followCopy }) => followCopy({ key, broken }, { tell, here: () => isHere(), signal: gone.signal }),
      () => {}, // no connection, so no copy either
    );
    return () => gone.abort();
  }, [key, broken]);
  return copy;
}

/** It doesn't play here. Sang's own copy may: that is one tap, and when the copy is here the film goes on by itself. */
function Failed({ movie: { film, failed }, again, onPick }: { movie: Movie; again: () => void; onPick: () => void }) {
  const copy = useCopy(film?.key, failed?.why, again);
  return (
    <Card title={copy.coming ?? [failed?.text ?? t('This film didn’t load.'), copy.why].filter(Boolean).join(' ')}>
      {!copy.coming && failed?.why !== 'picture' && (
        <Button look="main" small icon={RotateCcw} onClick={again}>
          {t('Try again')}
        </Button>
      )}
      {copy.keep && (
        <Button look="film" small icon={Bookmark} onClick={copy.keep}>
          {/* Where it's narrow the short one shows, and both are read out. */}
          <span className="[@container_(max-width:480px)]:sr-only">{t('Keep a copy in Sang')}</span>
          <span aria-hidden className="hidden [@container_(max-width:480px)]:inline">
            {t('Keep a copy')}
          </span>
        </Button>
      )}
      <Button look="film" small icon={Library} onClick={onPick}>
        {t('Pick another')}
      </Button>
    </Card>
  );
}

/** Whether `CoverButtons` has something to say in the middle of the film. */
export const saysSomething = ({ stage, tap, on, small }: Movie): boolean =>
  stage === 'failed' || tap !== null || on === 'tv' || (small && on === 'video');

/** What someone has to do before the film plays here. Over the place for touches, under the controls. */
export function CoverButtons({ playback: { player }, onPick }: { playback: Playback; onPick: () => void }) {
  const { mini } = useStage();
  const movie = useStore(player.movie);
  const { view } = useStore(player.room);
  if (mini) return null;
  if (movie.stage === 'failed') return <Failed movie={movie} again={player.again} onPick={onPick} />;
  if (movie.tap === 'all')
    return (
      <Card title={view?.playing ? t('It’s playing. Join in') : t('Tap to start')}>
        <Button look="main" icon={CirclePlay} onClick={() => player.do({ do: 'play' })}>
          {t('Play')}
        </Button>
      </Card>
    );
  if (movie.tap === 'sound')
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--foot,0px)+12%)] grid place-items-center">
        {/* A touch goes through it to the film, where any first touch brings the sound. Pressed, it's for keys. */}
        <Button look="film" icon={VolumeX} onClick={() => player.setMuted(false)}>
          {t('Tap for sound')}
        </Button>
      </div>
    );
  if (movie.on === 'tv')
    return (
      <Card title={t('Playing on {tv}', { tv: player.tv?.state.get().name ?? t('the TV') })}>
        <Button look="film" small icon={Tv} onClick={() => player.tv?.leave()}>
          {t('Play here again')}
        </Button>
      </Card>
    );
  if (movie.small && movie.on === 'video')
    return (
      <Card title={t('The film is in the small window')}>
        <Button look="film" small icon={PictureInPicture2} onClick={() => void player.toggleSmall()}>
          {t('Bring it back')}
        </Button>
      </Card>
    );
  return null;
}
