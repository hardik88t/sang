// Playing a film from outside a room, the way Home's cards do it (HomePage
// launchFilm): offline, a saved copy plays solo; in a room's mini player, ask
// (Up Next / play there / a separate Watch); else the room you were last in,
// or a new Watch when there's no room; else ask which room.
import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListPlus, Play, Plus, User } from 'lucide-react';
import { toast } from 'sonner';
import { tidyTitle, type RoomSummary } from '@sang/core';
import { api } from '@/lib/api';
import { roomSocket } from '@/lib/roomSocket';
import { playAllAfter, queueMessage, type PlayAllItem } from '@/lib/playAll';
import { listSavedFilms, type SavedFilmEntry } from '@/lib/saver';
import { useDownloads } from '@/lib/downloads';
import { useShell } from '@/components/ShellContext';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';

interface Pick {
  path: string;
  title: string;
  pos?: number;
  /** Play all: what comes after it, and from which playlist. */
  rest?: PlayAllItem[];
  from?: string;
}

export function usePlayLauncher() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { mini } = useShell();
  const downloads = useDownloads();
  const { data: rooms = [] } = useQuery({ queryKey: ['rooms'], queryFn: () => api.rooms(), refetchInterval: 10_000 });
  const [saved, setSaved] = useState<SavedFilmEntry[]>([]);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [pick, setPick] = useState<Pick | null>(null);

  useEffect(() => {
    void listSavedFilms().then(setSaved).catch(() => {});
  }, [downloads.finished]);
  useEffect(() => {
    const onNet = () => setOffline(!navigator.onLine);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    return () => {
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, []);

  const savedFor = (path: string) => saved.find((s) => s.movie === path || s.path === path) || saved.find((s) => s.path.includes(encodeURIComponent(path)));
  const at = (pos?: number) => (pos && pos > 30 ? { t: Math.floor(pos) } : {});

  const startWatch = async ({ path, title, pos, rest = [], from = '' }: Pick) => {
    playAllAfter(path, from, rest);
    try {
      const created = await api.createRoom({ name: (title.trim() || 'Watch party').slice(0, 20), ephemeral: true });
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      void navigate({ to: '/r/$roomId', params: { roomId: created.id }, search: { play: path, ...at(pos) } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const playIn = (roomId: string, { path, pos, rest = [], from = '' }: Pick) => {
    playAllAfter(path, from, rest);
    void navigate({ to: '/r/$roomId', params: { roomId }, search: { play: path, ...at(pos) } });
  };
  const playSolo = (path: string, title: string, pos?: number) => {
    const sv = savedFor(path);
    if (sv) void navigate({ to: '/solo', search: { src: sv.path, movie: path, title, ...at(pos) } });
  };

  const launch = (path: string, title: string, pos?: number, rest?: PlayAllItem[], from?: string) => {
    const it: Pick = { path, title, pos, rest, from };
    if (offline) {
      if (savedFor(path)) playSolo(path, title, pos);
      else toast.info('You are offline — only downloaded films can play right now.');
      return;
    }
    if (mini) {
      setPick(it);
      return;
    }
    // Never straight into a public room of someone else's that you haven't been in.
    const eligible = rooms.filter((r) => (!r.locked || r.access) && (r.mine !== false || Boolean(r.joined)));
    const lastId = localStorage.getItem('wp-last-room');
    const candidate = eligible.find((r) => r.id === lastId) || (eligible.length === 1 ? eligible[0] : null);
    const busyElsewhere = Boolean(candidate && candidate.people > 0 && candidate.watching && candidate.watching !== path);
    if (candidate && !busyElsewhere) return playIn(candidate.id, it);
    if (eligible.length === 0) return void startWatch(it);
    setPick(it);
  };

  const describeRoom = (r: RoomSummary) => {
    if (r.locked && !r.access) return r.people ? `${r.people} ${r.people === 1 ? 'person' : 'people'} inside` : 'Nobody here';
    if (r.watching) return `${r.playing ? 'Watching' : 'Paused on'} ${tidyTitle(r.watching)}`;
    return r.names.length ? r.names.join(', ') : 'Nobody here';
  };

  const sheet = (
    <Sheet
      open={Boolean(pick)}
      onClose={() => setPick(null)}
      title={mini ? `Currently in ${mini.roomName}` : 'How would you like to watch?'}
      subtitle={pick?.title}
    >
      {pick && (
        <div className="space-y-2 px-5 pb-4">
          {mini ? (
            <>
              <Button
                className="w-full justify-start"
                onClick={() => {
                  if (pick.rest?.length) roomSocket.send(queueMessage(pick.from || '', [pick, ...pick.rest]));
                  else roomSocket.send({ type: 'queue-add', ...(pick.path.startsWith('url:') ? { url: pick.path.slice(4) } : { movie: pick.path }), title: pick.title });
                  toast.success(`Added ${pick.rest?.length ? `${pick.rest.length + 1} videos` : `“${pick.title}”`} to Up Next in ${mini.roomName}`);
                  setPick(null);
                }}
              >
                <ListPlus className="h-4 w-4" />
                Add to Up Next (doesn’t interrupt friends)
              </Button>
              <Button
                variant="secondary"
                className="w-full justify-start"
                onClick={() => {
                  setPick(null);
                  playIn(mini.roomId, pick);
                }}
              >
                <Play className="h-4 w-4" />
                Play now for everyone in {mini.roomName}
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  setPick(null);
                  void startWatch(pick);
                }}
              >
                <Plus className="h-4 w-4" />
                Start a separate Watch
              </Button>
            </>
          ) : (
            <div className="-mx-5">
              <button
                type="button"
                onClick={() => {
                  setPick(null);
                  void startWatch(pick);
                }}
                className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--chip-on)] text-[var(--chip-on-text)]">
                  <Play className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-medium">Start new Watch Together</div>
                  <div className="text-xs text-muted-foreground">Instant live watch — auto-clears when empty</div>
                </div>
              </button>
              {savedFor(pick.path) && (
                <button
                  type="button"
                  onClick={() => {
                    setPick(null);
                    playSolo(pick.path, pick.title, pick.pos);
                  }}
                  className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok)]">
                    <User className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium">Watch solo (downloaded)</div>
                    <div className="text-xs text-muted-foreground">Instant local playback · no room needed</div>
                  </div>
                </button>
              )}
              {rooms
                .filter((r) => !r.locked || r.access)
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setPick(null);
                      playIn(r.id, pick);
                    }}
                    className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
                  >
                    <Avatar kind="room" name={r.name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-medium">{r.name}</div>
                      <div className="truncate text-xs text-muted-foreground">{describeRoom(r)}</div>
                    </div>
                    {r.people > 0 && (
                      <span className="rounded bg-[var(--live)] px-1.5 py-0.5 text-[11px] font-medium text-white">{r.people} live</span>
                    )}
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );

  return { launch, sheet, saved };
}
