import {
  Copy,
  DoorClosed,
  HardDrive,
  Link2,
  LogOut,
  MessageCircle,
  Mic,
  Plus,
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
  happening,
  IconButton,
  LinkRow,
  type Loaded,
  MoreMenu,
  Page,
  PageState,
  people,
  type RoomView,
  RowBones,
  Rows,
  RowText,
  SearchField,
  StepperRow,
  SwitchRow,
  Tag,
  until,
} from '@/ui';

export interface PersonView {
  id: string;
  name: string;
  admin: boolean;
  trusted: boolean;
  devices: number;
  seenAt: number | null;
  you: boolean;
}
export interface SiteSettings {
  signUps: boolean;
  calls: boolean;
  chat: boolean;
  people: number;
  cameras: number;
}
export interface AdminData {
  people: readonly PersonView[];
  peopleTotal: number;
  morePeople?: () => void;
  invites: ReadonlyArray<{ id: string; note?: string; expiresAt: number }>;
  /** A hidden one has no name: only who owns it and how many are in it. */
  rooms: ReadonlyArray<RoomView & { owner: string; hidden: boolean }>;
  settings: SiteSettings;
  storage: string;
}
export type PersonDo = 'trust' | 'untrust' | 'link' | 'signOut' | 'admin' | 'unadmin' | 'delete';
export interface AdminProps {
  of: Loaded<AdminData>;
  now: number;
  q: string;
  onQ: (q: string) => void;
  onInvite: () => void;
  onEndInvite: (id: string) => void;
  onNewPerson: () => void;
  onPerson: (id: string, what: PersonDo) => void;
  onCloseRoom: (id: string) => void;
  onSettings: (change: Partial<SiteSettings>) => void;
}

const menuFor = (p: PersonView, run: (w: PersonDo) => void) => [
  [
    p.trusted
      ? {
          label: 'Stop trusting',
          icon: StarOff,
          note: 'Films copied for them stay a day, not a week',
          onSelect: () => run('untrust'),
        }
      : {
          label: 'Trust',
          icon: Star,
          note: 'Films copied for them stay a week, not a day',
          onSelect: () => run('trust'),
        },
    !p.admin && {
      label: 'Copy a sign-in link',
      icon: Link2,
      note: `Whoever opens it is signed in as ${p.name}. Works once, for a day`,
      onSelect: () => run('link'),
    },
    { label: 'Sign out everywhere', icon: LogOut, onSelect: () => run('signOut') },
  ],
  [
    !p.you &&
      (p.admin
        ? { label: 'Not an admin any more', icon: ShieldMinus, onSelect: () => run('unadmin') }
        : {
            label: 'Make an admin',
            icon: ShieldCheck,
            note: 'They can do everything on these pages',
            onSelect: () => run('admin'),
          }),
    !p.you && { label: 'Delete account', icon: Trash2, danger: true, onSelect: () => run('delete') },
  ],
];

