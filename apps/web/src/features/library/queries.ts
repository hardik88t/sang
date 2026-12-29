import { type RouteInput, type RouteOutput, routes, type VideoCard } from '@sang/protocol';
import { type InfiniteData, infiniteQueryOptions } from '@tanstack/react-query';
import { api, ask } from '@/app/api.ts';
import { userEvents } from '@/app/events.ts';
import { queryClient } from '@/app/queries.ts';
import type { LibraryView } from '@/screens/library/Library.tsx';

const { films, kept, library, playlists, sounds } = routes;

export const homeQuery = ask(library.home, {});
export const playlistsQuery = ask(playlists.list, {});
export const videoQuery = (key: string) => ask(library.video, { key });
export const soundsQuery = (key: string) => ask(sounds.get, { key });
export const playlistQuery = (id: string) => ask(playlists.get, { id });

type Asked = Omit<RouteInput<typeof library.videos>, 'cursor'>;
type Page = RouteOutput<typeof library.videos>;
/** A list of videos, a hundred at a time. While its words or order change, what was there stays in sight. */
export const videosQuery = (asked: Asked) =>
  infiniteQueryOptions({
    queryKey: [library.videos.path, asked] as const,
    queryFn: ({ pageParam, signal }) =>
      api(library.videos, { ...asked, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (last: Page) => last.next ?? undefined,
    placeholderData: (before: InfiniteData<Page, string> | undefined, query) =>
      query?.queryKey[1].in === asked.in ? before : undefined,
  });

/** What the Library asks for on a tab with videos. */
export const inLibrary = ({ tab, sort, level, loose, q }: LibraryView): Asked => ({
  in: tab === 'history' || tab === 'shared' ? tab : 'mine',
  sort,
  ...(q ? { q } : {}),
  ...(tab === 'videos' && level !== 'any' ? { level } : {}),
  ...(tab === 'videos' && loose ? { loose: 'yes' as const } : {}),
});

const OURS = [
  films.cards,
  library.home,
  library.videos,
  library.video,
  playlists.list,
  playlists.get,
  kept.get,
  sounds.get,
].map((route) => route.path);
const isOurs = ({ queryKey }: { queryKey: readonly unknown[] }) => OURS.includes(queryKey[0] as (typeof OURS)[number]);

let waiting = 0;
/** Asks for what's on the page again. A change here and the news of it from the server count as one. */
export function refresh() {
  window.clearTimeout(waiting);
  waiting = window.setTimeout(() => void queryClient.invalidateQueries({ predicate: isOurs }), 200);
}

/** Changes made elsewhere show here. The answer stops it. */
export const followLibrary = () =>
  userEvents.listen((event) => {
    if (event.t === 'library.changed' || event.t === 'film.changed' || event.t === 'again') refresh();
  });

/** Changes the videos on every list at once, before the server has answered. `null` takes it off. */
export function editVideos(keys: Iterable<string>, edit: (video: VideoCard) => VideoCard | null, only?: string) {
  const which = new Set(keys);
  const all = (videos: VideoCard[]) =>
    videos.flatMap((video) => (which.has(video.key) ? (edit(video) ?? []) : video)) as VideoCard[];
  queryClient.setQueriesData<InfiniteData<Page, string>>(
    { predicate: ({ queryKey }) => queryKey[0] === library.videos.path && (!only || inList(queryKey[1]) === only) },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => {
          const videos = all(page.videos);
          return { ...page, videos, total: page.total && page.total - (page.videos.length - videos.length) };
        }),
      },
  );
  if (only) return;
  queryClient.setQueryData(
    homeQuery.queryKey,
    (home) =>
      home && {
        going: all(home.going),
        loose: all(home.loose),
        shared: all(home.shared),
        playlists: home.playlists.map((one) => ({ ...one, videos: all(one.videos) })),
      },
  );
  for (const key of which)
    queryClient.setQueryData(videoQuery(key).queryKey, (video) => {
      const now = video && edit(video);
      return now ? { ...video, ...now } : video;
    });
}
const inList = (asked: unknown) => (asked as Asked).in;
