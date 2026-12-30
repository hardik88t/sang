import type { Account, AdminRoom, OpenInvite, SiteSettings, Sources as SourcesSaid } from '@sang/protocol';
import { t } from '@sang/words';
import {
  DoorClosed,
  Link2,
  LogOut,
  MessageCircle,
  Mic,
  ScrollText,
  ShieldCheck,
  ShieldMinus,
  Star,
  StarOff,
  Trash2,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { useState } from 'react';
import {
  ago,
  Button,
  count,
  Emblem,
  Face,
  IconButton,
  Link,
  LinkRow,
  type Loaded,
  MoreMenu,
  Page,
  PageState,
  people,
  RowBones,
  Rows,
  RowText,
  SearchField,
  StepperRow,
  SwitchRow,
  Tag,
  until,
} from '@/ui';
import { Sources } from './Sources.tsx';

export interface AdminData {
  people: readonly Account[];
  peopleTotal: number;
  morePeople?: () => void;
  loadingMore?: boolean;
  invites: readonly OpenInvite[];
  rooms: readonly AdminRoom[];
  settings: SiteSettings;
  /** Google may take its time to answer, so the page doesn't wait for this. */
  sources: Loaded<SourcesSaid>;
  /** How full the storage is, once that's known. */
  storage?: string;
}
export type PersonDo = 'trust' | 'untrust' | 'link' | 'signOut' | 'admin' | 'unadmin' | 'delete';
export interface AdminProps {
  of: Loaded<AdminData>;
  /** Your own username: some things nobody does to their own account here. */
  me: string;
  now: number;
  q: string;
  onQ: (q: string) => void;
  onInvite: () => void;
  onEndInvite: (id: string) => void;
  onNewPerson: () => void;
  onPerson: (person: Account, what: PersonDo) => void;
  onCloseRoom: (room: AdminRoom) => void;
  onSettings: (change: Partial<SiteSettings>) => void;
}

/** One that isn't on this admin's own pages has no name here. */
export const roomName = ({ shown, visibility }: AdminRoom) =>
  shown?.name ?? (visibility === 'private' ? t('Private room') : t('Unlisted room'));
const closing = ({ shown, visibility, owner }: AdminRoom) => {
  if (shown) return t('Close {name}', { name: shown.name });
  return visibility === 'private'
    ? t('Close the private room of {owner}', { owner })
    : t('Close the unlisted room of {owner}', { owner });
};
const goingOn = ({ shown, inside }: AdminRoom) => {
  if (!inside) return t('nobody inside');
  const who = shown?.people.length ? people(shown.people) : count(inside, 'person inside', 'people inside');
  return shown?.film ? `${who} · ${shown.film}` : who;
};

const menuFor = (p: Account, you: boolean, run: (w: PersonDo) => void) => [
  [
    p.trusted
      ? {
          label: t('Stop trusting'),
          icon: StarOff,
          note: t('Films copied for them stay a day, not a week'),
          onSelect: () => run('untrust'),
        }
      : {
          label: t('Trust'),
          icon: Star,
          note: t('Films copied for them stay a week, not a day'),
          onSelect: () => run('trust'),
        },
    p.role !== 'admin' && {
      label: t('Make a sign-in link'),
      icon: Link2,
      note: t('Whoever opens it is signed in as {username}. Works once, for a day', { username: p.username }),
      onSelect: () => run('link'),
    },
    { label: t('Sign out everywhere'), icon: LogOut, onSelect: () => run('signOut') },
  ],
  [
    !you &&
      (p.role === 'admin'
        ? { label: t('Not an admin any more'), icon: ShieldMinus, onSelect: () => run('unadmin') }
        : {
            label: t('Make an admin'),
            icon: ShieldCheck,
            note: t('They can do everything on these pages'),
            onSelect: () => run('admin'),
          }),
    !you && { label: t('Delete account'), icon: Trash2, danger: true, onSelect: () => run('delete') },
  ],
];

export function Admin({
  of,
  me,
  now,
  q,
  onQ,
  onInvite,
  onEndInvite,
  onNewPerson,
  onPerson,
  onCloseRoom,
  onSettings,
}: AdminProps) {
  const [all, setAll] = useState(false);
  return (
    <Page
      title={t('Admin')}
      back={{ href: '/you', label: t('You') }}
      note={t('Changes here count for everyone.')}
      width="detail"
    >
      <PageState of={of} skeleton={<RowBones n={8} />}>
        {(d) => {
          const s = d.settings;
          const rooms = all ? d.rooms : d.rooms.slice(0, 6);
          return (
            <div className="laptop:grid laptop:grid-cols-[minmax(0,1fr)_minmax(0,400px)] laptop:gap-x-10">
              <div>
                <Rows
                  title={t('People')}
                  action={
                    <>
                      <Button small look="main" icon={Link2} onClick={onInvite}>
                        {t('Invite')}
                      </Button>
                      <IconButton label={t('Make an account for someone')} icon={UserPlus} onClick={onNewPerson} />
                    </>
                  }
                >
                  {(d.peopleTotal > 8 || q) && (
                    <SearchField label={t('Find someone')} value={q} onValue={onQ} className="py-3" />
                  )}
                  {d.people.map((p) => (
                    <div key={p.id} className="flex min-h-15 items-center gap-3 py-1.5">
                      <Face name={p.username} size={38} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2">
                          <span className="truncate">
                            {p.username === me ? t('{name} (you)', { name: me }) : p.username}
                          </span>
                          {p.role === 'admin' ? <Tag>{t('Admin')}</Tag> : p.trusted && <Tag>{t('Trusted')}</Tag>}
                        </p>
                        <p className="truncate text-muted text-small">
                          {p.seenAt ? t('Here {ago}', { ago: ago(p.seenAt, now) }) : t('Not here yet')} ·{' '}
                          {p.devices ? count(p.devices, 'device') : t('signed out')}
                        </p>
                      </div>
                      <MoreMenu
                        name={p.username}
                        groups={menuFor(p, p.username === me, (w) => onPerson(p, w))}
                        className="-mr-2"
                      />
                    </div>
                  ))}
                  {!d.people.length && <p className="py-4 text-label text-muted">{t('Nobody called “{q}”.', { q })}</p>}
                  {d.morePeople && (
                    <Button look="quiet" busy={d.loadingMore} onClick={d.morePeople} className="my-2">
                      {t('Show more of {n}', { n: d.peopleTotal })}
                    </Button>
                  )}
                </Rows>
                <Rows title={t('Rooms')}>
                  {rooms.map((r) => (
                    <div key={r.id} className="relative flex min-h-15 items-center gap-3 py-1.5">
                      <Emblem name={roomName(r)} size={38} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2">
                          {r.inside > 0 && <span aria-hidden className="live-dot shrink-0" />}
                          {r.shown ? (
                            // Its page has its link and who is in it, and an admin can block someone there.
                            <Link
                              href={`/rooms/${r.shown.link}`}
                              className="truncate after:absolute after:inset-0 after:rounded-field focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent-text mouse:hover:underline"
                            >
                              {r.shown.name}
                            </Link>
                          ) : (
                            <span className="truncate">{roomName(r)}</span>
                          )}
                        </p>
                        <p className="truncate text-muted text-small">
                          {t('by {owner}', { owner: r.owner })} · {goingOn(r)}
                        </p>
                      </div>
                      <Button
                        small
                        look="quiet"
                        className="z-1"
                        icon={DoorClosed}
                        onClick={() => onCloseRoom(r)}
                        aria-label={closing(r)}
                      >
                        {t('Close')}
                      </Button>
                    </div>
                  ))}
                  {!d.rooms.length && <p className="py-4 text-label text-muted">{t('No rooms.')}</p>}
                  {d.rooms.length > rooms.length && (
                    <LinkRow label={t('Show all {n}', { n: d.rooms.length })} onClick={() => setAll(true)} />
                  )}
                </Rows>
              </div>
              <div>
                <Rows title={t('Coming in')}>
                  <SwitchRow
                    label={t('Anyone can make an account')}
                    note={t('Off, people need an invite link')}
                    checked={s.signUps}
                    onChange={(signUps) => onSettings({ signUps })}
                  />
                  {d.invites.map((i) => (
                    <div key={i.id} className="flex min-h-14 items-center gap-4 py-2">
                      <RowText
                        icon={Link2}
                        label={i.by === me ? t('Your invite link') : t('Invite link from {by}', { by: i.by })}
                        note={t('Not used yet. Ends {when}', { when: until(i.expiresAt, now) })}
                      />
                      <Button small look="quiet" onClick={() => onEndInvite(i.id)}>
                        {t('Turn off')}
                      </Button>
                    </div>
                  ))}
                </Rows>
                <Rows title={t('What rooms can do')} note={t('A room’s owner can allow less, never more.')}>
                  <SwitchRow
                    icon={Mic}
                    label={t('Calls')}
                    checked={s.calls}
                    onChange={(calls) => onSettings({ calls })}
                  />
                  <SwitchRow
                    icon={MessageCircle}
                    label={t('Live chat')}
                    checked={s.chat}
                    onChange={(chat) => onSettings({ chat })}
                  />
                  <StepperRow
                    icon={Users}
                    label={t('People in a room')}
                    value={s.maxPeople}
                    min={2}
                    max={50}
                    onChange={(n) => onSettings({ maxPeople: n })}
                  />
                  <StepperRow
                    icon={Video}
                    label={t('Cameras in a call')}
                    value={s.callMax}
                    min={2}
                    max={8}
                    disabled={!s.calls}
                    onChange={(callMax) => onSettings({ callMax })}
                  />
                </Rows>
                <Sources of={d.sources} used={d.storage} now={now} />
                <Rows title={t('Sang itself')}>
                  <LinkRow
                    icon={ScrollText}
                    label={t('What admins did')}
                    note={t('The last 90 days')}
                    href="/admin/log"
                  />
                </Rows>
              </div>
            </div>
          );
        }}
      </PageState>
    </Page>
  );
}
