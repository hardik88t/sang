import { t } from '@sang/words';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { ListPlus, Play, UserRound } from 'lucide-react';
import type { Pick, RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { Button, Page, Still } from '@/ui';
import { videoQuery } from '../library/queries.ts';
import { bring, type Way } from '../queue/bring.ts';

/** They picked a film while they are in a room: nobody else's film changes before they said what they meant. */
export function InRoom({ room, pick, onAlone }: { room: RoomSession; pick: Pick; onAlone: () => void }) {
  const router = useRouter();
  const navigate = useNavigate();
  const name = useStore(room.client.room)?.name ?? t('a room');
  const { data: film } = useQuery(videoQuery(pick.key));
  const back = () => (router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' }));
  const toRoom = useMutation({
    mutationFn: (way: Way) => bring(room.playback.player, pick, way),
    // What went on is there to be seen; what waits in the queue is no reason to leave the Library.
    onSuccess: (done, way) => {
      if (!done) return;
      if (way === 'next') back();
      else void navigate({ to: '/r/$id', params: { id: room.id }, replace: true });
    },
  });
  const busy = (way: Way) => toRoom.isPending && toRoom.variables === way;
  return (
    <main className="mx-auto max-w-md">
      <Page
        title={t('You are in {name}', { name })}
        note={t('What should happen with this film? Nothing changes in the room until you choose.')}
      >
        <div className="flex flex-col gap-3">
          <Still title={film?.title ?? ''} src={film?.thumb} />
          <h2 className="mb-2 text-center font-voice text-title">{film?.title ?? '\u00a0'}</h2>
          <Button look="main" wide icon={ListPlus} busy={busy('next')} onClick={() => toRoom.mutate('next')}>
            {t('Add it to the room’s queue')}
          </Button>
          <Button wide icon={Play} busy={busy('now')} onClick={() => toRoom.mutate('now')}>
            {t('Play it now for everyone')}
          </Button>
          <Button wide icon={UserRound} onClick={onAlone}>
            {t('Leave the room and watch alone')}
          </Button>
          <Button look="quiet" wide onClick={back}>
            {t('Not now')}
          </Button>
        </div>
      </Page>
    </main>
  );
}
