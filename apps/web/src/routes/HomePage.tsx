import * as React from 'react';
import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Film, Link2, Play, Plus, Search, Tv, Users, X } from 'lucide-react';
import { epLabel, formatClock, parseItem, type MovieItem, type RoomSummary } from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input } from '@/components/ui/primitives';
import { toast } from 'sonner';

export function HomePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [libFilter, setLibFilter] = useState<string>('all');
  const [quickLink, setQuickLink] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [pickFor, setPickFor] = useState<{ title: string; play?: string; link?: string } | null>(null);
  const [showSheet, setShowSheet] = useState<{ show: string; episodes: Array<MovieItem & { season: number; episode: number }> } | null>(null);

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const { data: rooms = [], isLoading: loadingRooms } = useQuery({
    queryKey: ['rooms'],
    queryFn: () => api.rooms(),
    refetchInterval: 6000,
    enabled: !me?.hosted || Boolean(me?.user),
  });
  const { data: movieData } = useQuery({
    queryKey: ['movies'],
    queryFn: () => api.movies(),
    refetchInterval: 30_000,
    enabled: !me?.hosted || Boolean(me?.user),
  });

  const createRoom = useMutation({
    mutationFn: (name: string) => api.createRoom({ name }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['rooms'] });
      setCreateOpen(false);
      setRoomName('');
      const pending = pickFor;
      setPickFor(null);
      void navigate({
        to: '/r/$roomId',
        params: { roomId: created.id },
        search: pending?.play ? { play: pending.play } : pending?.link ? { link: pending.link } : {},
      });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create room'),
  });

  // Never silently hijack an occupied room watching something else!
  const openInRoom = (item: { title: string; play?: string; link?: string }) => {
    const lastId = localStorage.getItem('wp-last-room');
    const usable = rooms.filter((r) => !r.locked || r.access);
    const candidate = usable.find((r) => r.id === lastId) || (usable.length === 1 ? usable[0] : null);
    const occupied = Boolean(candidate && candidate.people > 0 && candidate.watching && candidate.watching !== item.title);
    if (candidate && !occupied) {
      void navigate({
        to: '/r/$roomId',
        params: { roomId: candidate.id },
        search: item.play ? { play: item.play } : item.link ? { link: item.link } : {},
      });
      return;
    }
    if (!usable.length) {
      setPickFor(item);
      setCreateOpen(true);
      return;
    }
    setPickFor(item);
  };

  const handleQuickLink = (e: React.FormEvent) => {
    e.preventDefault();
    const url = quickLink.trim();
    if (!url) return;
    setQuickLink('');
    openInRoom({ title: url, link: url });
  };

  const { films, shows } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = (movieData?.movies || []).filter((m) => {
      if (libFilter !== 'all' && !(m.in || []).some((x) => x.lib === libFilter && !x.hidden)) return false;
      if (q && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });
    const filmList: Array<MovieItem & { title: string }> = [];
    const showMap = new Map<string, Array<MovieItem & { season: number; episode: number }>>();
    for (const m of all) {
      const p = parseItem(m.name, m.in?.[0]?.rel);
      if (p.show && p.season != null && p.episode != null) {
        const arr = showMap.get(p.show) || [];
        arr.push({ ...m, season: p.season, episode: p.episode });
        showMap.set(p.show, arr);
      } else {
        filmList.push({ ...m, title: p.title });
      }
    }
    for (const arr of showMap.values()) arr.sort((a, b) => a.season - b.season || a.episode - b.episode);
    return {
      films: filmList,
      shows: [...showMap.entries()].map(([show, episodes]) => ({ show, episodes })),
    };
  }, [movieData, libFilter, query]);

  const liveCount = rooms.filter((r) => r.people > 0).length;

  return (
    <div className="space-y-6">
      {/* Top Action & Search Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search films, shows, rooms…"
            className="pl-9 pr-8"
            aria-label="Search films and rooms"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> New room
        </Button>
      </div>

      {/* Live & Active Rooms Spotlight */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight">
            <span className="h-2 w-2 rounded-full bg-red-500" />
            Rooms
            {liveCount > 0 && <span className="text-xs font-medium text-muted-foreground">· {liveCount} live</span>}
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((r: RoomSummary) => {
            const live = r.people > 0;
            return (
              <Card
                key={r.id}
                className={
                  live
                    ? 'p-4 flex flex-col gap-3 border-primary/40 bg-gradient-to-br from-primary/10 via-card to-card'
                    : 'p-4 flex flex-col gap-3'
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-base">{r.name}</h3>
                    <p className="truncate text-xs text-muted-foreground mt-0.5">
                      {r.watching ? `${r.playing ? 'Playing' : 'Paused'} · ${r.watching}` : 'Nothing playing yet'}
                    </p>
                  </div>
                  <Badge variant={live ? 'danger' : 'default'}>
                    {live ? `LIVE · ${r.people}` : 'Empty'}
                  </Badge>
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {r.names.length > 0 ? (
                      <>
                        <div className="flex -space-x-1.5">
                          {r.names.slice(0, 4).map((n) => (
                            <Avatar key={n} name={n} size="xs" className="ring-2 ring-card" />
                          ))}
                        </div>
                        <span className="truncate text-xs text-muted-foreground">{r.names.join(', ')}</span>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" /> Ready to watch
                      </span>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant={live ? 'default' : 'secondary'}
                    onClick={() => void navigate({ to: '/r/$roomId', params: { roomId: r.id } })}
                  >
                    {live ? 'Join' : 'Open'}
                  </Button>
                </div>
              </Card>
            );
          })}

          {/* Quick Paste Link Card */}
          <Card className="p-4 flex flex-col justify-between gap-3 border-dashed bg-card/50">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Link2 className="h-4 w-4 text-primary" /> Watch a link
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Paste a Google Drive, YouTube, MP4, or HLS (.m3u8) link to play together.
              </p>
            </div>
            <form onSubmit={handleQuickLink} className="flex gap-2">
              <Input
                value={quickLink}
                onChange={(e) => setQuickLink(e.target.value)}
                placeholder="https://…"
                className="h-9 text-xs"
              />
              <Button type="submit" size="sm" variant="secondary">Play</Button>
            </form>
          </Card>
        </div>

        {!loadingRooms && rooms.length === 0 && (
          <Card className="p-6 text-center space-y-2">
            <p className="text-sm text-muted-foreground">No rooms yet. Create one to start watching together.</p>
            <Button size="sm" onClick={() => setCreateOpen(true)}>Make the first room</Button>
          </Card>
        )}
      </section>

      {/* Libraries Filter + Media Grid */}
      {(films.length > 0 || shows.length > 0 || (movieData?.libraries?.length ?? 0) > 0) && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLibFilter('all')}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                libFilter === 'all' ? 'bg-foreground text-background' : 'bg-secondary text-muted-foreground hover:text-foreground'
              }`}
            >
              All libraries
            </button>
            {(movieData?.libraries || []).map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLibFilter(l.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  libFilter === l.id ? 'bg-foreground text-background' : 'bg-secondary text-muted-foreground hover:text-foreground'
                }`}
              >
                {l.name}
              </button>
            ))}
          </div>

          {shows.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Tv className="h-3.5 w-3.5" /> Shows ({shows.length})
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {shows.map((s) => (
                  <Card
                    key={s.show}
                    onClick={() => setShowSheet(s)}
                    className="group cursor-pointer overflow-hidden transition-colors hover:border-primary/40"
                  >
                    <div className="relative aspect-video bg-gradient-to-br from-indigo-950 via-slate-900 to-zinc-950 flex items-end justify-between p-2">
                      {s.episodes[0]?.thumb && (
                        <img src={s.episodes[0].thumb} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-80" />
                      )}
                      <Badge className="relative z-10 bg-black/70 text-white border-0">{s.episodes.length} eps</Badge>
                    </div>
                    <div className="p-2.5">
                      <div className="truncate text-sm font-semibold">{s.show}</div>
                      <div className="text-xs text-muted-foreground">Tap to pick episode</div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {films.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Film className="h-3.5 w-3.5" /> Films ({films.length})
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {films.map((f) => (
                  <Card
                    key={f.path}
                    onClick={() => openInRoom({ title: f.title, play: f.path })}
                    className="group cursor-pointer overflow-hidden transition-colors hover:border-primary/40"
                  >
                    <div className="relative aspect-video bg-gradient-to-br from-amber-950/80 via-zinc-900 to-zinc-950 flex items-end justify-between p-2">
                      {f.thumb && <img src={f.thumb} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
                      <div className="relative z-10 flex gap-1">
                        {f.drive && <Badge variant="primary" className="bg-black/70 border-0">Drive</Badge>}
                        {!f.playable && <Badge variant="warn" className="bg-black/70 border-0">MKV</Badge>}
                      </div>
                      {f.duration ? (
                        <span className="relative z-10 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          {formatClock(f.duration)}
                        </span>
                      ) : null}
                    </div>
                    <div className="p-2.5">
                      <div className="truncate text-sm font-semibold">{f.title}</div>
                      <div className="text-xs text-muted-foreground">{f.drive ? 'Google Drive' : 'Local library'}</div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Create Room Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setCreateOpen(false)}>
          <Card className="w-full max-w-sm p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-bold">New room</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (roomName.trim()) createRoom.mutate(roomName.trim());
              }}
              className="space-y-3"
            >
              <Input
                autoFocus
                placeholder="Movie night"
                maxLength={40}
                required
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={createRoom.isPending}>Create</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Non-Hijacking Room Picker Modal */}
      {pickFor && !createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setPickFor(null)}>
          <Card className="w-full max-w-sm p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div>
              <h2 className="text-base font-bold">Watch in which room?</h2>
              <p className="truncate text-xs text-muted-foreground mt-0.5">{pickFor.title}</p>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    const item = pickFor;
                    setPickFor(null);
                    void navigate({
                      to: '/r/$roomId',
                      params: { roomId: r.id },
                      search: item.play ? { play: item.play } : item.link ? { link: item.link } : {},
                    });
                  }}
                  className="w-full flex items-center justify-between rounded-lg border border-border p-3 text-left hover:bg-accent cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{r.name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {r.people > 0 ? `${r.people} watching ${r.watching || ''}` : 'Empty'}
                    </div>
                  </div>
                  <Play className="h-4 w-4 text-primary shrink-0" />
                </button>
              ))}
              <Button variant="secondary" className="w-full" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> Make a new room
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Show Episode Picker Modal */}
      {showSheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setShowSheet(null)}>
          <Card className="w-full max-w-md p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold truncate">{showSheet.show}</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowSheet(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {showSheet.episodes.map((ep) => (
                <button
                  key={ep.path}
                  type="button"
                  onClick={() => {
                    setShowSheet(null);
                    openInRoom({ title: `${showSheet.show} · ${epLabel(ep.season, ep.episode)}`, play: ep.path });
                  }}
                  className="w-full flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-left hover:bg-accent cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{epLabel(ep.season, ep.episode)} · {ep.name}</div>
                    <div className="text-xs text-muted-foreground">{ep.duration ? formatClock(ep.duration) : 'Episode'}</div>
                  </div>
                  <Play className="h-4 w-4 text-primary shrink-0" />
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
