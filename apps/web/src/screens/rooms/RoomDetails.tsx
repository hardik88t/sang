import { Ban, ListVideo, MessageCircle, Mic, Pencil, Save, Share2, Trash2, UserPlus, Users, Video } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  ButtonLink,
  Confirm,
  count,
  Emblem,
  Face,
  happening,
  LEVEL,
  type Level,
  LinkRow,
  type Loaded,
  Page,
  PageState,
  PageTitle,
  people,
  type RoomView,
  RowBones,
  Rows,
  StepperRow,
  SwitchRow,
} from '@/ui';

export interface RoomRules {
  calls: boolean;
  chat: boolean;
  /** null: the site's own most. */
  people: number | null;
  cameras: number;
}
export interface RoomDetailsData extends RoomView {
  owner: string;
  mine: boolean;
  /** The admin may close any room and send people out. */
  mayClose: boolean;
  level: Level;
  kept: boolean;
  added: readonly string[];
  blocked: readonly string[];
  playlists: number;
  rules: RoomRules;
  /** What the whole Sang allows: a room can only do less. */
  site: { calls: boolean; chat: boolean; people: number; cameras: number };
}
export interface RoomDetailsProps {
  of: Loaded<RoomDetailsData>;
  me: string;
  onShare: () => void;
  onRename: () => void;
  onLevel: () => void;
  onPeople: (which: 'added' | 'blocked') => void;
  onPlaylists: () => void;
  onKeep: (kept: boolean) => void;
  onRules: (rules: Partial<RoomRules>) => void;
  onBlock: (name: string) => void;
  onDelete: () => void;
}
const OFF = 'Off for every room in this Sang';

export function RoomDetails({
  of,
  me,
  onShare,
  onRename,
  onLevel,
  onPeople,
  onPlaylists,
  onKeep,
  onRules,
  onBlock,
  onDelete,
}: RoomDetailsProps) {
  const [asking, setAsking] = useState(false);
  return (
    <Page
      title={of.state === 'ready' ? of.data.name : 'Room'}
      hero
      back={{ href: '/rooms', label: 'Rooms' }}
      width="list"
    >
      <PageState of={of} skeleton={<RowBones n={5} />}>
        {(r) => {
          const most = r.rules.people ?? r.site.people;
          return (
            <>
              <div className="mb-8 flex items-center gap-4 side:gap-5">
                <Emblem name={r.name} size={84} />
                <div className="min-w-0 flex-1">
                  <PageTitle>{r.name}</PageTitle>
                  <p className="mt-1 text-label text-muted">
                    {r.here.length ? `${people(r.here)} · ${happening(r)}` : happening(r)}
                    {!r.mine && ` · by ${r.owner}`}
                  </p>
                </div>
              </div>
              <div className="mb-8 flex gap-3">
                <ButtonLink look="main" href={r.href} className="flex-1 side:flex-none">
                  {r.here.length ? 'Join' : 'Open the room'}
                </ButtonLink>
                <Button icon={Share2} onClick={onShare} className="flex-1 side:flex-none">
                  Share link
                </Button>
              </div>
              {r.here.length > 0 && (
                <Rows title="Inside now">
                  {r.here.map((n) => (
                    <div key={n} className="flex min-h-14 items-center gap-3">
                      <Face name={n} />
                      <span className="min-w-0 flex-1 truncate">{n === me ? 'You' : n}</span>
                      {(r.mine || r.mayClose) && n !== me && n !== r.owner && (
                        <Button small look="quiet" icon={Ban} onClick={() => onBlock(n)}>
                          Block
                        </Button>
                      )}
                    </div>
                  ))}
                </Rows>
              )}
              {r.mine && (
                <Rows title="Who can come in">
                  <LinkRow
                    icon={LEVEL[r.level].icon}
                    label="Who can open it"
                    value={LEVEL[r.level].label}
                    onClick={onLevel}
                  />
                  <LinkRow
                    icon={UserPlus}
                    label="People added"
                    note={r.added.length ? people(r.added) : 'They can open it even when it’s private'}
                    onClick={() => onPeople('added')}
                  />
                  <LinkRow
                    icon={Ban}
                    label="People blocked"
                    note={r.blocked.length ? people(r.blocked) : 'They can’t open it, even with its link'}
                    onClick={() => onPeople('blocked')}
                  />
                </Rows>
              )}
              {r.mine && (
                <Rows title="What this room can do" note="For everyone in it, and at once.">
                  <SwitchRow
                    icon={Mic}
                    label="Calls"
                    note={r.site.calls ? 'Turning this off ends one that’s on' : OFF}
                    disabled={!r.site.calls}
                    checked={r.site.calls && r.rules.calls}
                    onChange={(calls) => onRules({ calls })}
                  />
                  <SwitchRow
                    icon={MessageCircle}
                    label="Live chat"
                    note={r.site.chat ? 'Reactions stay either way' : OFF}
                    disabled={!r.site.chat}
                    checked={r.site.chat && r.rules.chat}
                    onChange={(chat) => onRules({ chat })}
                  />
                  <StepperRow
                    icon={Users}
                    label="Most people"
                    note={
                      r.here.length > most
                        ? `${count(r.here.length, 'person is', 'people are')} in it now. Nobody is sent out, but no one else can come in until there’s space.`
                        : undefined
                    }
                    value={most}
                    min={2}
                    max={r.site.people}
                    onChange={(n) => onRules({ people: n >= r.site.people ? null : n })}
                  />
                  <StepperRow
                    icon={Video}
                    label="Cameras in a call"
                    value={r.rules.cameras}
                    min={2}
                    max={r.site.cameras}
                    disabled={!r.site.calls || !r.rules.calls}
                    onChange={(cameras) => onRules({ cameras })}
                  />
                </Rows>
              )}
              {r.mine && (
                <Rows title="This room">
                  <LinkRow icon={Pencil} label="Rename" note="Its link stays the same" onClick={onRename} />
                  <LinkRow
                    icon={ListVideo}
                    label="Playlists shared in it"
                    value={r.playlists || 'None'}
                    onClick={onPlaylists}
                  />
                  <SwitchRow
                    icon={Save}
                    label="Keep this room"
                    note={r.kept ? 'It stays when everyone has left' : 'It’s deleted when everyone has left'}
                    checked={r.kept}
                    onChange={onKeep}
                  />
                </Rows>
              )}
              {(r.mine || r.mayClose) && (
                <Button look="danger" icon={Trash2} onClick={() => setAsking(true)}>
                  Delete this room
                </Button>
              )}
              <Confirm
                open={asking}
                title={`Delete ${r.name}?`}
                verb="Delete room"
                onClose={() => setAsking(false)}
                onConfirm={onDelete}
              >
                Its chat and queue go with it{r.here.length ? ', and everyone in it is sent out' : ''}. This can’t be
                undone.
              </Confirm>
            </>
          );
        }}
      </PageState>
    </Page>
  );
}
