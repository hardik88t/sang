import { routes } from '@sang/protocol';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { api } from '@/app/api.ts';

const { films } = routes;

/** An address has room for this many keys. */
const AT_ONCE = 40;
/** What the Library knows of these now, by key. Those this person may not see aren't there. */
export const cardsQuery = (keys: readonly string[]) =>
  queryOptions({
    queryKey: [films.cards.path, keys] as const,
    queryFn: async ({ signal }) => {
      const asked = Array.from({ length: Math.ceil(keys.length / AT_ONCE) }, (_, n) =>
        api(films.cards, { keys: keys.slice(n * AT_ONCE, (n + 1) * AT_ONCE).join(',') }, signal),
      );
      const answers = await Promise.all(asked);
      return new Map(answers.flatMap(({ videos }) => videos.map((video) => [video.key, video] as const)));
    },
    enabled: keys.length > 0,
    placeholderData: keepPreviousData,
  });
