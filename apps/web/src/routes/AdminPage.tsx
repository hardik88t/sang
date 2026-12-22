import * as React from 'react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Copy, LogOut, Minus, Plus, ShieldCheck, Trash2, UserMinus, UserPlus } from 'lucide-react';
import type { AdminOverview } from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input, Switch } from '@/components/ui/primitives';
import { toast } from 'sonner';
import { createSwitchSaver, type Switches } from '@/lib/switchSaver';

const SWITCH_NAME: Record<string, string> = { signups: 'Sign-ups', videoCalls: 'Calls', voiceChat: 'Voice chat', chat: 'Live chat', maxPeople: 'People per room', callMax: 'Cameras per call' };

export function AdminPage() {
  const qc = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [newUser, setNewUser] = useState('');
  const [newPass, setNewPass] = useState('');
  const [armedDelete, setArmedDelete] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => api.adminOverview(),
    refetchInterval: 8000,
  });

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
    onSuccess: async (inv) => {
      refresh();
      try {
        await navigator.clipboard.writeText(inv.url);
        toast.success('1-time invite link copied (valid 24h)');
      } catch {
        toast.info(inv.url);
      }
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not create invite'),
  });

  const revokeInviteMut = useMutation({
    mutationFn: (code: string) => api.adminDeleteInvite(code),
    onSuccess: () => { refresh(); toast.success('Invite revoked'); },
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
    onSuccess: () => { refresh(); toast.success('Signed user out of all devices'); },
  });

  const deleteUserMut = useMutation({
    mutationFn: (id: number) => api.adminDeleteUser(id),
    onSuccess: () => { setArmedDelete(null); refresh(); toast.success('Account deleted'); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Delete failed'),
  });

  const kickMut = useMutation({
    mutationFn: ({ roomId, id }: { roomId: string; id: number }) => api.adminKick(roomId, id, 10),
    onSuccess: () => { refresh(); toast.success('Removed from room for 10 min'); },
  });

  const deleteRoomMut = useMutation({
    mutationFn: (id: string) => api.adminCloseRoom(id),
    onSuccess: () => { setArmedDelete(null); refresh(); toast.success('Room deleted'); },
  });

  const confirmTap = (key: string, fn: () => void) => {
    if (armedDelete !== key) {
      setArmedDelete(key);
      setTimeout(() => setArmedDelete((v) => (v === key ? null : v)), 3500);
      return;
    }
    fn();
  };

  if (isLoading) return <div className="px-4 md:px-6 py-5"><p className="text-sm text-muted-foreground">Loading admin console…</p></div>;
  if (error || !data) {
    return (
      <div className="px-4 md:px-6 py-5">
        <Card className="max-w-md p-6 space-y-2">
          <h1 className="font-bold text-base">Admin access required</h1>
          <p className="text-sm text-muted-foreground">
            {error instanceof ApiError ? error.message : 'Sign in as the owner account to manage Sang.'}
          </p>
        </Card>
      </div>
    );
  }

  const switches = { ...data.switches, ...draft } as typeof data.switches;
  const signups = draft.signups ?? data.signups;
  const liveRooms = data.rooms.filter((r) => r.people > 0).length;

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold tracking-tight">Admin Console</h1>
          <Badge variant="primary"><ShieldCheck className="h-3 w-3" /> Owner</Badge>
        </div>
        <Button size="sm" onClick={() => inviteMut.mutate()} disabled={inviteMut.isPending}>
          <Plus className="h-3.5 w-3.5" /> 1-Time Invite
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-3.5 text-center">
          <div className="text-2xl font-bold">{data.users.length}</div>
          <div className="text-xs text-muted-foreground">Users</div>
        </Card>
        <Card className="p-3.5 text-center">
          <div className="text-2xl font-bold">{liveRooms}</div>
          <div className="text-xs text-muted-foreground">Live rooms</div>
        </Card>
        <Card className="p-3.5 text-center">
          <div className="text-2xl font-bold">{data.libraries}</div>
          <div className="text-xs text-muted-foreground">Playlists</div>
        </Card>
        <Card className="p-3.5 text-center">
          <div className="text-2xl font-bold">{data.media ?? 0}</div>
          <div className="text-xs text-muted-foreground">Media items</div>
        </Card>
      </div>

      {/* Media sources */}
      <Card className="p-4 space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Media sources</h2>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span>Google Drive</span>
          <Badge variant={data.driveKey ? 'success' : 'warn'}>{data.driveKey ? 'API key set' : 'No API key'}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          {data.driveKey
            ? 'Each phone fetches Drive films straight from Google. If Google blocks a network for too many requests, it lifts on its own after a few hours.'
            : 'Drive folders and videos need SANG_DRIVE_KEY set on the Worker.'}
        </p>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span>YouTube and video links</span>
          <Badge variant="success">Ready</Badge>
        </div>
        <Link to="/library" className="inline-block pt-1 text-xs font-medium text-[var(--link)] hover:underline">Open the Library</Link>
      </Card>

      {/* Sign-ups & Invites */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Access &amp; Invites</h2>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Open public sign-ups</div>
            <div className="text-xs text-muted-foreground">
              {signups === 'open' ? 'Anyone can register an account' : 'Closed — 1-time invite link only (recommended)'}
            </div>
          </div>
          <Switch
            aria-label="Open public sign-ups"
            checked={signups === 'open'}
            onCheckedChange={(on) => setSwitch('signups', on ? 'open' : 'closed')}
          />
        </div>

        {data.invites.length > 0 && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="text-xs font-medium text-muted-foreground">Active 1-time invite links</div>
            {data.invites.map((inv) => {
              const url = `${location.origin}/invite/${inv.code}`;
              return (
                <div key={inv.code} className="flex items-center justify-between gap-2 rounded-lg bg-secondary/60 px-3 py-2 text-xs">
                  <code className="truncate font-mono">{inv.code}</code>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await navigator.clipboard.writeText(url).catch(() => {});
                        toast.success('Invite link copied');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => revokeInviteMut.mutate(inv.code)}>
                      Revoke
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Accounts */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Accounts</h2>
          <Button size="sm" variant="secondary" onClick={() => setAddOpen((v) => !v)}>
            <UserPlus className="h-3.5 w-3.5" /> Add user
          </Button>
        </div>

        {addOpen && (
          <form onSubmit={(e) => addUserMut.mutate(e)} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] pt-1">
            <Input placeholder="Username" required minLength={2} maxLength={24} value={newUser} onChange={(e) => setNewUser(e.target.value)} />
            <Input type="password" placeholder="Password (8+ chars)" required minLength={8} value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            <Button type="submit" disabled={addUserMut.isPending}>Create</Button>
          </form>
        )}

        <div className="divide-y divide-border">
          {data.users.map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar name={u.username} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <span className="truncate">{u.username}</span>
                    {u.role === 'admin' && <Badge variant="primary">Admin</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">{u.sessions} active session{u.sessions === 1 ? '' : 's'}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="secondary" onClick={() => revokeUserMut.mutate(u.id)}>
                  <LogOut className="h-3.5 w-3.5" /> Sign out
                </Button>
                {u.role !== 'admin' && (
                  <Button size="sm" variant="destructive" onClick={() => confirmTap(`u:${u.id}`, () => deleteUserMut.mutate(u.id))}>
                    <Trash2 className="h-3.5 w-3.5" />
                    {armedDelete === `u:${u.id}` ? 'Sure?' : 'Delete'}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Live Rooms */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Rooms</h2>
        {data.rooms.length === 0 && <p className="text-xs text-muted-foreground">No rooms created yet.</p>}
        <div className="space-y-2.5">
          {data.rooms.map((r) => (
            <div key={r.id} className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar kind="room" name={r.name} size="sm" />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{r.name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {r.concealed
                        ? `by ${r.by} · ${r.people ? `${r.people} inside` : 'empty'}`
                        : r.people > 0 ? `${r.people} watching · ${r.watching || 'idle'}` : 'Empty'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!r.concealed && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await navigator.clipboard.writeText(`${location.origin}/r/${r.id}`).catch(() => {});
                        toast.success('Room link copied');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy link
                    </Button>
                  )}
                  <Button size="sm" variant="destructive" onClick={() => confirmTap(`r:${r.id}`, () => deleteRoomMut.mutate(r.id))}>
                    {armedDelete === `r:${r.id}` ? 'Sure?' : 'Close'}
                  </Button>
                </div>
              </div>
              {r.members.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {r.members.map((m) => (
                    <Button
                      key={m.id}
                      size="sm"
                      variant="secondary"
                      onClick={() => kickMut.mutate({ roomId: r.id, id: m.id })}
                    >
                      <UserMinus className="h-3.5 w-3.5 text-destructive" /> Kick {m.name}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Server-Enforced Site Switches */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Site Switches (Server-Enforced)</h2>
        {([
          ['videoCalls', 'Calls (video + voice)', 'Allow WebRTC calls in rooms'],
          ['voiceChat', 'Voice chat', 'Allow audio-only room voice'],
          ['chat', 'Live chat', 'Allow room chat messages'],
        ] as const).map(([key, title, sub]) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">{title}</div>
              <div className="text-xs text-muted-foreground">{sub}</div>
            </div>
            <Switch
              aria-label={title}
              checked={Boolean(switches[key])}
              onCheckedChange={(on) => setSwitch(key, on)}
            />
          </div>
        ))}
        {([
          ['maxPeople', 'People per room', 'Most people in one room at once', 2, 50],
          ['callMax', 'Cameras per call', 'Most people on one video call', 2, 8],
        ] as const).map(([key, title, sub, min0, max0]) => {
          const min = data.limits[key]?.min ?? min0;
          const max = data.limits[key]?.max ?? max0;
          const value = switches[key];
          return (
            <div key={key} className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{title}</div>
                <div className="text-xs text-muted-foreground">{sub}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-8 px-0"
                  aria-label={`Fewer: ${title}`}
                  disabled={value <= min}
                  onClick={() => setSwitch(key, value - 1)}
                >
                  <Minus className="h-3.5 w-3.5" />
                </Button>
                <span className="w-7 text-center text-sm font-bold tabular-nums">{value}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-8 px-0"
                  aria-label={`More: ${title}`}
                  disabled={value >= max}
                  onClick={() => setSwitch(key, value + 1)}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          );
        })}
        <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
          <span className="text-muted-foreground">Google Drive API key</span>
          <Badge variant={data.driveKey ? 'success' : 'warn'}>{data.driveKey ? 'Configured' : 'Not set'}</Badge>
        </div>
      </Card>
    </div>
  );
}
