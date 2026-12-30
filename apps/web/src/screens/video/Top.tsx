import { t } from '@sang/words';
import { Play, RotateCcw, Sofa } from 'lucide-react';
import { Button, clock, left, PageTitle, Still, span } from '@/ui';
import type { VideoData, VideoProps } from './Video.tsx';

/** What it is, and the ways to watch it. */
export function Top({ of: v, onPlay, onRoom }: { of: VideoData } & Pick<VideoProps, 'onPlay' | 'onRoom'>) {
  const resumes = Boolean(v.at && v.at > 30 && !v.watched);
  return (
    <div className="mb-8 grid grid-cols-1 items-center gap-6 tablet:flat:grid-cols-2 laptop:grid-cols-2 laptop:gap-9">
      <button
        type="button"
        onClick={() => onPlay('here')}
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
          <Button look="main" icon={Play} onClick={() => onPlay('here')} grow="phone" className="max-side:basis-full">
            {resumes && v.at ? t('Go on from {time}', { time: clock(v.at) }) : t('Play')}
          </Button>
          <Button icon={Sofa} onClick={onRoom} grow="phone">
            {t('Watch in a room')}
          </Button>
          {resumes && (
            <Button icon={RotateCcw} onClick={() => onPlay('start')} grow="phone">
              {t('From the start')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
