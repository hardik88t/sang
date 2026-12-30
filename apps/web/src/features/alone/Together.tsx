import { routes } from '@sang/protocol';
import { t } from '@sang/words';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { api, sentence } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { queryClient, roomsQuery } from '@/app/queries.ts';
import type { AloneSession } from '@/app/room.ts';
import { nameAfter } from '@/screens/rooms/names.ts';
import { useRooms } from '@/screens/rooms/useRooms.ts';
import { Button, Emblem, Heading, happening, Notice, people, type RoomView, Sheet } from '@/ui';
import { moveTo } from './moveTo.ts';

/** From watching alone into a room: a new one with one tap, or one that is there already. */
export function Together({ open, onClose, session }: { open: boolean; onClose: () => void; session: AloneSession }) {
  const navigate = useNavigate();
  const rooms = loaded(useRooms());
  const go = useMutation({
    mutationFn: async (room: RoomView | null) => {
      let id = room?.id;
      if (!id) {
        const title = session.playback.player.room.get().film?.title ?? '';
        ({ id } = await api(routes.rooms.create, { name: nameAfter(title), kept: false }));
        void queryClient.invalidateQueries({ queryKey: roomsQuery.queryKey });
      }
      await moveTo(id, session, () => navigate({ to: '/r/$id', params: { id }, replace: true }));
    },
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Watch together')}
      note={t(
        'The film goes on in the room from the same second, and your queue comes along. A new room is gone soon after everyone has left, unless you keep it on its page.',
      )}
    >
      <Button
        look="main"
        wide
        icon={Plus}
        busy={go.isPending && go.variables === null}
        disabled={go.isPending}
        onClick={() => go.mutate(null)}
      >
        {t('New room')}
      </Button>
      {go.error && <Notice tone="bad">{sentence(go.error)}</Notice>}
      {rooms.state === 'ready' && rooms.data.length > 0 && (
        <section className="mt-5">
          <Heading>{t('Or in one of these')}</Heading>
          <ul>
            {rooms.data.map((room) => (
              <li key={room.id}>
                <button
                  type="button"
                  disabled={go.isPending}
                  onClick={() => go.mutate(room)}
                  className="-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-film p-2 text-left active:bg-raised disabled:opacity-45 mouse:hover:bg-raised"
                >
                  <Emblem name={room.name} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-body">{room.name}</span>
                    <span className="block truncate text-muted text-small">
                      {room.here.length ? `${people(room.here)} · ${happening(room)}` : happening(room)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  );
}
