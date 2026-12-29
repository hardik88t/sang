import { useEffect, useRef, useState } from 'react';
import { cx } from '@/ui';
import type { SavedFilm } from '../../downloads/device.ts';
import { hereOf, isWhole } from '../../downloads/here.ts';
import type { Opened } from '../player/types.ts';

interface SeekPictureProps {
  open: boolean;
  film: Opened;
  /** What of it is on this device. */
  saved: SavedFilm | undefined;
  at: number;
}
/**
 * The film at the place a mouse points at. Only of a film that's whole on this device: of any other, every look would
 * be fetched again. A film this browser can't show has the time alone.
 */
export function SeekPicture({ open, film, saved, at }: SeekPictureProps) {
  const whole = film.file ? true : film.url.startsWith('/film/') && saved !== undefined && isWhole(hereOf(saved));
  return open && whole ? <Picture key={film.url} url={film.url} at={at} /> : null;
}

/** One place at a time. A mouse on its way asks for more than anyone can draw; what counts is where it is now. */
function look(film: HTMLVideoElement, at: number) {
  if (!film.readyState || film.seeking) return;
  const to = Math.min(at, film.duration);
  if (Math.abs(film.currentTime - to) > 0.1) film.currentTime = to;
}

function Picture({ url, at }: { url: string; at: number }) {
  const [state, setState] = useState<'coming' | 'there' | 'none'>('coming');
  const video = useRef<HTMLVideoElement>(null);

  const wanted = useRef(at);
  useEffect(() => {
    wanted.current = at;
    if (video.current) look(video.current, at);
  }, [at]);
  // Browsers hold on to a film's decoder until told otherwise, and the film itself needs one.
  useEffect(() => {
    const el = video.current as HTMLVideoElement;
    el.src = url;
    return () => {
      el.removeAttribute('src');
      el.load();
    };
  }, [url]);

  if (state === 'none') return null;
  return (
    <video
      ref={video}
      muted
      playsInline
      preload="metadata"
      disableRemotePlayback
      className={cx(
        'mx-auto mb-1 max-h-24 max-w-40 rounded-chip bg-black shadow-float transition-opacity duration-(--quick)',
        state === 'coming' && 'opacity-0',
      )}
      onLoadedMetadata={(e) => {
        if (e.currentTarget.videoWidth) look(e.currentTarget, wanted.current);
        else setState('none');
      }}
      onLoadedData={(e) => !e.currentTarget.seeking && setState('there')}
      onSeeked={(e) => {
        setState('there');
        look(e.currentTarget, wanted.current);
      }}
      onError={() => setState('none')}
    />
  );
}
