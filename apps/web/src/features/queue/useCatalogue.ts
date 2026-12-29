import { routes, type VideoCard } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { ask } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import type { Loaded } from '@/ui';

export interface Shelf {
  id: string;
  name: string;
  videos: number;
}

/** What there is to add: one's own videos, or those of a playlist. In a room its playlists come first. Whoever keeps a
    playlist gets its hidden videos too, and those nobody can open any more: they aren't for playing. */
export function useCatalogue({
  open,
  room,
  shelf,
  q,
}: {
  open: boolean;
  room?: string | undefined;
  shelf: string | null;
  q: string;
}): { shelves: readonly Shelf[]; videos: Loaded<readonly VideoCard[]>; whole: boolean } {
  const mine = useQuery({ ...ask(routes.playlists.list, {}), enabled: open });
  const shared = useQuery({ ...ask(routes.playlists.list, room ? { room } : {}), enabled: open && Boolean(room) });
  const words = q.trim();
  const from = shelf ?? 'all';
  const videos = useQuery({
    ...ask(routes.library.videos, { in: from, ...(words ? { q: words } : {}) }),
    enabled: open,
    // While words are typed the last answer stays. Another playlist's videos never do: "Play all" would play those.
    placeholderData: (before, query) => (query?.queryKey[1].in === from ? before : undefined),
  });
  const of = room ? [...(shared.data?.playlists ?? []), ...(mine.data?.playlists ?? [])] : (mine.data?.playlists ?? []);
  const shelves = of.filter((p, i) => p.videos > 0 && of.findIndex((other) => other.id === p.id) === i);
  const got = loaded(videos);
  return {
    shelves,
    videos:
      got.state === 'ready' ? { state: 'ready', data: got.data.videos.filter((v) => !(v.hidden || v.closed)) } : got,
    whole: !videos.data?.next,
  };
}
