import type { RoomDetails as Room, RoomRulesOwn } from '@sang/protocol';
import { type Phrase, t } from '@sang/words';
import { Ban, ListVideo, MessageCircle, Mic, Pencil, Save, Share2, Trash2, UserPlus, Users, Video } from 'lucide-react';
import {
  Button,
  ButtonLink,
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
const OFF: Phrase = 'Off for every room in this Sang';
const names = (list: readonly string[], none: string) => (list.length ? people(list) : none);

/** The owner changes everything, the admin all but who gets in, a guest only looks. */
export function RoomDetails({ of, ...act }: RoomDetailsProps) {
  return (
    <Page
      title={of.state === 'ready' ? of.data.name : t('Room')}
      hero
      back={{ href: '/rooms', label: t('Rooms') }}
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
  ...act
}: Omit<RoomDetailsProps, 'of'> & { room: Room & { inside?: boolean } }) {
  const { role, site, rules, people: inside } = room;
  const r = roomView(room, me);
  const mayChange = role !== 'guest';
  const calls = site.calls && (rules.calls ?? true);
  const most = Math.min(room.maxPeople ?? site.maxPeople, site.maxPeople);
  return (
    <>
      <div className="mb-8 flex items-start gap-4 side:items-center side:gap-5">
        <Emblem name={r.name} size={84} />
        <div className="min-w-0 flex-1">
          <PageTitle>{r.name}</PageTitle>
          <p className="mt-1 line-clamp-3 text-label text-muted">
            {r.here.length ? `${people(r.here)} · ${happening(r)}` : happening(r)}
            {room.owner && ` · ${t('by {owner}', { owner: room.owner })}`}
          </p>
        </div>
      </div>
      <div className="mb-8 flex gap-3">
        <ButtonLink look="main" href={r.href} grow="phone">
          {r.inside ? t('Go back to the room') : r.here.length ? t('Join') : t('Open the room')}
        </ButtonLink>
        <Button icon={Share2} onClick={onShare} grow="phone">
          {t('Share link')}
        </Button>
      </div>
      {r.here.length > 0 && (
        <Rows title={t('Inside now')}>
          {inside.map((n) => (
            <div key={n} className="flex min-h-14 items-center gap-3">
              <Face name={n} />
              <span className="min-w-0 flex-1 truncate">{n === me ? t('You') : n}</span>
              {role === 'owner' && n !== me && (
                <Button
                  small
                  look="quiet"
                  icon={Ban}
                  onClick={() => onBlock(n)}
                  aria-label={t('Block {name}', { name: n })}
                >
                  {t('Block')}
                </Button>
              )}
            </div>
          ))}
        </Rows>
      )}
      {role === 'owner' && (
        <Rows title={t('Who can come in')}>
          <LinkRow
            icon={LEVEL[room.visibility].icon}
            label={t('Who can open it')}
            value={t(LEVEL[room.visibility].label)}
            onClick={act.onLevel}
          />
          <LinkRow
            icon={UserPlus}
            label={t('People added')}
            note={names(room.added, t('They can open it even when it’s private'))}
            onClick={() => act.onPeople('added')}
          />
          <LinkRow
            icon={Ban}
            label={t('People blocked')}
            note={names(room.blocked, t('They can’t open it, even with its link'))}
            onClick={() => act.onPeople('blocked')}
          />
        </Rows>
      )}
      {mayChange && (
        <Rows title={t('What this room can do')} note={t('For everyone in it, and at once.')}>
          <SwitchRow
            icon={Mic}
            label={t('Calls')}
            note={site.calls ? t('Turning this off ends one that’s on') : t(OFF)}
            disabled={!site.calls}
            checked={calls}
            onChange={(on) => act.onRules({ calls: on })}
          />
          <SwitchRow
            icon={MessageCircle}
            label={t('Live chat')}
            note={site.chat ? t('Reactions stay either way') : t(OFF)}
            disabled={!site.chat}
            checked={site.chat && (rules.chat ?? true)}
            onChange={(chat) => act.onRules({ chat })}
          />
          <StepperRow
            icon={Users}
            label={t('Most people')}
            note={
              inside.length > most
                ? t('{n} people are in it now. Nobody is sent out, but no one else can come in until there’s space.', {
                    n: inside.length,
                  })
                : undefined
            }
            value={most}
            min={2}
            max={site.maxPeople}
            onChange={(n) => act.onMost(n >= site.maxPeople ? null : n)}
          />
          <StepperRow
            icon={Video}
            label={t('Most people in a call')}
            value={Math.min(rules.callMax ?? site.callMax, site.callMax)}
            min={2}
            max={site.callMax}
            disabled={!calls}
            onChange={(callMax) => act.onRules({ callMax })}
          />
        </Rows>
      )}
      {mayChange && (
        <Rows title={t('This room')}>
          <LinkRow icon={Pencil} label={t('Rename')} note={t('Its link stays the same')} onClick={act.onRename} />
          {act.onPlaylists && (
            <LinkRow
              icon={ListVideo}
              label={t('Playlists shared in it')}
              value={room.playlists?.length || t('None')}
              onClick={act.onPlaylists}
            />
          )}
          <SwitchRow
            icon={Save}
            label={t('Keep this room')}
            note={room.kept ? t('It stays when everyone has left') : t('It’s deleted soon after everyone has left')}
            checked={room.kept}
            onChange={act.onKeep}
          />
        </Rows>
      )}
      {mayChange && (
        <Button look="danger" icon={Trash2} onClick={act.onDelete}>
          {t('Delete this room')}
        </Button>
      )}
    </>
  );
}
