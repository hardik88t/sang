import { t } from '@sang/words';
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { clock as clockText, cx, later } from '@/ui';
import { filmsHere } from '../../downloads/device.ts';
import { barKey, barParts, barText, chapterAt, placeAt } from '../hands/bar.ts';
import type { Playback } from '../playback.ts';

const OwnMarks = later(async () => (await import('./OwnMarks.tsx')).OwnMarks);
const SeekPicture = later(async () => (await import('./SeekPicture.tsx')).SeekPicture);

const PULLED_PX = 8;

/**
 * The film's line. Moving along it moves nobody: letting go does, for everyone. `seam`: it lies on the film's lower
 * edge on an upright phone, always there and always at the same height. Between the buttons above it and the room's
 * name below, a finger has 24 px for it (and can pull anywhere on the film). While the controls are away a tap only brings them.
 */
export function SeekBar({ playback, seam, marks }: { playback: Playback; seam?: boolean; marks?: ReactNode }) {
  const { player, look } = playback;
  const length = useSelect(player.clock, (c) => c.length);
  const loaded = useSelect(player.clock, (c) => c.loaded);
  const live = useSelect(player.movie, (m) => m.live);
  const film = useSelect(player.movie, (m) => m.opened);
  const chapters = film?.chapters;
  // On this device, so it plays without a connection. In bytes, which is near enough to where it is in the film.
  const saved = useSelect(filmsHere, (films) => films?.find((one) => one.key === film?.key && one.size));
  const { finding } = useStore(look);
  const [hover, setHover] = useState<number | null>(null); // a mouse's
  const bar = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const down = useRef<number | null>(null); // where a finger came down that hasn't said yet what it wants
  const { awake, wake } = useStage();

  // Drawn past React: it moves four times a second for hours.
  useEffect(() => {
    const show = () => {
      const el = bar.current;
      if (!el || !length) return;
      const at = look.get().finding ?? player.clock.get().time;
      el.style.setProperty('--at', String(Math.max(0, Math.min(1, at / length))));
      const now = String(Math.round(at));
      if (el.ariaValueNow === now) return;
      el.ariaValueNow = now;
      el.ariaValueText = barText(at, length, chapterAt(chapters ?? [], at));
    };
    show();
    const off = [player.clock.subscribe(show), look.subscribe(show)];
    return () => {
      for (const stop of off) stop();
    };
  }, [player, look, length, chapters]);

  if (!length || live) return null;
  const at = (e: PointerEvent) => placeAt(e.clientX, (bar.current as HTMLElement).getBoundingClientRect(), length);
  const go = () => {
    dragging.current = false;
    const to = look.get().finding;
    look.set({ finding: null });
    if (to !== null) player.seek(to);
  };
  const shown = finding ?? hover;
  const chapter = shown === null ? undefined : chapterAt(chapters ?? [], shown);
  const parts = (ranges: Parameters<typeof barParts>[0], of: number, colour: string) =>
    barParts(ranges, of).map(({ left, width }) => (
      <span key={left} className={cx('absolute inset-y-0', colour)} style={{ left: `${left}%`, width: `${width}%` }} />
    ));
  return (
    <div className={cx('relative', seam ? 'h-6' : 'h-5 touch:-mt-1 touch:-mb-3 touch:h-11')}>
      <div
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label={t('Place in the film')}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={0}
        data-own-touch
        data-own-keys
        className="group/seek absolute inset-0 cursor-pointer touch-none"
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          if (seam && !awake) {
            down.current = e.clientX;
            return;
          }
          dragging.current = true;
          look.set({ finding: at(e) });
        }}
        onPointerMove={(e) => {
          if (down.current !== null && Math.abs(e.clientX - down.current) > PULLED_PX) {
            down.current = null;
            dragging.current = true;
            wake();
          }
          if (dragging.current) look.set({ finding: at(e) });
          else if (e.pointerType === 'mouse') setHover(at(e));
        }}
        onPointerUp={() => {
          if (dragging.current) go();
          else if (down.current !== null) wake();
          down.current = null;
        }}
        onPointerCancel={() => {
          down.current = null;
          dragging.current = false;
          look.set({ finding: null });
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e: KeyboardEvent) => {
          const to = barKey(e.key, look.get().finding ?? player.time(), length);
          if (to === null) return;
          e.preventDefault();
          look.set({ finding: to });
        }}
        // Held down, an arrow goes on through the film; only the last place is anyone else's business.
        onKeyUp={() => look.get().finding !== null && go()}
        onBlur={() => !dragging.current && look.get().finding !== null && go()}
      >
        <span
          className={cx(
            'absolute inset-x-0 overflow-hidden bg-track transition-[height] duration-(--quick)',
            seam ? 'bottom-2 h-[3px]' : '-translate-y-1/2 top-1/2 h-1 rounded-full mouse:group-hover/seek:h-1.5',
          )}
        >
          {saved?.size && parts(saved.have, saved.size, 'bg-white/20')}
          {parts(loaded, length, 'bg-white/35')}
          <span className="absolute inset-0 origin-left scale-x-(--at) bg-accent" />
        </span>
        <span
          aria-hidden
          className={cx(
            '-translate-x-1/2 absolute left-[calc(var(--at)*100%)] rounded-full bg-accent transition-[scale] duration-(--quick)',
            seam ? 'bottom-[3.5px] size-3' : '-translate-y-1/2 top-1/2 size-3.5',
            finding !== null ? 'scale-125' : seam && 'group-not-data-awake/film:scale-0',
          )}
        />
        {/* On the seam they stand on the line, below the buttons, and go when those do. */}
        {seam
          ? (awake || finding !== null) && <div className="absolute inset-x-0 bottom-2 h-[3px]">{marks}</div>
          : marks}
        {shown !== null && (
          <span
            aria-hidden
            className="words-on-film -translate-x-1/2 numbers pointer-events-none absolute bottom-full whitespace-nowrap text-center font-semibold text-label [--edge:28px] has-[video]:[--edge:80px]"
            style={{ left: `clamp(var(--edge), ${(shown / length) * 100}%, 100% - var(--edge))` }}
          >
            {film?.kind === 'file' && <SeekPicture open={hover !== null} film={film} saved={saved} at={shown} />}
            {chapter && <span className="block font-normal text-small">{chapter}</span>}
            {clockText(shown)}
          </span>
        )}
      </div>
      {(!seam || awake) && <OwnMarks player={player} length={length} seam={seam} />}
    </div>
  );
}
