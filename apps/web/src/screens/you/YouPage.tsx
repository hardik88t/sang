import { routes } from '@sang/protocol';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { type ComponentType, useEffect, useState } from 'react';
import { api, sentence } from '@/app/api.ts';
import { native } from '@/app/native.ts';
import { forgetEverything, LEAVING } from '@/app/whoIsHere.ts';
import { device, looked } from '@/features/downloads/device.ts';
import { hereOf, isComing } from '@/features/downloads/here.ts';
import { useFilmsHere } from '@/features/downloads/useDevice.ts';
import { useAppOffer } from '@/features/phone/useAppOffer.ts';
import { later, say, whenQuiet } from '@/ui';
import { You } from './You.tsx';

const SignOutSheet = later(async () => (await import('./SignOutSheet.tsx')).SignOutSheet);

/** Fetched after the page itself, which is whole without it. */
function AboutTheApp() {
  const [Part, setPart] = useState<ComponentType>();
  useEffect(
    () =>
      whenQuiet(() =>
        import('@/features/phone/AppRows.tsx').then(
          (it) => setPart(() => it.AppRows),
          () => {},
        ),
      ),
    [],
  );
  return Part && <Part />;
}

export function YouPage() {
  const { viewer, me } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const app = useAppOffer();
  const films = useFilmsHere() ?? [];
  const downloads = {
    videos: films.filter(({ state }) => state === 'done').length,
    bytes: films.reduce((sum, film) => sum + film.bytes, 0),
    running: films.filter((film) => isComing(hereOf(film))).length,
  };
  const signOut = useMutation({
    mutationKey: LEAVING,
    mutationFn: (_: { deleteFilms: boolean }) => api(routes.auth.signOut, {}),
    onSuccess: async (_, { deleteFilms }) => {
      if (deleteFilms) await device.removeAll(viewer.username);
      forgetEverything();
      await navigate({ to: '/signin' });
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });
  const [leaving, setLeaving] = useState<'no' | 'looks' | 'asks'>('no');
  const ask = async () => {
    setLeaving('looks');
    if ((await looked(viewer.username)).length) return setLeaving('asks');
    setLeaving('no');
    signOut.mutate({ deleteFilms: false });
  };
  return (
    <You
      me={{ name: viewer.username, admin: viewer.role === 'admin' }}
      downloads={downloads}
      app={app}
      about={native().app && <AboutTheApp />}
      version={me.version}
      leaving={signOut.isPending || leaving === 'looks' ? 'busy' : 'no'}
      onSignOut={() => void ask()}
    >
      <SignOutSheet
        open={leaving === 'asks'}
        films={{ videos: films.length, bytes: downloads.bytes }}
        onClose={() => setLeaving('no')}
        onSignOut={(deleteFilms) => {
          setLeaving('no');
          signOut.mutate({ deleteFilms });
        }}
      />
    </You>
  );
}
