import { routes } from '@sang/protocol';
import { t } from '@sang/words';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { ApiError, api, ask, sentence } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { forgetEverything, LEAVING } from '@/app/whoIsHere.ts';
import { device } from '@/features/downloads/device.ts';
import { Account } from '@/screens/you/Account.tsx';
import { say } from '@/ui';

const a = routes.auth;
const sessions = ask(a.sessions, {});
const again = () => queryClient.invalidateQueries({ queryKey: sessions.queryKey });

/** /you/account */
export function AccountPage() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const me = useQuery(meQuery);
  const list = useQuery(sessions);
  const password = useMutation({
    mutationFn: ({ now, next }: { now: string | null; next: string }) =>
      api(a.changePassword, { next, ...(now === null ? {} : { password: now }) }),
    onSuccess: () => {
      say(t('Password changed'));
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
    mutationKey: LEAVING,
    mutationFn: (secret: string) => api(a.remove, { password: secret }),
    onSuccess: async () => {
      // Nobody could see them any more, or take them off this device.
      await device.removeAll(viewer.username);
      forgetEverything();
      await navigate({ to: '/signin', replace: true });
      say(t('Your account is deleted'));
    },
  });
  const bring = useMutation({
    mutationFn: (secret: string) => api(a.bring, { password: secret }),
    // All of it may have changed: videos, playlists, history, and what is said about them on this page.
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const failed = password.error ?? remove.error ?? bring.error;
  const { bringing = 'none', stayed = null, mayReset = false } = me.data?.account ?? {};
  return (
    <Account
      me={{ name: viewer.username }}
      of={loaded(list)}
      now={list.dataUpdatedAt}
      freshLink={mayReset}
      brought={bringing === 'none' ? null : { bringing, stayed }}
      busy={password.isPending ? 'password' : remove.isPending ? 'delete' : bring.isPending ? 'bring' : null}
      error={
        failed && { on: failed instanceof ApiError && failed.field === 'next' ? 'next' : 'now', text: sentence(failed) }
      }
      onPassword={(now, next) => done(password.mutateAsync({ now, next }))}
      onEnd={(session) => end.mutate(session)}
      onDelete={(secret) => done(remove.mutateAsync(secret))}
      onBring={(secret) => done(bring.mutateAsync(secret))}
      onSheet={() => {
        bring.reset();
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
