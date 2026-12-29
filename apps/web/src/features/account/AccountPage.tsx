import { routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { ApiError, api, ask, sentence } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { forgetEverything, meQuery, queryClient } from '@/app/queries.ts';
import { Account } from '@/screens/you/Account.tsx';
import { say } from '@/ui';

const a = routes.auth;
const sessions = ask(a.sessions, {});
const again = () => queryClient.invalidateQueries({ queryKey: sessions.queryKey });

/** /you/account. Owner: the sign-in thread. */
export function AccountPage() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const me = useQuery(meQuery);
  const list = useQuery(sessions);
  const password = useMutation({
    mutationFn: ({ now, next }: { now: string | null; next: string }) =>
      api(a.changePassword, { next, ...(now === null ? {} : { password: now }) }),
    onSuccess: () => {
      say('Password changed');
      void again();
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    },
  });
  const end = useMutation({
    mutationFn: async (session: string) => {
      if (session === 'others') await api(a.endOtherSessions, {});
      else await api(a.endSession, { id: session });
    },
    onSettled: again,
    onError: (error) => say(sentence(error), { bad: true }),
  });
  const remove = useMutation({
    mutationFn: (secret: string) => api(a.remove, { password: secret }),
    onSuccess: async () => {
      forgetEverything();
      await navigate({ to: '/signin', replace: true });
      say('Your account is deleted');
    },
  });
  const failed = password.error ?? remove.error;
  return (
    <Account
      me={{ name: viewer.username }}
      of={loaded(list)}
      now={list.dataUpdatedAt}
      freshLink={me.data?.account?.mayReset ?? false}
      busy={password.isPending ? 'password' : remove.isPending ? 'delete' : null}
      error={
        failed && { on: failed instanceof ApiError && failed.field === 'next' ? 'next' : 'now', text: sentence(failed) }
      }
      onPassword={(now, next) => done(password.mutateAsync({ now, next }))}
      onEnd={(session) => end.mutate(session)}
      onDelete={(secret) => done(remove.mutateAsync(secret))}
      onSheet={() => {
        password.reset();
        remove.reset();
      }}
    />
  );
}

/** What went wrong is in the mutation's own state, where the sheet reads it. */
const done = (work: Promise<unknown>) =>
  work.then(
    () => true,
    () => false,
  );
