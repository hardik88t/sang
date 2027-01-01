import { t } from '@sang/words';
import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { Button, people } from '@/ui';
import { useNextEpisode } from '../../queue/useNextEpisode.ts';
import type { Playback } from '../playback.ts';
import { pausedWords } from './paused.ts';

/** On the film, so it can be read on any picture. On an upright phone at the far end, past the pause button. */
const Do = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <Button small look="film" onClick={onClick} className="pointer-events-auto ml-auto h-8 shrink-0">
    {children}
  </Button>
);

/** One line on the film: what it waits for, and the way on. null: it waits for nothing. */
export function useFilmNotice({ player, alone, people: here, reasons }: Playback): ReactNode {
  const { view, online } = useStore(player.room);
  const company = useSelect(here, (list) => list.length > 1);
  const whys = useStore(reasons);
  const me = player.me();
  const away = view?.playing ? null : (view?.pausedFor ?? null);
  const paused = useSelect(here, (list) => (away && me ? pausedWords(away, list, me) : null));
  const pausedHere = useSelect(player.movie, (m) => m.pausedHere);
  const next = useNextEpisode(player);
  const failed = useSelect(player.movie, (m) => m.stage === 'failed' || m.tap === 'all');
  if (!view || failed) return null;
  if (!online)
    return away ? (
      <>
        {t('You’re offline, and the others wait')}
        <Do onClick={() => player.do({ do: 'play' })}>{t('Go on')}</Do>
      </>
    ) : null;
  if (pausedHere)
    return (
      <>
        {t('Paused on this device only')}
        <Do onClick={() => player.do({ do: 'play' })}>{t('Catch up')}</Do>
      </>
    );
  if (view.hold)
    return (
      <>
        {view.hold.id === me ? t('You asked to hold on') : t('{name}: hold on!', { name: view.hold.name })}
        <Do onClick={() => player.do({ do: 'release' })}>{t('Go on')}</Do>
      </>
    );
  if (next)
    return (
      <>
        <span className="min-w-0 truncate">{t('Next: {title}', { title: next.title })}</span>
        <Do onClick={() => player.ask({ do: 'put', item: next, play: true })}>{t('Play it')}</Do>
      </>
    );
  if (alone) return null;
  if (paused)
    return (
      <>
        {paused}
        <Do onClick={() => player.do({ do: 'play' })}>{t('Go on')}</Do>
      </>
    );
  if (!view.playing || view.running || !view.waiting.length) return null;
  const others = view.waiting.filter((w) => w.id !== me);
  if (!others.length)
    return (
      <>
        <LoaderCircle size={16} aria-hidden className="animate-spin" />
        {company ? t('Loading here. The others wait') : t('Loading')}
      </>
    );
  const [first] = others;
  // Said when it's the same for all of them: one line has no room for more.
  const reason = first?.why === 'load' && whys[first.id];
  const why =
    others.length === 1 && first?.why === 'prepare' && first.pct !== undefined
      ? ` · ${Math.round(first.pct)}%`
      : reason && others.every((w) => w.why === 'load' && whys[w.id] === reason)
        ? `: ${reason}`
        : '…';
  return (
    <>
      {t('Waiting for {names}', { names: people(others.map((w) => w.name)) })}
      {why}
      <Do onClick={() => player.do({ do: 'force' })}>{t('Play anyway')}</Do>
    </>
  );
}
