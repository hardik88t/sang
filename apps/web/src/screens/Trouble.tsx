import { t } from '@sang/words';
import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { useEffect, useEffectEvent } from 'react';
import { ApiError } from '@/app/api.ts';
import { currentRoom } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { Button, Empty, Page, Unfetched } from '@/ui';
import { NotFound } from './NotFound.tsx';

const LAST = 'sang:loaded-again';
/** Not over and over, should loading again not help. */
function loadAgainOnce() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(LAST)) < 60_000) return;
    sessionStorage.setItem(LAST, String(Date.now()));
  } catch {
    return; // a browser that keeps nothing: the button is there
  }
  window.location.reload();
}

/** A page that couldn't be shown. An outage says so: it never looks like an empty page. */
export function Trouble({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const inRoom = useStore(currentRoom) !== null;
  const old = error instanceof Unfetched && error.replaced;
  const again = () => {
    reset();
    void router.invalidate();
  };
  // With a film or a call on, it's theirs to say when.
  const byItself = old && !inRoom;
  useEffect(() => {
    if (byItself) loadAgainOnce();
  }, [byItself]);
  const online = useEffectEvent(() => old || again());
  useEffect(() => {
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, []);
  if (error instanceof ApiError && error.code === 'gone') return <NotFound />;
  const title = old ? t('There’s a new Sang') : t('This page couldn’t be shown');
  return (
    <Page title={title} hero>
      <Empty
        icon={RefreshCw}
        title={title}
        action={
          <Button look="main" onClick={old ? () => window.location.reload() : again}>
            {old ? t('Load again') : t('Try again')}
          </Button>
        }
      >
        {old
          ? inRoom
            ? t('This page needs it. You’ll have to go into the room again.')
            : t('This page needs it.')
          : error instanceof ApiError || error instanceof Unfetched
            ? error.message
            : t('Something went wrong in Sang.')}
      </Empty>
    </Page>
  );
}
