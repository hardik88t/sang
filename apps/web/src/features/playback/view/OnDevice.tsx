import { t } from '@sang/words';
import { Pause } from 'lucide-react';
import { useSelect } from '@/app/useStore.ts';
import { device, filmsHere } from '../../downloads/device.ts';
import { partHere } from '../../downloads/here.ts';
import type { Player } from '../player/player.ts';

const SIZE = 24;
const LINE = 1.75;
const R = SIZE / 2 - 0.75 - LINE / 2;
const ROUND = 2 * Math.PI * R;

/** A circle that fills up, with its number in the exact middle, or the mark of a pause. */
function Ring({ pct, paused }: { pct: number; paused: boolean }) {
  const circle = { cx: SIZE / 2, cy: SIZE / 2, r: R, fill: 'none', stroke: 'currentColor', strokeWidth: LINE };
  return (
    <span aria-hidden className="relative grid size-6 place-items-center">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90 absolute inset-0 size-full" aria-hidden>
        <circle {...circle} strokeOpacity={0.3} />
        <circle
          {...circle}
          strokeLinecap="round"
          strokeDasharray={ROUND}
          strokeDashoffset={ROUND * (1 - Math.max(0.03, pct / 100))}
          className="transition-[stroke-dashoffset] duration-300"
        />
      </svg>
      {paused ? (
        <Pause size={10} fill="currentColor" className="relative" aria-hidden />
      ) : (
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="relative size-6" aria-hidden>
          <text
            x={SIZE / 2}
            y={SIZE / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fill="currentColor"
            fontSize={pct > 99 ? 7.5 : 9.5}
            fontWeight={600}
            className="numbers"
          >
            {pct}
          </text>
        </svg>
      )}
    </span>
  );
}

/** How much of the film that is on has been saved on this device. A tap stops that, and another goes on. Gone once it's whole. */
export function OnDevice({ player }: { player: Player }) {
  const key = useSelect(player.movie, (m) => m.opened?.key);
  const film = (films: ReturnType<typeof filmsHere.get>) => films?.find((one) => one.key === key);
  const pct = useSelect(filmsHere, (films) => partHere(film(films)));
  const paused = useSelect(filmsHere, (films) => film(films)?.state === 'paused');
  if (pct === null || !key) return null;
  const here = t('{pct}% of the film is on this device', { pct });
  const label = `${here}. ${paused ? t('Carry on downloading') : t('Pause the download')}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => void (paused ? device.resume(key) : device.pause(key))}
      className="tap words-on-film grid size-11 place-items-center rounded-full transition-colors duration-(--press) active:bg-white/15 mouse:hover:bg-white/15"
    >
      <Ring pct={pct} paused={paused} />
    </button>
  );
}
