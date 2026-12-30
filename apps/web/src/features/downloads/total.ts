import type { VideoCard } from '@sang/protocol';
import { t } from '@sang/words';
import { bytes, count } from '@/ui';

/** What a whole playlist is about to take, said when its download starts. `free` is null when the device doesn't say. */
export function comingWords(films: readonly Pick<VideoCard, 'size'>[], free: number | null): string {
  const total = films.reduce((sum, { size }) => sum + (size ?? 0), 0);
  const isAll = films.every(({ size }) => size !== null);
  const coming =
    films.length === 1 ? t('One film is coming') : t('{films} are coming', { films: count(films.length, 'film') });
  if (!total) return coming;
  const size = bytes(total);
  const much = `${coming}, ${isAll ? size : t('at least {size}', { size })}`;
  return free !== null && total > free
    ? t('{much}. This device has {size} left, so not all of it fits', { much, size: bytes(free) })
    : much;
}
