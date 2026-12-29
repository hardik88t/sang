import { CLOSE, routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ask, sentence } from '@/app/api.ts';
import { meQuery } from '@/app/queries.ts';
import { currentRoom, leaveRoom, type RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { roomMenu } from '@/screens/room/menu.ts';
import { PeopleHere } from '@/screens/room/PeopleHere.tsx';
import { type Ending, RoomEnded } from '@/screens/room/RoomEnded.tsx';
import { RoomFrame } from '@/screens/room/RoomFrame.tsx';
import { shareRoom } from '@/screens/rooms/share.ts';
import { later, say } from '@/ui';
import { JoinCall } from '../call/CallButton.tsx';
import { RoomChat } from '../chat/RoomChat.tsx';
import { useDownloadLine } from '../downloads/useDownloadLine.ts';
import { useSmallWindow } from '../phone/useSmallWindow.ts';
import { OverControls } from '../together/OverControls.tsx';
import { OverFilm } from '../together/OverFilm.tsx';
import { OverRoom } from '../together/OverRoom.tsx';
import { peopleHere } from './people.ts';
import { useRoomFilm } from './useRoomFilm.tsx';

const ReactionsSheet = later(async () => (await import('../reactions/ReactionsSheet.tsx')).ReactionsSheet);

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

function Room({ session, mini }: { session: RoomSession; mini: boolean }) {
  const { id, client, call, companion, playback } = session;
  const navigate = useNavigate();
  const status = useStore(client.status);
  const people = useStore(client.people);
  const info = useStore(client.room);
  const seats = useStore(call.seats);
  const second = useStore(companion.on);
  const [customizing, setCustomizing] = useState(false);
  const { inCall } = useStore(call.self);
  const me = useQuery(meQuery).data?.viewer?.username ?? '';
  const { data: details } = useQuery(ask(routes.rooms.get, { id }));
  const name = info?.name ?? details?.name ?? 'Room';
  const block = useMutation({
    mutationFn: (person: string) => api(routes.rooms.block, { id, name: person }),
    onSuccess: (_, person) => say(`${person} can’t come back in`),
    onError: (error) => say(sentence(error), { bad: true }),
  });

  const here = peopleHere(people, me, details ? (details.owner ?? me) : null, seats);
  const mayBlock = details !== undefined && details.role !== 'guest';
  const share = () => void shareRoom({ id, name });
  const small = () => void navigate({ to: '/' });
  const leave = () => {
    leaveRoom();
    if (!mini) small();
  };
  const customize = () => setCustomizing(true);
  const film = useRoomFilm(session, { me, name, onSmall: small });
  const download = useDownloadLine(playback.player, id);
  const alone = useSmallWindow(inCall || film.slots.running);
  const twoOfMe = here.some((person) => person.me && person.twoDevices);
  return (
    <>
      <RoomFrame
        room={{ id, name, here: here.map((person) => person.name), me, line: LINE[status.is] }}
        {...film.slots}
        mini={mini}
        alone={alone}
        // Alone with the faces, they are all there is.
        stage={alone && inCall && !film.slots.film ? null : film.slots.stage}
        menu={roomMenu({
          addVideos: film.addVideos,
          download,
          share,
          details: () => void navigate({ to: '/rooms/$id', params: { id } }),
          reactions: customize,
          companion:
            second || twoOfMe ? { on: second, set: (on) => companion.pick(on ? 'companion' : 'here') } : undefined,
          settings: () => void navigate({ to: '/you/settings' }),
          leave,
        })}
        floating={
          <OverFilm session={session} lit={film.lit} picture={playback.picture} strain={playback.player.strain} />
        }
        over={
          <>
            {film.over}
            <OverControls session={session} onCustomize={customize} />
          </>
        }
        circles={<OverRoom session={session} />}
        call={<JoinCall call={call} nameOf={(id) => people.find((person) => person.id === id)?.name} />}
        notice={status.is === 'lost' ? 'Connection lost. Coming back…' : film.slots.notice}
        side={{
          chat: <RoomChat session={session} {...film.chat} onCustomize={customize} />,
          queue: film.queue,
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
      />
      {film.sheets}
      <ReactionsSheet open={customizing} onClose={() => setCustomizing(false)} />
    </>
  );
}
