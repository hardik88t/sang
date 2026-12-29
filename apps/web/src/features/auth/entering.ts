import type { Me } from '@sang/protocol';
import { useLocation, useRouter } from '@tanstack/react-router';
import { meQuery, queryClient } from '@/app/queries.ts';
import { forgetEverything } from '@/app/whoIsHere.ts';

/** What stands after the # in an invite or a sign-in link: browsers never send that part to a server. */
export const useWord = () => useLocation({ select: (location) => location.hash });

/** Goes in as this person. The page that let them in, and the word in its address, leave the history. */
export function useEnter() {
  const router = useRouter();
  return (me: Me, to = '/') => {
    forgetEverything();
    queryClient.setQueryData(meQuery.queryKey, me);
    router.history.replace(to);
  };
}
