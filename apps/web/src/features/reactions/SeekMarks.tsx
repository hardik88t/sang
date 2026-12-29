import { seekMarks } from '@sang/moments/marks';
import type { FilmMarks } from '@sang/protocol/room';
import { memo } from 'react';
import './bar.css';

/** What people reacted with, small, over the seek bar where they did. Inside a positioned box as wide as the bar. */
export const SeekMarks = memo(function SeekMarks({
  marks,
  film,
  duration,
}: {
  marks: FilmMarks | null;
  film: string | null;
  duration: number;
}) {
  if (!marks || marks.film !== film) return null;
  const shown = seekMarks(marks.list, duration);
  if (!shown.length) return null;
  return (
    <div className="sang-seek-marks" aria-hidden="true">
      {shown.map(({ pct, emoji }) => (
        <span key={pct} style={{ left: `${pct}%` }}>
          {emoji}
        </span>
      ))}
    </div>
  );
});
