import { Plus, Sofa } from 'lucide-react';
import {
  Button,
  Empty,
  Heading,
  IconButton,
  type Loaded,
  type MenuGroups,
  MoreMenu,
  Page,
  PageState,
  RoomDoor,
  RoomRow,
  type RoomView,
  RowBones,
} from '@/ui';

export interface RoomsProps {
  /** Busiest first, then the last used. */
  of: Loaded<{ rooms: readonly RoomView[] }>;
  menuOf: (room: RoomView) => MenuGroups;
  onNewRoom: () => void;
}

export function Rooms({ of, menuOf, onNewRoom }: RoomsProps) {
  return (
    <Page
      title="Rooms"
      actions={
        <>
          <Button look="main" icon={Plus} onClick={onNewRoom} className="hidden side:inline-flex">
            New room
          </Button>
          <IconButton label="New room" icon={Plus} onClick={onNewRoom} className="side:hidden" />
        </>
      }
    >
      <PageState of={of} skeleton={<RowBones n={7} />}>
        {({ rooms }) => {
          const live = rooms.filter((r) => r.here.length);
          const quiet = rooms.filter((r) => !r.here.length);
          if (!rooms.length) {
            return (
              <Empty
                icon={Sofa}
                title="No rooms yet"
                action={
                  <Button look="main" onClick={onNewRoom}>
                    Make the first one
                  </Button>
                }
              >
                A room is a link. Everyone who opens it watches the same moment.
              </Empty>
            );
          }
          return (
            <>
              {live.length > 0 && (
                <section className="mb-9 grid gap-5 tablet:grid-cols-2 wide:grid-cols-3">
                  <h2 className="sr-only">Live now</h2>
                  {live.map((r) => (
                    <RoomDoor key={r.id} room={r} />
                  ))}
                </section>
              )}
              {quiet.length > 0 && (
                <section>
                  {live.length > 0 ? <Heading>Nobody inside</Heading> : <h2 className="sr-only">Your rooms</h2>}
                  <ul className="grid gap-x-8 gap-y-1 laptop:grid-cols-2">
                    {quiet.map((r) => (
                      <RoomRow key={r.id} room={r}>
                        <MoreMenu name={r.name} groups={menuOf(r)} />
                      </RoomRow>
                    ))}
                  </ul>
                </section>
              )}
            </>
          );
        }}
      </PageState>
    </Page>
  );
}
