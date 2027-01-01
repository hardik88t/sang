import { t } from '@sang/words';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, bytes, CheckRow, count, Rows, Sheet, say } from '@/ui';
import type { FilmHere } from './device.ts';
import { sizeOf } from './space.ts';

export interface SpaceSheetProps {
  open: boolean;
  onClose: () => void;
  watched: readonly FilmHere[];
  own: readonly FilmHere[];
  onClear: (films: readonly FilmHere[]) => Promise<void>;
}

/** One press for what is here only because it was watched. What someone downloaded goes only when they pick it. */
export function SpaceSheet({ open, onClose, watched, own, onClear }: SpaceSheetProps) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  /** Bytes that came back while it's open. */
  const [back, setBack] = useState(0);
  const theirs = own.filter(({ key }) => picked.has(key));

  const close = () => {
    setPicked(new Set());
    setBack(0);
    onClose();
  };
  const clear = async (films: readonly FilmHere[], left: number) => {
    setBusy(true);
    const size = sizeOf(films);
    await onClear(films);
    setBusy(false);
    setPicked(new Set());
    if (left) return setBack((was) => was + size);
    close();
    say(t('{size} is free again', { size: bytes(back + size) }));
  };
  const pick = (key: string, on: boolean) =>
    setPicked((was) => {
      const now = new Set(was);
      if (on) now.add(key);
      else now.delete(key);
      return now;
    });

  return (
    <Sheet
      open={open}
      onClose={close}
      title={t('Free up space')}
      note={t('Films go from this device only. Your Library and playlists stay as they are.')}
      actions={
        own.length > 0 && (
          <Button
            look="danger"
            icon={Trash2}
            disabled={!theirs.length || busy}
            onClick={() => void clear(theirs, own.length - theirs.length + watched.length)}
          >
            {theirs.length
              ? t('Delete {videos}, {size}', { videos: count(theirs.length, 'video'), size: bytes(sizeOf(theirs)) })
              : t('Delete the picked ones')}
          </Button>
        )
      }
    >
      <p role="status" className="numbers font-medium text-label empty:hidden">
        {back > 0 && t('{size} is free again', { size: bytes(back) })}
      </p>
      {watched.length > 0 && (
        <section className="mb-5">
          <Button look="main" wide disabled={busy} onClick={() => void clear(watched, own.length)}>
            {t('Clear what you only watched: {size}', { size: bytes(sizeOf(watched)) })}
          </Button>
          <p className="numbers mt-2 text-muted text-small">
            {t('{videos}, saved by themselves while you watched', { videos: count(watched.length, 'video') })}
          </p>
        </section>
      )}
      {own.length > 0 && (
        <Rows title={t('Downloaded by you')} note={t('They stay unless you pick them.')}>
          {own.map((film) => (
            <CheckRow
              key={film.key}
              label={film.film?.title ?? t('A video')}
              note={<span className="numbers">{bytes(film.bytes)}</span>}
              on={picked.has(film.key)}
              disabled={busy}
              onChange={(on) => pick(film.key, on)}
            />
          ))}
        </Rows>
      )}
      {!watched.length && !own.length && <p className="text-muted">{t('There’s nothing left to clear here.')}</p>}
    </Sheet>
  );
}
