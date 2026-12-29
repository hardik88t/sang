import type { VideoCard } from '@sang/protocol';
import { bytes, count } from '@/ui';

/** What a whole playlist is about to take, said when its download starts. `free` is null when the device doesn't say. */
export function comingWords(films: readonly Pick<VideoCard, 'size'>[], free: number | null): string {
  const total = films.reduce((sum, { size }) => sum + (size ?? 0), 0);
  const isAll = films.every(({ size }) => size !== null);
  const coming = films.length === 1 ? 'One film is coming' : `${count(films.length, 'film')} are coming`;
  if (!total) return coming;
  const much = `${coming}, ${isAll ? '' : 'at least '}${bytes(total)}`;
  return free !== null && total > free ? `${much}. This device has ${bytes(free)} left, so not all of it fits` : much;
}
