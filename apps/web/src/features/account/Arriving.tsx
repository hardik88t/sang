import { t } from '@sang/words';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { meQuery, queryClient } from '@/app/queries.ts';
import { ButtonLink, Notice, say } from '@/ui';

const LOOK_MS = 2000;

/** On Home after a first sign-in: what someone had on the Sang before is still coming, or didn't come. */
export function Arriving() {
  const me = useQuery({
    ...meQuery,
    refetchInterval: ({ state }) => (state.data?.account?.bringing === 'waiting' ? LOOK_MS : false),
  });
  const { bringing, stayed } = me.data?.account ?? {};
  const before = useRef(bringing);
  useEffect(() => {
    if (before.current === 'waiting' && bringing === 'done') {
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== meQuery.queryKey[0] });
      say(stayed ? t('Your Library is here. A few things couldn’t come: see Account') : t('Your Library is here'));
    }
    before.current = bringing;
  }, [bringing, stayed]);

  if (bringing === 'waiting')
    return (
      <Notice className="mb-6">{t('Your Library from the old Sang is on its way. It takes a minute at most.')}</Notice>
    );
  if (bringing !== 'failed') return null;
  return (
    <Notice
      tone="warn"
      className="mb-6"
      action={
        <ButtonLink small href="/you/account">
          {t('Bring it')}
        </ButtonLink>
      }
    >
      {t('Your Library from the old Sang didn’t come over yet.')}
    </Notice>
  );
}
