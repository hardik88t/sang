import { routes } from '@sang/protocol';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { api, sentence } from '@/app/api.ts';
import { forgetEverything } from '@/app/queries.ts';
import { say } from '@/ui';
import { You } from './You.tsx';

// The numbers come with the library's downloads.
export function YouPage() {
  const { viewer, me } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => api(routes.auth.signOut, {}),
    onSuccess: async () => {
      forgetEverything();
      await navigate({ to: '/signin' });
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });
  return (
    <You
      me={{ name: viewer.username, admin: viewer.role === 'admin' }}
      downloads={{ videos: 0, bytes: 0, running: 0 }}
      version={me.version}
      leaving={signOut.isPending ? 'busy' : 'no'}
      onSignOut={() => signOut.mutate()}
    />
  );
}
