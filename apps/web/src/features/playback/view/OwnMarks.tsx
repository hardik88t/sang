import { t } from '@sang/words';
import { type PointerEvent, useEffect } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { clock, useHold } from '@/ui';
import { filmMarks, lookAtMarks, takeMark } from '../marks.ts';
import type { Player } from '../player/player.ts';

/** Your own marks in the film, on its line: a tap goes there, as any other way of moving along it, and a hold takes one
    away. Beside the line itself, in the same box. */
export function OwnMarks({ player, length, seam }: { player: Player; length: number; seam: boolean | undefined }) {
  const film = useSelect(player.room, (r) => r.film?.key ?? null);
  const marks = useStore(filmMarks);
  useEffect(() => {
    if (film) void lookAtMarks(film);
  }, [film]);
  if (!film || marks?.film !== film) return null;
  return marks.at
    .filter((at) => at <= length)
    .map((at) => <Mark key={at} at={at} left={(at / length) * 100} seam={seam} player={player} film={film} />);
}

function Mark({
  at,
  left,
  seam,
  player,
  film,
}: {
  at: number;
  left: number;
  seam: boolean | undefined;
  player: Player;
  film: string;
}) {
  const hold = useHold(
    () => void takeMark(film, at),
    () => player.seek(at),
  );
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    hold.onPointerDown(e);
  };
  return (
    <button
      type="button"
      data-own-touch
      data-own-keys
      aria-label={t('Go to your mark at {time}. Hold to remove it', { time: clock(at) })}
      className={`-translate-x-1/2 absolute z-1 grid w-7 place-items-end justify-center text-[13px] leading-none drop-shadow-[0_1px_2px_rgb(0_0_0/.8)] ${seam ? 'bottom-2 h-5' : 'bottom-[calc(50%+1px)] h-8'}`}
      style={{ left: `${left}%` }}
      {...hold}
      onPointerDown={press}
      onKeyDown={(e) => e.key === 'Delete' && void takeMark(film, at)}
    >
      <span aria-hidden>🔖</span>
    </button>
  );
}
