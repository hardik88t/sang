import { t } from '@sang/words';
import { useSelect } from '@/app/useStore.ts';
import { device, filmsHere } from '../../downloads/device.ts';
import { partHere } from '../../downloads/here.ts';
import type { Player } from '../player/player.ts';

/** A circle that fills up, 24 px across, with its number in the exact middle, or the mark of a pause. */
function Ring({ pct, paused }: { pct: number; paused: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={24} fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden>
      <circle cx={12} cy={12} r={10.375} strokeOpacity={0.3} />
      <circle
        cx={12}
        cy={12}
        r={10.375}
        pathLength={100}
        strokeLinecap="round"
        strokeDasharray={`${Math.max(3, pct)} 100`}
        transform="rotate(-90 12 12)"
      />
      {paused ? (
        <path d="M10 9v6M14 9v6" strokeWidth={2} />
      ) : (
        <text
          x={12}
          y={12}
          textAnchor="middle"
          dominantBaseline="central"
          fill="currentColor"
          stroke="none"
          fontSize={pct > 99 ? 7.5 : 9.5}
          fontWeight={600}
          className="numbers"
        >
          {pct}
        </text>
      )}
    </svg>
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
