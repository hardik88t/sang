// One room's own page: its name and size, who can open it, what it shares, who
// is inside. The room itself is /r/<id>.
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, ChevronRight, LibraryBig, Lock, Pencil, Pin, PinOff, Play, Share2, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { Avatar } from '@/components/Avatar';
import { RoomPeopleSheet } from '@/components/RoomPeople';
import { RoomSizePicker } from '@/components/RoomSize';
import { LEVEL_LABEL, LEVEL_TEXT, roomLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { RoomLibrariesPicker } from '@/components/library/RoomLibraries';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work');

function Row({ icon, title, sub, onClick, danger }: { icon: ReactNode; title: ReactNode; sub: string; onClick?: () => void; danger?: boolean }) {
  const body = (
    <>
      <span className={`shrink-0 ${danger ? 'text-[var(--bad)]' : ''}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <b className={`block break-words text-[15px] font-medium ${danger ? 'text-[var(--bad)]' : ''}`}>{title}</b>
        <small className="block text-xs text-muted-foreground">{sub}</small>
      </span>
      {onClick && !danger && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </>
  );
  const cls = 'flex w-full items-center gap-4 px-4 py-3 text-left';
  return onClick
    ? <button type="button" onClick={onClick} className={`${cls} cursor-pointer hover:bg-[var(--hover)]`}>{body}</button>
    : <div className={cls}>{body}</div>;
}

export function RoomPage({ roomId }: { roomId: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me(), staleTime: 30_000 });
  const { data: room, error } = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => api.room(roomId),
    refetchInterval: 10_000,
    retry: (n, e) => !(e instanceof ApiError) && n < 2,
  });
  const [edit, setEdit] = useState<{ name: string; maxPeople: number | null } | null>(null);
  const [levelOpen, setLevelOpen] = useState(false);
  const [libsOpen, setLibsOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['room', roomId] }),
    qc.invalidateQueries({ queryKey: ['rooms'] }),
    qc.invalidateQueries({ queryKey: ['movies', roomId] }),
  ]);
  const attempt = async (go: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await go();
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <Link to="/rooms" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Rooms
    </Link>
  );
  if (!room) {
    return (
      <div className="px-4 pt-3 md:px-6 md:pt-5">
        {back}
        <p className="py-10 text-center text-sm text-muted-foreground">{error ? errText(error) : 'Loading…'}</p>
      </div>
    );
  }

  const link = roomLink(roomId);
  const names = room.names || [];
  const locked = Boolean(room.locked && !room.access);
  const libs = room.libraries?.length || 0;

  const save = async () => {
    if (!edit?.name.trim()) return;
    await attempt(async () => {
      const res = await api.updateRoom(roomId, { name: edit.name.trim(), maxPeople: edit.maxPeople });
      setEdit(null);
      await reload();
      if (res.over) toast.info(`${res.people} people are in it now. Nobody is sent out, but no one else can come in until there’s space.`);
      else toast.success('Saved');
    });
  };
  const share = async () => {
    if (room.visibility === 'private') return setLevelOpen(true);     // its link opens it for nobody else
    try {
      if (navigator.share) await navigator.share({ title: room.name, url: link });
      else {
        await navigator.clipboard.writeText(link);
        toast.success('Room link copied');
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setShowLink(true);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-3 pb-8 pt-3 md:px-6 md:pt-5">
      {back}
      <header className="flex items-center gap-3 px-1">
        <Avatar kind="room" name={room.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[24px] font-bold leading-tight">{room.name}</h1>
          <p className="text-sm text-muted-foreground">
            {room.people ? `${room.people} inside` : 'Nobody inside'}
            {room.by ? ` · by ${room.by}` : ''}
          </p>
        </div>
      </header>
      <div className="my-4 flex gap-2">
        <Button className="flex-1" onClick={() => void navigate({ to: '/r/$roomId', params: { roomId } })}><Play className="h-4 w-4" /> Open room</Button>
        <Button className="flex-1" variant="secondary" onClick={() => void share()}><Share2 className="h-4 w-4" /> Share link</Button>
      </div>
      {showLink && <Input readOnly value={link} aria-label="Room link" onFocus={(e) => e.currentTarget.select()} className="mb-4" />}

      {locked ? (
        <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground"><Lock className="h-4 w-4" /> This room has a password. Open it to type it in.</p>
      ) : (
        <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
          <Row
            icon={room.canEdit ? <Pencil className="h-5 w-5" /> : <Users className="h-5 w-5" />}
            title={room.maxPeople ? `${room.maxPeople} people at most` : `Up to ${me?.maxPeople || 8} people`}
            sub={room.canEdit ? 'Change its name or how many people it holds' : 'Chosen by whoever made it'}
            onClick={room.canEdit ? () => setEdit({ name: room.name, maxPeople: room.maxPeople ?? null }) : undefined}
          />
          {room.visibility && (
            <Row
              icon={<VisibilityIcon level={room.visibility} className="h-5 w-5" />}
              title={room.mine ? `Who can open it: ${LEVEL_LABEL[room.visibility]}` : LEVEL_LABEL[room.visibility]}
              sub={!room.mine && room.visibility === 'private' ? 'Only whoever made it, and the people they add' : LEVEL_TEXT.room[room.visibility]}
              onClick={room.mine ? () => setLevelOpen(true) : undefined}
            />
          )}
          {me?.hosted && room.mine && (
            <Row
              icon={<UserPlus className="h-5 w-5" />}
              title={`People added: ${room.added?.length ? room.added.join(', ') : 'none'}`}
              sub="They can open it even when it’s private"
              onClick={() => setPeopleOpen(true)}
            />
          )}
          {room.blocked && (
            <Row
              icon={<Ban className="h-5 w-5" />}
              title={`People blocked: ${room.blocked.length ? room.blocked.join(', ') : 'none'}`}
              sub="They can’t open it, even with its link"
              onClick={() => setBlocksOpen(true)}
            />
          )}
          {me?.hosted && room.mine && (
            <Row
              icon={<LibraryBig className="h-5 w-5" />}
              title={`Playlists shared here: ${libs || 'none'}`}
              sub="What people in this room can pick from"
              onClick={() => setLibsOpen(true)}
            />
          )}
          {me?.hosted && room.canEdit && (
            <Row
              icon={room.pinned ? <PinOff className="h-5 w-5" /> : <Pin className="h-5 w-5" />}
              title={room.pinned ? 'Stop keeping this room' : 'Keep this room'}
              sub={room.pinned ? 'It’s kept even when empty. Without that, it goes once everyone leaves' : 'It goes once everyone leaves, unless you keep it'}
              onClick={() => { if (!busy) void attempt(async () => { await api.pinRoom(roomId, !room.pinned); await reload(); }); }}
            />
          )}
          {room.canEdit && <Row danger icon={<Trash2 className="h-5 w-5" />} title="Delete this room" sub="Everyone in it is sent out" onClick={() => setDeleting(true)} />}
        </div>
      )}

      {names.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-1 px-1 text-base font-bold">Inside now</h2>
          <ul className="m-0 list-none p-0">
            {names.map((n) => (
              <li key={n} className="flex items-center gap-3 px-1 py-2 text-sm font-medium"><Avatar name={n} size="sm" /> <span className="min-w-0 flex-1 truncate">{n}</span>
                {room.blocked && n !== me?.user?.name && n !== room.by && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void attempt(async () => { await api.changeRoomBlocks(roomId, { add: n }); await reload(); toast.success(`Blocked ${n}`); })}
                    aria-label={`Block ${n} from this room`}
                    className="sang-chip-btn"
                  >
                    <Ban className="h-4 w-4" /> Block
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Sheet open={Boolean(edit)} onClose={() => setEdit(null)} title="Edit room">
        {edit && (
          <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4 px-5 pb-4">
            <div className="space-y-1.5">
              <label htmlFor="room-name" className="text-sm font-medium">Room name</label>
              <Input id="room-name" value={edit.name} maxLength={40} required onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </div>
            <RoomSizePicker value={edit.maxPeople} most={me?.maxPeople || 8} onChange={(maxPeople) => setEdit({ ...edit, maxPeople })} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
              <Button type="submit" disabled={busy || !edit.name.trim()}>Save</Button>
            </div>
          </form>
        )}
      </Sheet>
      {room.visibility && (
        <VisibilitySheet
          open={levelOpen}
          onClose={() => setLevelOpen(false)}
          kind="room"
          name={room.name}
          value={room.visibility}
          link={link}
          note={room.added?.length ? `Making it private sends out everyone but you and the people you added: ${room.added.join(', ')}.` : 'Making it private sends anyone else in it out at once.'}
          onChange={async (level) => { await api.setRoomVisibility(roomId, level); await reload(); }}
        />
      )}
      <RoomPeopleSheet
        kind="blocked"
        open={blocksOpen}
        onClose={() => setBlocksOpen(false)}
        roomId={roomId}
        name={room.name}
        people={room.blocked || []}
        isPrivate={room.visibility === 'private'}
        onChanged={reload}
      />
      <RoomPeopleSheet
        kind="added"
        open={peopleOpen}
        onClose={() => setPeopleOpen(false)}
        roomId={roomId}
        name={room.name}
        people={room.added || []}
        isPrivate={room.visibility === 'private'}
        onChanged={reload}
      />
      <Sheet open={libsOpen} onClose={() => setLibsOpen(false)} title="Playlists shared here" subtitle="People in this room can pick from these, your private ones included. Nobody sees them anywhere else because of it.">
        <div className="px-5 pb-4">
          <RoomLibrariesPicker value={room.libraries ?? null} disabled={busy} onChange={(next) => void attempt(async () => { await api.setRoomLibraries(roomId, next); await reload(); })} />
        </div>
      </Sheet>
      <Sheet open={deleting} onClose={() => setDeleting(false)} title={`Delete ${room.name}?`} subtitle="Its chat and queue go with it, and everyone in it is sent out.">
        <div className="flex justify-end gap-2 px-5 pb-4 pt-2">
          <Button variant="secondary" onClick={() => setDeleting(false)}>Cancel</Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => void attempt(async () => {
              await api.deleteRoom(roomId);
              void qc.invalidateQueries({ queryKey: ['rooms'] });
              toast.success('Room deleted');
              void navigate({ to: '/rooms' });
            })}
          >
            Delete
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
