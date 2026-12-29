import { CLOSE, routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { UserX } from 'lucide-react';
import { useEffect } from 'react';
import { api, ask, sentence } from '@/app/api.ts';
import { meQuery } from '@/app/queries.ts';
import { currentRoom, leaveRoom, type RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { roomMenu } from '@/screens/room/menu.ts';
import { NoFilm } from '@/screens/room/NoFilm.tsx';
import { PeopleHere } from '@/screens/room/PeopleHere.tsx';
import { type Ending, RoomEnded } from '@/screens/room/RoomEnded.tsx';
import { RoomFrame } from '@/screens/room/RoomFrame.tsx';
import { shareRoom } from '@/screens/rooms/share.ts';
import { say } from '@/ui';
import { peopleHere } from './people.ts';

const ENDINGS: Record<number, Ending> = {
  [CLOSE.left]: 'left',
  [CLOSE.replaced]: 'elsewhere',
  [CLOSE.removed]: 'removed',
  [CLOSE.signedOut]: 'signedOut',
  [CLOSE.gone]: 'gone',
  [CLOSE.full]: 'full',
};

/** The room, drawn beside the pages: whole on its own address, small in a corner on every other. */
export function RoomHost() {
  const session = useStore(currentRoom);
  const path = useLocation({ select: (location) => location.pathname });
  const status = useStore(session?.client.status ?? NOWHERE);
  const mini = path !== `/r/${session?.id}`;
  const ended = status?.is === 'ended' ? (ENDINGS[status.code] ?? 'gone') : null;
  // The small room just goes when it's over; there is no page to say why.
  useEffect(() => {
    if (!ended || !mini) return;
    leaveRoom();
    if (ended !== 'left' && ended !== 'elsewhere') say('The room closed');
  }, [ended, mini]);
  if (!session || (ended && mini)) return null;
  if (ended) return <Over session={session} why={ended} />;
  return <Room key={session.id} session={session} mini={mini} />;
}
const NOWHERE = { get: () => null, subscribe: () => () => undefined };

function Over({ session, why }: { session: RoomSession; why: Ending }) {
  const navigate = useNavigate();
  const again = () => {
    if (why !== 'signedOut') return session.client.join();
    leaveRoom();
    void navigate({ to: '/signin', search: { to: `/r/${session.id}` } });
  };
  return <RoomEnded why={why} onAgain={again} />;
}

const LINE = { here: 'good', joining: 'coming', lost: 'lost', ended: 'lost' } as const;

function Room({ session: { id, client }, mini }: { session: RoomSession; mini: boolean }) {
  const navigate = useNavigate();
  const status = useStore(client.status);
  const people = useStore(client.people);
  const info = useStore(client.room);
  const me = useQuery(meQuery).data?.viewer?.username ?? '';
  const { data: details } = useQuery(ask(routes.rooms.get, { id }));
  const name = info?.name ?? details?.name ?? 'Room';
  const block = useMutation({
    mutationFn: (person: string) => api(routes.rooms.block, { id, name: person }),
    onSuccess: (_, person) => say(`${person} can’t come back in`),
    onError: (error) => say(sentence(error), { bad: true }),
  });

  const here = peopleHere(people, me, details ? (details.owner ?? me) : null);
  const mayBlock = details !== undefined && details.role !== 'guest';
  const share = () => void shareRoom({ id, name });
  const small = () => void navigate({ to: '/' });
  const leave = () => {
    leaveRoom();
    if (!mini) small();
  };
  // The player, the queue, the chat and the call come from their own features.
  const soon = () => say('Putting a film on comes next');
  return (
    <RoomFrame
      room={{ id, name, here: here.map((person) => person.name), me, line: LINE[status.is] }}
      film={null}
      running={false}
      mini={mini}
      queued={0}
      menu={roomMenu({
        share,
        details: () => void navigate({ to: '/rooms/$id', params: { id } }),
        settings: () => void navigate({ to: '/you/settings' }),
        leave,
      })}
      stage={<NoFilm room={name} onPick={soon} onLink={soon} />}
      notice={status.is === 'lost' ? 'Connection lost. Coming back…' : null}
      side={{
        chat: <p className="py-6 text-center text-muted">The chat comes next</p>,
        queue: <p className="py-6 text-center text-muted">Nothing is up next</p>,
        people: (
          <PeopleHere
            people={here}
            onShare={share}
            menuOf={(person) =>
              mayBlock && !person.me && !person.owner
                ? [
                    [
                      {
                        label: `Block ${person.name} from this room`,
                        icon: UserX,
                        danger: true,
                        onSelect: () => block.mutate(person.name),
                      },
                    ],
                  ]
                : []
            }
          />
        ),
      }}
      onSmall={small}
      onOpen={() => void navigate({ to: '/r/$id', params: { id } })}
      onLeave={leave}
      onShare={share}
      onToggle={soon}
    />
  );
}
