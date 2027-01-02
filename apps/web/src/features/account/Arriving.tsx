import { routes } from '@sang/protocol';
import { t } from '@sang/words';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, sentence } from '@/app/api.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { Button, later, Notice, say } from '@/ui';

const BringSheet = later(async () => (await import('@/screens/you/account-sheets.tsx')).BringSheet);

const LOOK_MS = 2000;

/** On Home after a first sign-in: what someone had on the Sang before is still coming, or didn't come. */
export function Arriving() {
  const me = useQuery({
    ...meQuery,
    refetchInterval: ({ state }) => (state.data?.account?.bringing === 'waiting' ? LOOK_MS : false),
  });
  const [asks, setAsks] = useState(false);
  const bring = useMutation({
    mutationFn: (password: string) => api(routes.auth.bring, { password }),
    // All of it may have changed: videos, playlists and history.
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const { bringing, stayed } = me.data?.account ?? {};
  const before = useRef(bringing);
  useEffect(() => {
    if (before.current === 'waiting' && bringing === 'done') {
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== meQuery.queryKey[0] });
      say(stayed ? t('Your Library is here. A few things couldn’t come') : t('Your Library is here'));
    }
    before.current = bringing;
  }, [bringing, stayed]);

  if (bringing === 'waiting')
    return (
      <Notice className="mb-6">{t('Your Library from the old Sang is on its way. It takes a minute at most.')}</Notice>
    );
  if (bringing !== 'failed') return null;
  return (
    <>
      <Notice
        tone="warn"
        className="mb-6"
        action={
          <Button small onClick={() => setAsks(true)}>
            {t('Bring it')}
          </Button>
        }
      >
        {t('Your Library from the old Sang didn’t come over yet.')}
      </Notice>
      {asks && (
        <BringSheet
          me={{ name: me.data?.viewer?.username ?? '' }}
          busy={bring.isPending}
          error={bring.error && { on: 'now', text: sentence(bring.error) }}
          onBring={(password) =>
            bring.mutateAsync(password).then(
              () => true,
              () => false,
            )
          }
          onClose={() => {
            bring.reset();
            setAsks(false);
          }}
        />
      )}
    </>
  );
}
