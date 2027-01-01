import { t } from '@sang/words';
import { ArrowDownToLine, Pause } from 'lucide-react';
import { useSelect } from '@/app/useStore.ts';
import { filmsHere } from '../../downloads/device.ts';
import { partHere } from '../../downloads/here.ts';
import type { Player } from '../player/player.ts';

/** How much of the film that is on has been saved on this device. Gone once it's whole. */
export function OnDevice({ player }: { player: Player }) {
  const key = useSelect(player.movie, (m) => m.opened?.key);
  const film = (films: ReturnType<typeof filmsHere.get>) => films?.find((one) => one.key === key);
  const pct = useSelect(filmsHere, (films) => partHere(film(films)));
  const paused = useSelect(filmsHere, (films) => film(films)?.state === 'paused');
  if (pct === null) return null;
  const Icon = paused ? Pause : ArrowDownToLine;
  return (
    <span className="words-on-film numbers flex items-center gap-1 text-small">
      <Icon size={14} aria-hidden />
      <span aria-hidden>{pct}%</span>
      <span className="sr-only">{t('{pct}% of the film is on this device', { pct })}</span>
    </span>
  );
}
