import type { RoomDetails as Room, RoomRulesOwn } from '@sang/protocol';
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
  LinkRow,
  type Loaded,
  Page,
  PageState,
  PageTitle,
  people,
  RowBones,
  Rows,
  StepperRow,
  SwitchRow,
} from '@/ui';
import { roomView } from './view.ts';

export interface RoomDetailsProps {
  of: Loaded<Room>;
  me: string;
  onShare: () => void;
  onRename: () => void;
  onLevel: () => void;
  onPeople: (which: 'added' | 'blocked') => void;
  onPlaylists?: () => void;
  onKeep: (kept: boolean) => void;
  onRules: (rules: RoomRulesOwn) => void;
  /** null: as many as the site allows. */
  onMost: (people: number | null) => void;
  onBlock: (name: string) => void;
  onDelete: () => void;
}
const OFF = 'Off for every room in this Sang';
const names = (list: readonly string[], none: string) => (list.length ? people(list) : none);

/** The owner changes everything, the admin all but who gets in, a guest only looks. */
export function RoomDetails({ of, ...act }: RoomDetailsProps) {
  return (
    <Page
      title={of.state === 'ready' ? of.data.name : 'Room'}
      hero
      back={{ href: '/rooms', label: 'Rooms' }}
      width="list"
    >
      <PageState of={of} skeleton={<RowBones n={5} />}>
        {(room) => <Details room={room} {...act} />}
      </PageState>
    </Page>
  );
}

function Details({
  room,
  me,
  onShare,
  onBlock,
  onDelete,
  ...act
}: Omit<RoomDetailsProps, 'of'> & { room: Room & { inside?: boolean } }) {
  const [asking, setAsking] = useState(false);
  const { role, site, rules, people: inside } = room;
  const r = roomView(room, me);
  const mayChange = role !== 'guest';
  const calls = site.calls && (rules.calls ?? true);
  const most = Math.min(room.maxPeople ?? site.maxPeople, site.maxPeople);
  return (
    <>
      <div className="mb-8 flex items-center gap-4 side:gap-5">
        <Emblem name={r.name} size={84} />
        <div className="min-w-0 flex-1">
          <PageTitle>{r.name}</PageTitle>
          <p className="mt-1 text-label text-muted">
            {r.here.length ? `${people(r.here)} · ${happening(r)}` : happening(r)}
            {room.owner && ` · by ${room.owner}`}
          </p>
        </div>
      </div>
      <div className="mb-8 flex gap-3">
        <ButtonLink look="main" href={r.href} grow="phone">
          {r.inside ? 'Go back to the room' : r.here.length ? 'Join' : 'Open the room'}
        </ButtonLink>
        <Button icon={Share2} onClick={onShare} grow="phone">
          Share link
        </Button>
      </div>
      {r.here.length > 0 && (
        <Rows title="Inside now">
          {inside.map((n) => (
            <div key={n} className="flex min-h-14 items-center gap-3">
              <Face name={n} />
              <span className="min-w-0 flex-1 truncate">{n === me ? 'You' : n}</span>
              {role === 'owner' && n !== me && (
                <Button small look="quiet" icon={Ban} onClick={() => onBlock(n)} aria-label={`Block ${n}`}>
                  Block
                </Button>
              )}
            </div>
          ))}
        </Rows>
      )}
      {role === 'owner' && (
        <Rows title="Who can come in">
          <LinkRow
            icon={LEVEL[room.visibility].icon}
            label="Who can open it"
            value={LEVEL[room.visibility].label}
            onClick={act.onLevel}
          />
          <LinkRow
            icon={UserPlus}
            label="People added"
            note={names(room.added, 'They can open it even when it’s private')}
            onClick={() => act.onPeople('added')}
          />
          <LinkRow
            icon={Ban}
            label="People blocked"
            note={names(room.blocked, 'They can’t open it, even with its link')}
            onClick={() => act.onPeople('blocked')}
          />
        </Rows>
      )}
      {mayChange && (
        <Rows title="What this room can do" note="For everyone in it, and at once.">
          <SwitchRow
            icon={Mic}
            label="Calls"
            note={site.calls ? 'Turning this off ends one that’s on' : OFF}
            disabled={!site.calls}
            checked={calls}
            onChange={(on) => act.onRules({ calls: on })}
          />
          <SwitchRow
            icon={MessageCircle}
            label="Live chat"
            note={site.chat ? 'Reactions stay either way' : OFF}
            disabled={!site.chat}
            checked={site.chat && (rules.chat ?? true)}
            onChange={(chat) => act.onRules({ chat })}
          />
          <StepperRow
            icon={Users}
            label="Most people"
            note={
              inside.length > most
                ? `${count(inside.length, 'person is', 'people are')} in it now. Nobody is sent out, but no one else can come in until there’s space.`
                : undefined
            }
            value={most}
            min={2}
            max={site.maxPeople}
            onChange={(n) => act.onMost(n >= site.maxPeople ? null : n)}
          />
          <StepperRow
            icon={Video}
            label="Most people in a call"
            value={Math.min(rules.callMax ?? site.callMax, site.callMax)}
            min={2}
            max={site.callMax}
            disabled={!calls}
            onChange={(callMax) => act.onRules({ callMax })}
          />
        </Rows>
      )}
      {mayChange && (
        <Rows title="This room">
          <LinkRow icon={Pencil} label="Rename" note="Its link stays the same" onClick={act.onRename} />
          {act.onPlaylists && (
            <LinkRow
              icon={ListVideo}
              label="Playlists shared in it"
              value={room.playlists?.length || 'None'}
              onClick={act.onPlaylists}
            />
          )}
          <SwitchRow
            icon={Save}
            label="Keep this room"
            note={room.kept ? 'It stays when everyone has left' : 'It’s deleted soon after everyone has left'}
            checked={room.kept}
            onChange={act.onKeep}
          />
        </Rows>
      )}
      {mayChange && (
        <Button look="danger" icon={Trash2} onClick={() => setAsking(true)}>
          Delete this room
        </Button>
      )}
      <Confirm
        open={asking}
        title={`Delete ${r.name}?`}
        verb="Delete room"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onDelete();
        }}
      >
        Its chat and queue go with it{inside.length ? ', and everyone in it is sent out' : ''}. This can’t be undone.
      </Confirm>
    </>
  );
}
