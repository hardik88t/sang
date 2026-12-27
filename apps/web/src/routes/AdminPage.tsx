import * as React from 'react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Camera, ChevronRight, Cloud, Copy, DoorOpen, KeyRound, Link2, HardDrive, LogOut, MessageSquare, Mic, Plus, Trash2, UserCheck, UserMinus, UserPlus, Users, Video, X } from 'lucide-react';
import type { AdminOverview } from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/button';
import { MenuButton, MenuSheet, type MenuView } from '@/components/library/MenuSheet';
import { NumberControl, SettingsPageFrame, SettingsRow, SettingsSection } from '@/components/SettingRows';
import { Badge, Input, Sheet, Switch } from '@/components/ui/primitives';
import { toast } from 'sonner';
import { gb } from '@/lib/storage';
import { createSwitchSaver, type Switches } from '@/lib/switchSaver';

const SWITCH_NAME: Record<string, string> = { signups: 'Sign-ups', videoCalls: 'Calls', voiceChat: 'Voice chat', chat: 'Live chat', maxPeople: 'People per room', callMax: 'Cameras per call' };

export function AdminPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [addOpen, setAddOpen] = useState(false);
  const [newUser, setNewUser] = useState('');
  const [newPass, setNewPass] = useState('');
  const [menu, setMenu] = useState<MenuView | null>(null);
  // What's about to be deleted, asked once more.
  const [sure, setSure] = useState<{ title: string; text: string; button: string; go: () => void } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => api.adminOverview(),
    refetchInterval: 8000,
  });

  const storage = useQuery({ queryKey: ['admin-storage'], queryFn: () => api.adminStorage(), enabled: Boolean(data?.copies) });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-overview'] });
    void qc.invalidateQueries({ queryKey: ['me'] });
  };

  // Tapped, and not saved yet: shown in place of what the server last said.
  const [draft, setDraft] = useState<Switches>({});
  const [setSwitch] = useState(() => createSwitchSaver({
    save: async ({ signups, ...switches }) => {
      const res = await api.adminUpdateSettings({
        ...(signups ? { signups: signups as 'open' | 'closed' } : {}),
        ...(Object.keys(switches).length ? { switches } : {}),
      });
      return { ...res.switches, ...(res.signups ? { signups: res.signups } : {}) };
    },
    onDraft: setDraft,
    onSaved: ({ signups, ...now }) => {
      // A list asked for before the save would bring the old number back.
      void qc.cancelQueries({ queryKey: ['admin-overview'] });
      qc.setQueryData<AdminOverview>(['admin-overview'], (old) => old && { ...old, ...(signups ? { signups: signups as AdminOverview['signups'] } : {}), switches: { ...old.switches, ...now } });
      void qc.invalidateQueries({ queryKey: ['me'] });
      toast.success('Settings updated', { id: 'switches' });
    },
    onFailed: (err, keys) => toast.error(
      `${keys.map((k) => SWITCH_NAME[k] || k).join(', ')} didn’t save, so it’s back to what it was. ${err instanceof ApiError ? err.message : 'Check your connection and try again.'}`,
      { id: 'switches' },
    ),
  }));

  const inviteMut = useMutation({
    mutationFn: () => api.adminCreateInvite(),
    onSuccess: (inv) => {
      refresh();
      void copy(inv.url, 'Invite link copied. It works once, for 24 hours.');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not create invite'),
  });

  const revokeInviteMut = useMutation({
    mutationFn: (code: string) => api.adminDeleteInvite(code),
    onSuccess: () => { refresh(); toast.success('Invite link turned off'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'That didn’t work. Try again.'),
  });

  const addUserMut = useMutation({
    mutationFn: (e: React.FormEvent) => {
      e.preventDefault();
      return api.adminCreateUser({ username: newUser.trim().toLowerCase(), password: newPass });
    },
    onSuccess: () => {
      setNewUser('');
      setNewPass('');
      setAddOpen(false);
      refresh();
      toast.success('Account created');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not create user'),
  });

  const revokeUserMut = useMutation({
    mutationFn: (id: number) => api.adminRevokeUser(id),
    onSuccess: () => { refresh(); toast.success('Signed out on every device'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'That didn’t work. Try again.'),
  });

  const loginLinkMut = useMutation({
    mutationFn: ({ id }: { id: number; name: string }) => api.adminLoginLink(id),
    onSuccess: ({ url }, { name }) => void copy(url, `Sign-in link for ${name} copied. It works once, for 24 hours.`),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'That didn’t work. Try again.'),
  });

  const trustMut = useMutation({
    mutationFn: ({ id, trusted }: { id: number; trusted: boolean }) => api.adminTrust(id, trusted),
    onSuccess: (_, { trusted }) => { refresh(); void qc.invalidateQueries({ queryKey: ['admin-storage'] }); toast.success(trusted ? 'Their copies stay a week now' : 'Their copies stay a day now'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'That didn’t work. Try again.'),
  });

  const deleteUserMut = useMutation({
    mutationFn: (id: number) => api.adminDeleteUser(id),
    onSuccess: () => { refresh(); toast.success('Account deleted'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Delete failed'),
  });

  const kickMut = useMutation({
    mutationFn: ({ roomId, id }: { roomId: string; id: number }) => api.adminKick(roomId, id, 10),
    onSuccess: () => { refresh(); toast.success('Out of the room for 10 minutes'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'That didn’t work. Try again.'),
  });

  const deleteRoomMut = useMutation({
    mutationFn: (id: string) => api.adminCloseRoom(id),
    onSuccess: () => { refresh(); toast.success('Room closed'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'That didn’t work. Try again.'),
  });

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
    } catch {
      toast.info(text, { duration: 15_000 });
    }
  };

  if (isLoading) return <SettingsPageFrame title="Admin console" sub="Loading…">{null}</SettingsPageFrame>;
  if (error || !data) {
    return (
      <SettingsPageFrame title="Admin console" sub={error instanceof ApiError ? error.message : 'Sign in with the owner’s account to manage Sang.'}>{null}</SettingsPageFrame>
    );
  }

  const switches = { ...data.switches, ...draft } as typeof data.switches;
  const signups = draft.signups ?? data.signups;
  const liveRooms = data.rooms.filter((r) => r.people > 0).length;

  const userMenu = (u: AdminOverview['users'][number]) => setMenu({
    title: u.username,
    actions: [
      ...(data.copies && u.role !== 'admin'
        ? [{
            label: u.trusted ? 'Stop trusting' : 'Trust',
            icon: UserCheck,
            sub: u.trusted ? 'Film copies made for them stay a day' : 'Film copies made for them stay a week, not a day',
            onClick: () => trustMut.mutate({ id: u.id, trusted: !u.trusted }),
          }]
        : []),
      ...(u.role !== 'admin'
        ? [{ label: 'Copy sign-in link', icon: KeyRound, sub: `Whoever opens it is signed in as ${u.username}. Works once, for 24 hours`, onClick: () => loginLinkMut.mutate({ id: u.id, name: u.username }) }]
        : []),
      { label: 'Sign out everywhere', icon: LogOut, sub: 'On every device they use, and sign-in links stop working', onClick: () => revokeUserMut.mutate(u.id) },
      ...(u.role !== 'admin'
        ? [{
            label: 'Delete account',
            icon: Trash2,
            danger: true,
            onClick: () => setSure({ title: `Delete ${u.username}?`, text: 'Their account goes, and they’re signed out everywhere. This can’t be undone.', button: 'Delete', go: () => deleteUserMut.mutate(u.id) }),
          }]
        : []),
    ],
  });
  const roomMenu = (r: AdminOverview['rooms'][number]) => setMenu({
    title: r.name,
    actions: [
      ...(!r.concealed ? [{ label: 'Copy link', icon: Copy, onClick: () => void copy(`${location.origin}/r/${r.id}`, 'Room link copied') }] : []),
      ...r.members.map((m) => ({ label: `Remove ${m.name}`, icon: UserMinus, sub: 'They can come back in 10 minutes', onClick: () => kickMut.mutate({ roomId: r.id, id: m.id }) })),
      {
        label: 'Close room',
        icon: Trash2,
        danger: true,
        onClick: () => setSure({ title: `Close ${r.name}?`, text: 'The room is deleted, and everyone in it goes back to the room list.', button: 'Close room', go: () => deleteRoomMut.mutate(r.id) }),
      },
    ],
  });

  return (
    <SettingsPageFrame
      title="Admin console"
      sub="Changes here count for everyone."
      action={<Button onClick={() => inviteMut.mutate()} disabled={inviteMut.isPending}><Plus className="h-4 w-4" /> Invite link</Button>}
    >
      <div className="mx-3 mt-4 grid grid-cols-4 gap-2 sm:mx-0">
        {([[data.users.length, 'People'], [liveRooms, 'Live rooms'], [data.libraries, 'Playlists'], [data.media ?? 0, 'Videos']] as const).map(([n, name]) => (
          <div key={name} className="min-w-0 rounded-xl bg-[var(--chip)] px-2 py-3 text-center">
            <div className="text-[20px] font-bold leading-6 tabular-nums">{n}</div>
            <div className="truncate text-xs text-muted-foreground">{name}</div>
          </div>
        ))}
      </div>

      <SettingsSection
        title="People"
        action={(
          <button type="button" className="sang-chip-btn" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>
            <UserPlus className="h-4 w-4" /> Add person
          </button>
        )}
      >
        {addOpen && (
          <form onSubmit={(e) => addUserMut.mutate(e)} className="mx-3 grid gap-2 py-2 sm:mx-0 sm:grid-cols-[1fr_1fr_auto]">
            <Input placeholder="Username" aria-label="Username" autoComplete="off" required minLength={2} maxLength={24} value={newUser} onChange={(e) => setNewUser(e.target.value)} />
            <Input type="password" placeholder="Password, 8 or more letters" aria-label="Password" autoComplete="new-password" required minLength={8} value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            <Button type="submit" className="h-10" disabled={addUserMut.isPending}>Create</Button>
          </form>
        )}
        {data.users.map((u) => (
          <SettingsRow
            key={u.id}
            picture={<Avatar name={u.username} size="sm" />}
            name={<span className="flex items-center gap-2"><span className="truncate">{u.username}</span>{u.role === 'admin' ? <Badge>Admin</Badge> : data.copies && u.trusted && <Badge>Trusted</Badge>}</span>}
            sub={u.sessions === 0 ? 'Signed out' : `Signed in on ${u.sessions} ${u.sessions === 1 ? 'device' : 'devices'}`}
          >
            <MenuButton name={u.username} onClick={() => userMenu(u)} className="-mr-2" />
          </SettingsRow>
        ))}
        <SettingsRow icon={DoorOpen} name="Anyone can sign up" sub={signups === 'open' ? 'Everyone who opens Sang can make an account' : 'Off: only people with an invite link'}>
          <Switch aria-label="Anyone can sign up" checked={signups === 'open'} onCheckedChange={(on) => setSwitch('signups', on ? 'open' : 'closed')} />
        </SettingsRow>
        {data.invites.length > 0 && (
          <>
            <h3 className="px-3 pb-1 pt-3 text-[13px] sm:px-2 font-medium text-muted-foreground">Invite links not used yet</h3>
            {data.invites.map((inv) => (
              <SettingsRow key={inv.code} icon={Link2} name={<code className="block truncate font-mono text-[13px]">{inv.code}</code>}>
                <button type="button" className="sang-icon-btn" title="Copy the invite link" aria-label="Copy the invite link" onClick={() => void copy(`${location.origin}/invite/${inv.code}`, 'Invite link copied')}>
                  <Copy className="h-5 w-5" />
                </button>
                <button type="button" className="sang-icon-btn -ml-3 -mr-2" title="Turn this link off" aria-label="Turn this invite link off" onClick={() => revokeInviteMut.mutate(inv.code)}>
                  <X className="h-5 w-5" />
                </button>
              </SettingsRow>
            ))}
          </>
        )}
      </SettingsSection>

      <SettingsSection title="Rooms">
        {data.rooms.length === 0 && <p className="mx-3 py-2 text-sm text-muted-foreground sm:mx-0">No rooms yet.</p>}
        {data.rooms.map((r) => (
          <SettingsRow
            key={r.id}
            picture={<Avatar kind="room" name={r.name} size="sm" className="rounded-lg" />}
            name={<span className="line-clamp-1 break-all">{r.name}</span>}
            sub={(
              <span className="line-clamp-2">
                {r.concealed
                  ? `By ${r.by} · ${r.people ? `${r.people} inside` : 'Nobody here'}`
                  : r.people > 0 ? `${r.people} watching · ${r.watching || 'Nothing playing'}` : 'Nobody here'}
                {r.members.length > 0 && ` · ${r.members.map((m) => m.name).join(', ')}`}
              </span>
            )}
          >
            <MenuButton name={r.name} onClick={() => roomMenu(r)} className="-mr-2" />
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title="What rooms can do">
        {([
          ['videoCalls', 'Calls', 'Video and voice calls in rooms', Video],
          ['voiceChat', 'Voice chat', 'Talking in a room without video', Mic],
          ['chat', 'Live chat', 'Messages in rooms', MessageSquare],
        ] as const).map(([key, name, sub, icon]) => (
          <SettingsRow key={key} icon={icon} name={name} sub={sub}>
            <Switch aria-label={name} checked={Boolean(switches[key])} onCheckedChange={(on) => setSwitch(key, on)} />
          </SettingsRow>
        ))}
        {([
          ['maxPeople', 'People per room', 'The most in one room at once', 2, 50, Users],
          ['callMax', 'Cameras per call', 'The most on one video call', 2, 8, Camera],
        ] as const).map(([key, name, sub, min, max, icon]) => (
          <SettingsRow key={key} icon={icon} name={name} sub={sub}>
            <NumberControl name={name} value={switches[key]} min={data.limits[key]?.min ?? min} max={data.limits[key]?.max ?? max} onChange={(n) => setSwitch(key, n)} />
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title="Video sources" action={<Link to="/library" className="sang-chip-btn">Open Library</Link>}>
        <SettingsRow
          icon={Cloud}
          name="Google Drive"
          sub={data.driveKey
            ? 'Each phone gets Drive films straight from Google. If Google blocks a network for asking too often, that ends by itself after a few hours.'
            : 'Drive folders and videos need SANG_DRIVE_KEY set for this Sang.'}
        >
          <Badge variant={data.driveKey ? 'success' : 'warn'} className="shrink-0">{data.driveKey ? 'Ready' : 'No key'}</Badge>
        </SettingsRow>
        {data.copies && (
          <SettingsRow
            icon={HardDrive}
            name="Storage"
            sub={storage.data ? `${gb(storage.data.used)} of ${gb(storage.data.limit)} used${storage.data.used >= storage.data.warn ? ' · Nearly full' : ''}` : 'Copies of films that wouldn’t play from their link'}
            onClick={() => void navigate({ to: '/admin/storage' })}
          >
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
          </SettingsRow>
        )}
        <SettingsRow icon={Link2} name="YouTube and video links"><Badge variant="success" className="shrink-0">Ready</Badge></SettingsRow>
      </SettingsSection>

      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
      <Sheet open={Boolean(sure)} onClose={() => setSure(null)} title={sure?.title}>
        <div className="space-y-4 px-5 pb-4">
          <p className="text-sm text-muted-foreground">{sure?.text}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSure(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { sure?.go(); setSure(null); }}><Trash2 className="h-4 w-4" /> {sure?.button}</Button>
          </div>
        </div>
      </Sheet>
    </SettingsPageFrame>
  );
}
