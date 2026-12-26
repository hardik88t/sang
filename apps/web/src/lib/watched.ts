/** Like YouTube: past this much of a video, it counts as watched. */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
export const WATCHED_AT = 0.9;

export const isWatched = (fraction: number): boolean => fraction >= WATCHED_AT;

/** How much of a video was watched, 0 to 1, from the server's `progress` ([seconds, length] by key). */
export function fractionOf(progress: Record<string, readonly [number, number]> | undefined, key: string | null | undefined): number {
  const p = key ? progress?.[key] : undefined;
  return p && p[1] > 0 ? Math.min(1, Math.max(0, p[0] / p[1])) : 0;
}

/** Where to carry on in a video: from the start when it was watched to its end. */
export const resumeAt = (pos: number | undefined, duration: number | null | undefined): number | undefined =>
  (pos && duration && pos >= duration - 5 ? undefined : pos);

/** `(key) => how much of that video you watched`, from the same list Home and the Library use. */
export function useWatched(): (key: string | null | undefined) => number {
  const { data } = useQuery({ queryKey: ['movies'], queryFn: () => api.movies(), staleTime: 20_000 });
  const progress = data?.progress;
  return (key) => fractionOf(progress, key);
}
