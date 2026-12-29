import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { Button, people } from '@/ui';
import type { Playback } from '../playback.ts';

/** On the film, so it can be read on any picture. */
const Do = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <Button small look="film" onClick={onClick} className="pointer-events-auto h-8">
    {children}
  </Button>
);

/** One line on the film: what it waits for, and the way on. null: it waits for nothing. */
export function useFilmNotice({ player, alone, people: here }: Playback): ReactNode {
  const { view, online } = useStore(player.room);
  const company = useSelect(here, (list) => list.length > 1);
  const me = player.me();
  const pausedHere = useSelect(player.movie, (m) => m.pausedHere);
  const failed = useSelect(player.movie, (m) => m.stage === 'failed' || m.tap === 'all');
  if (!view || failed) return null;
  if (pausedHere)
    return (
      <>
        Paused on this device only
        <Do onClick={() => player.do({ do: 'play' })}>Catch up</Do>
      </>
    );
  if (view.hold)
    return (
      <>
        {view.hold.id === me ? 'You asked to hold on' : `${view.hold.name}: hold on!`}
        <Do onClick={() => player.do({ do: 'release' })}>Go on</Do>
      </>
    );
  if (alone || !online) return null;
  if (view.pausedFor && !view.playing) return `Paused: ${view.pausedFor} lost the connection`;
  if (!view.playing || view.running || !view.waiting.length) return null;
  const others = view.waiting.filter((w) => w.id !== me);
  if (!others.length)
    return (
      <>
        <LoaderCircle size={16} aria-hidden className="animate-spin" />
        {company ? 'The others wait while it loads here' : 'Loading'}
      </>
    );
  const [first] = others;
  const why =
    others.length === 1 && first?.why === 'prepare' && first.pct !== undefined ? ` · ${Math.round(first.pct)}%` : '…';
  return (
    <>
      Waiting for {people(others.map((w) => w.name))}
      {why}
      <Do onClick={() => player.do({ do: 'force' })}>Play anyway</Do>
    </>
  );
}