export function Admin({
  of,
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
    <Page title="Admin" back={{ href: '/you', label: 'You' }} note="Changes here count for everyone." width="detail">
      <PageState of={of} skeleton={<RowBones n={8} />}>
        {(d) => {
          const s = d.settings;
          const rooms = all ? d.rooms : d.rooms.slice(0, 6);
          return (
            <div className="laptop:grid laptop:grid-cols-[minmax(0,1fr)_minmax(0,400px)] laptop:gap-x-10">
              <div>
                <Rows
                  title="People"
                  action={
                    <>
                      <Button small look="main" icon={Link2} onClick={onInvite}>
                        Invite
                      </Button>
                      <IconButton label="Make an account for someone" icon={UserPlus} onClick={onNewPerson} />
                    </>
                  }
                >
                  {(d.peopleTotal > 8 || q) && (
                    <SearchField label="Find someone" value={q} onValue={onQ} className="py-3" />
                  )}
                  {d.people.map((p) => (
                    <div key={p.id} className="flex min-h-15 items-center gap-3 py-1.5">
                      <Face name={p.name} size={38} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2">
                          <span className="truncate">{p.you ? `${p.name} (you)` : p.name}</span>
                          {p.admin ? <Tag>Admin</Tag> : p.trusted && <Tag>Trusted</Tag>}
                        </p>
                        <p className="truncate text-muted text-small">
                          {p.seenAt ? `Here ${ago(p.seenAt, now)}` : 'Not here yet'} ·{' '}
                          {p.devices ? count(p.devices, 'device') : 'signed out'}
                        </p>
                      </div>
                      <MoreMenu name={p.name} groups={menuFor(p, (w) => onPerson(p.id, w))} className="-mr-2" />
                    </div>
                  ))}
                  {!d.people.length && <p className="py-4 text-label text-muted">Nobody called “{q}”.</p>}
                  {d.morePeople && <LinkRow label={`Show more of ${d.peopleTotal}`} onClick={d.morePeople} />}
                </Rows>
                <Rows title="Rooms">
                  {rooms.map((r) => (
                    <div key={r.id} className="flex min-h-15 items-center gap-3 py-1.5">
                      <Emblem name={r.name} size={38} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2">
                          {r.here.length > 0 && <span aria-hidden className="live-dot shrink-0" />}
                          <span className="truncate">{r.hidden ? 'Private room' : r.name}</span>
                        </p>
                        <p className="truncate text-muted text-small">
                          by {r.owner} ·{' '}
                          {r.hidden
                            ? count(r.here.length, 'person inside', 'people inside')
                            : r.here.length
                              ? `${people(r.here)} · ${happening(r)}`
                              : happening(r)}
                        </p>
                      </div>
                      <Button
                        small
                        look="quiet"
                        icon={DoorClosed}
                        onClick={() => onCloseRoom(r.id)}
                        aria-label={`Close ${r.hidden ? `the private room of ${r.owner}` : r.name}`}
                      >
                        Close
                      </Button>
                    </div>
                  ))}
                  {!d.rooms.length && <p className="py-4 text-label text-muted">No rooms.</p>}
                  {d.rooms.length > rooms.length && (
                    <LinkRow label={`Show all ${d.rooms.length}`} onClick={() => setAll(true)} />
                  )}
                </Rows>
              </div>
              <div>
                <Rows title="Coming in">
                  <SwitchRow
                    label="Anyone can make an account"
                    note="Off, people need an invite link"
                    checked={s.signUps}
                    onChange={(signUps) => onSettings({ signUps })}
                  />
                  {d.invites.map((i) => (
                    <div key={i.id} className="flex min-h-14 items-center gap-3 py-2">
                      <RowText
                        icon={Link2}
                        label={i.note ? `Invite for ${i.note}` : 'Invite link'}
                        note={`Not used yet. Ends ${until(i.expiresAt, now)}`}
                      />
                      <Button small look="quiet" onClick={() => onEndInvite(i.id)}>
                        Turn off
                      </Button>
                    </div>
                  ))}
                </Rows>
                <Rows title="What rooms can do" note="A room’s owner can allow less, never more.">
                  <SwitchRow icon={Mic} label="Calls" checked={s.calls} onChange={(calls) => onSettings({ calls })} />
                  <SwitchRow
                    icon={MessageCircle}
                    label="Live chat"
                    checked={s.chat}
                    onChange={(chat) => onSettings({ chat })}
                  />
                  <StepperRow
                    icon={Users}
                    label="People in a room"
                    value={s.people}
                    min={2}
                    max={50}
                    onChange={(n) => onSettings({ people: n })}
                  />
                  <StepperRow
                    icon={Video}
                    label="Cameras in a call"
                    value={s.cameras}
                    min={2}
                    max={8}
                    disabled={!s.calls}
                    onChange={(cameras) => onSettings({ cameras })}
                  />
                </Rows>
                <Rows title="Sang itself">
                  <LinkRow icon={HardDrive} label="Storage" note={d.storage} href="/admin/storage" />
                  <LinkRow icon={ScrollText} label="What admins did" note="The last 90 days" href="/admin/log" />
                </Rows>
              </div>
            </div>
          );
        }}
      </PageState>
    </Page>
  );
}

/** A link that is shown once. Copying is one press, and it says how long it lasts. */
export function LinkOnce({
  link,
  note,
  onCopy,
  onShare,
}: {
  link: string;
  note: string;
  onCopy: () => void;
  onShare?: () => void;
}) {
  return (
    <div>
      <p className="mb-3 select-all break-all rounded-field bg-raised px-3.5 py-3 font-mono text-label" data-hold-menu>
        {link}
      </p>
      <p className="mb-4 text-label text-muted">{note}</p>
      <div className="flex gap-2">
        <Button look="main" icon={Copy} onClick={onCopy}>
          Copy link
        </Button>
        {onShare && (
          <Button icon={Plus} onClick={onShare}>
            Send it
          </Button>
        )}
      </div>
    </div>
  );
}
