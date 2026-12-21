import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Cloud,
  Download,
  Film,
  Folder,
  History,
  Home,
  Library,
  LogOut,
  Menu,
  Pause,
  Play,
  Plus,
  Search,
  Settings,
  Shield,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { roomSocket } from '@/lib/roomSocket';
import { cleanupOldDownloads } from '@/lib/saver';
import { Avatar } from './Avatar';
import { InstallButton } from './InstallButton';
import { useShell } from './ShellContext';
import { Button } from './ui/button';
import { Input, Sheet } from './ui/primitives';

const TRANSPARENT_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** YouTube-Android-inspired sleek video-only floating movable PiP mini-player. */
function MovablePiPBox() {
  const { mini, setMini, closeMini } = useShell();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(mini?.playing ?? true);
  const [pct, setPct] = useState(0);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 400;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const boxW = w < 640 ? Math.min(248, Math.round(w * 0.62)) : 300;
    const boxH = Math.round((boxW * 9) / 16);
    const bottomPad = w < 768 ? 76 : 18;
    return { x: Math.max(12, w - boxW - 12), y: Math.max(64, h - boxH - bottomPad) };
  });
  const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !mini) return;
    v.src = mini.src;
    v.currentTime = mini.currentTime;
    if (mini.playing) void v.play().catch(() => {});
    setPlaying(mini.playing);
  }, [mini?.roomId, mini?.src]);

  // Keep minimized PiP synced with live room state (play/pause/seek from peers)
  useEffect(() => {
    if (!mini) return;
    const unsub = roomSocket.subscribe(() => {
      const v = videoRef.current;
      const st = roomSocket.getSnapshot().roomState;
      if (!v || !st) return;
      const elapsed = st.running ? Math.max(0, (Date.now() - st.at) / 1000) * (st.rate || 1) : 0;
      const target = Math.max(0, (st.pos || 0) + elapsed);
      if (v.readyState >= 1 && Math.abs(v.currentTime - target) > 1.25) {
        v.currentTime = Math.min(v.duration || target, target);
      }
      if (st.running && v.paused) {
        void v.play().catch(() => {});
        setPlaying(true);
      } else if (!st.running && !v.paused) {
        v.pause();
        setPlaying(false);
      }
    });
    return unsub;
  }, [mini?.roomId]);

  if (!mini) return null;

  const boxWidth = typeof window !== 'undefined' && window.innerWidth < 640
    ? Math.min(248, Math.round(window.innerWidth * 0.62))
    : 300;

  const expand = () => {
    const t = Math.floor(videoRef.current?.currentTime ?? mini.currentTime);
    const roomId = mini.roomId;
    setMini(null);
    void navigate({
      to: '/r/$roomId',
      params: { roomId },
      ...(t > 0 ? { search: { t } } : {}),
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-pip-btn]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) d.moved = true;
    if (!d.moved) return;
    const boxH = Math.round((boxWidth * 9) / 16);
    const bottomPad = window.innerWidth < 768 ? 72 : 12;
    setPos({
      x: Math.max(10, Math.min(window.innerWidth - boxWidth - 10, d.ox + dx)),
      y: Math.max(60, Math.min(window.innerHeight - boxH - bottomPad, d.oy + dy)),
    });
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.moved) {
      const boxH = Math.round((boxWidth * 9) / 16);
      const bottomPad = window.innerWidth < 768 ? 72 : 12;
      const snapX = pos.x + boxWidth / 2 < window.innerWidth / 2 ? 12 : Math.max(12, window.innerWidth - boxWidth - 12);
      const snapY = Math.max(60, Math.min(window.innerHeight - boxH - bottomPad, pos.y));
      setPos({ x: snapX, y: snapY });
    } else {
      expand();
    }
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (v.ended) v.currentTime = 0;
      void v.play().catch(() => {});
      roomSocket.send({ type: 'play', pos: v.currentTime });
      setPlaying(true);
    } else {
      v.pause();
      roomSocket.send({ type: 'pause', pos: v.currentTime });
      setPlaying(false);
    }
  };

  return (
    <div
      role="region"
      style={{ left: pos.x, top: pos.y, width: boxWidth }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      className="fixed z-50 overflow-hidden rounded-2xl bg-black ring-1 ring-white/15 shadow-[var(--shadow)] touch-none select-none cursor-grab active:cursor-grabbing group"
      aria-label="Mini player"
    >
      <div className="relative aspect-video w-full bg-black">
        <video
          ref={videoRef}
          poster={TRANSPARENT_POSTER}
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration) setPct((v.currentTime / v.duration) * 100);
          }}
          className="h-full w-full object-contain pointer-events-none"
        />

        {/* Sleek YT-style overlaid Play/Pause (top-left) & Close (top-right) */}
        <button
          type="button"
          data-pip-btn
          onClick={togglePlay}
          className="absolute left-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80 cursor-pointer"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
        </button>

        <button
          type="button"
          data-pip-btn
          onClick={closeMini}
          className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80 cursor-pointer"
          title="Leave watch & close mini player"
          aria-label="Close mini player"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Subtle bottom-left title + live room chip */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-2.5 pb-2 pt-5">
          <div className="truncate text-[11px] font-medium text-white drop-shadow">{mini.title}</div>
        </div>

        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
          <div className="h-full bg-[var(--bar)]" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [prefs] = usePrefs();
  const { searchQuery, setSearchQuery, newRoomOpen, setNewRoomOpen, mini, activeShow, setActiveShow } = useShell();

  const [guideOpen, setGuideOpen] = useState(false);
  const [guideMini, setGuideMini] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomPass, setNewRoomPass] = useState('');
  const [selectedLibs, setSelectedLibs] = useState<string[] | null>(null);

  const isAuthPage = pathname === '/login' || pathname.startsWith('/invite/');
  const isWatchPage = pathname.startsWith('/r/') || pathname === '/solo';

  // Run optional 7-day download cleanup once per session ONLY if user explicitly enabled it
  useEffect(() => {
    if (prefs.autoCleanDownloads) {
      void cleanupOldDownloads(7);
    }
  }, [prefs.autoCleanDownloads]);

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.me(),
    staleTime: 30_000,
  });

  const { data: libData } = useQuery({
    queryKey: ['libraries'],
    queryFn: () => api.libraries(),
    enabled: !isAuthPage && !isWatchPage,
    staleTime: 30_000,
  });

  const createRoom = useMutation({
    mutationFn: () =>
      api.createRoom({
        name: newRoomName.trim() || 'Movie night',
        ...(newRoomPass.trim() && !me?.hosted ? { password: newRoomPass.trim() } : {}),
        ...(selectedLibs ? { libraries: selectedLibs } : {}),
      }),
    onSuccess: (room) => {
      setNewRoomOpen(false);
      setNewRoomName('');
      setNewRoomPass('');
      setSelectedLibs(null);
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      void navigate({ to: '/r/$roomId', params: { roomId: room.id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Paste-anywhere URL handler right from the top Search bar!
  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (/^https?:\/\/\S+/i.test(raw)) {
      setSearchQuery('');
      setMobileSearch(false);
      if (mini) {
        roomSocket.send({ type: 'queue-add', url: raw, title: raw.replace(/^https?:\/\//, '').slice(0, 60) });
        toast.success(`Added link to Up Next in ${mini.roomName}`);
        return;
      }
      try {
        const room = await api.createRoom({ name: 'Quick Watch', ephemeral: true });
        void qc.invalidateQueries({ queryKey: ['rooms'] });
        void navigate({ to: '/r/$roomId', params: { roomId: room.id }, search: { link: raw } });
      } catch (err) {
        toast.error((err as Error).message);
      }
      return;
    }
    if (pathname !== '/') void navigate({ to: '/' });
  };

  useEffect(() => {
    if (isAuthPage || isWatchPage) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        setMobileSearch(true);
        setTimeout(() => searchInputRef.current?.focus(), 20);
      } else if (e.key === 'Escape') {
        if (accountOpen) setAccountOpen(false);
        else if (guideOpen) setGuideOpen(false);
        else if (mobileSearch || searchQuery) {
          setSearchQuery('');
          setMobileSearch(false);
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAuthPage, isWatchPage, accountOpen, guideOpen, mobileSearch, searchQuery, setSearchQuery]);

  const hideChrome = isAuthPage || isWatchPage;

  const handleToggleGuide = () => {
    if (window.innerWidth >= 1312) setGuideMini((v) => !v);
    else setGuideOpen((v) => !v);
  };

  const goSection = (show: string) => {
    setActiveShow(show);
    setGuideOpen(false);
    if (pathname !== '/') void navigate({ to: '/' });
  };

  const handleLogout = async () => {
    setAccountOpen(false);
    await api.logout().catch(() => {});
    await qc.invalidateQueries({ queryKey: ['me'] });
    toast.success('Signed out');
    void navigate({ to: '/login' });
  };

  const libraries = libData?.libraries || [];

  const guideItems = [
    { key: 'all', label: 'Home', icon: Home, onClick: () => goSection('all'), active: pathname === '/' && activeShow === 'all' },
    { key: 'rooms', label: 'Rooms', icon: Users, onClick: () => goSection('rooms'), active: pathname === '/' && activeShow === 'rooms' },
    { key: 'continue', label: 'Continue', icon: History, onClick: () => goSection('continue'), active: pathname === '/' && activeShow === 'continue' },
    { key: 'films', label: 'Films', icon: Film, onClick: () => goSection('films'), active: pathname === '/' && activeShow === 'films' },
    { key: 'shows', label: 'Shows', icon: Tv, onClick: () => goSection('shows'), active: pathname === '/' && activeShow === 'shows' },
    { key: 'saved', label: 'Saved', icon: Download, to: '/saved' as const, active: pathname === '/saved' },
    { key: 'libraries', label: 'Libraries', icon: Library, to: '/libraries' as const, active: pathname === '/libraries' },
  ];

  const isExpandedDesktop = !guideMini;

  // IMPORTANT: Keep ONE consistent outer tree around {children} so route transitions
  // between WatchPage and Home/Settings NEVER unmount & remount <Outlet /> mid-navigation!
  return (
    <div className={hideChrome ? undefined : 'min-h-dvh bg-background text-foreground'}>
      {!hideChrome && (
        <>
          {/* Top bar — YT Android minimal on mobile (no hamburger!), YT desktop rail toggle on md+ */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 bg-background px-3 md:px-4">
        {!mobileSearch && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleGuide}
              className="hidden md:inline-grid sang-icon-btn"
              aria-label="Menu"
              aria-expanded={guideOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link
              to="/"
              onClick={() => setActiveShow('all')}
              className="flex items-center gap-1.5 rounded-lg px-1 py-1 no-underline"
              aria-label="Sang home"
            >
              <img src="/icons/icon.svg" alt="" width={28} height={28} className="rounded-[7px]" />
              <span className="text-[20px] font-semibold tracking-[-0.5px]">Sang</span>
            </Link>
          </div>
        )}

        {/* Unified Search + Paste Link bar */}
        <form
          onSubmit={(e) => void handleSearchSubmit(e)}
          role="search"
          className={`${mobileSearch ? 'flex flex-1' : 'hidden sm:flex flex-initial w-full max-w-[600px]'} items-center mx-auto min-w-0`}
        >
          {mobileSearch && (
            <button
              type="button"
              onClick={() => {
                setMobileSearch(false);
                setSearchQuery('');
              }}
              className="sang-icon-btn mr-1 sm:hidden"
              aria-label="Close search"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!/^https?:\/\//i.test(e.target.value) && pathname !== '/') void navigate({ to: '/' });
            }}
            placeholder="Search films & rooms, or paste a video link"
            aria-label="Search films and rooms or paste a video link"
            className="h-10 min-w-0 flex-1 rounded-l-full border border-r-0 border-[var(--input-line)] bg-[var(--input)] px-4 text-[15px] text-foreground placeholder:text-muted-foreground outline-none focus:border-[var(--link)]"
          />
          <button
            type="submit"
            aria-label="Search"
            title="Search or open pasted link (/)"
            className="grid h-10 w-14 shrink-0 place-items-center rounded-r-full border border-[var(--input-line)] bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)] cursor-pointer"
          >
            <Search className="h-4 w-4" />
          </button>
        </form>

        {/* Right actions */}
        {!mobileSearch && (
          <div className="relative flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMobileSearch(true);
                setTimeout(() => searchInputRef.current?.focus(), 20);
              }}
              className="sang-icon-btn sm:hidden"
              aria-label="Search"
            >
              <Search className="h-5 w-5" />
            </button>

            <InstallButton />

            <button
              type="button"
              onClick={() => setNewRoomOpen(true)}
              className="sang-chip-btn !px-3.5"
              title="Make a new room"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">New room</span>
            </button>

            {me?.user ? (
              <button
                type="button"
                onClick={() => setAccountOpen((v) => !v)}
                title={`Account · ${me.user.name}`}
                aria-label="Account menu"
                className="sang-icon-btn"
              >
                <Avatar name={me.user.name} size="sm" />
              </button>
            ) : (
              <Link to="/settings" title="Settings" aria-label="Settings" className="sang-icon-btn">
                <Settings className="h-5 w-5" />
              </Link>
            )}

            {/* Consistent Account Popover */}
            {accountOpen && me?.user && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                <div className="absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-2xl border border-border bg-popover py-1.5 shadow-[var(--shadow)]">
                  <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
                    <Avatar name={me.user.name} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{me.user.name}</div>
                      <div className="text-[11px] text-muted-foreground">{me.user.admin ? 'Admin' : 'Member'}</div>
                    </div>
                  </div>
                  {me.user.admin && (
                    <Link
                      to="/admin"
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-3 px-3.5 py-2 text-sm hover:bg-[var(--hover)]"
                    >
                      <Shield className="h-4 w-4" /> Admin console
                    </Link>
                  )}
                  <Link
                    to="/settings"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-3 px-3.5 py-2 text-sm hover:bg-[var(--hover)]"
                  >
                    <Settings className="h-4 w-4" /> Settings
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-[var(--hover)] cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </header>

      {/* Tablet drawer scrim */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-35 bg-[var(--overlay-scrim)] xl:hidden"
          onClick={() => setGuideOpen(false)}
        />
      )}

      {/* Desktop Left Guide Sidebar (md+) */}
      <nav
        aria-label="Menu"
        className={`hidden md:block fixed left-0 z-40 overflow-y-auto overscroll-contain bg-background transition-transform duration-200 ${
          guideOpen
            ? 'top-0 bottom-0 w-60 bg-popover px-3 py-3 shadow-[var(--shadow)] translate-x-0'
            : `top-14 bottom-0 translate-x-0 ${
                isExpandedDesktop ? 'md:w-[72px] md:px-1 xl:w-60 xl:px-3' : 'md:w-[72px] md:px-1'
              } py-2`
        }`}
      >
        {guideOpen && (
          <div className="mb-2 flex h-11 items-center gap-2 px-1 xl:hidden">
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="sang-icon-btn"
              aria-label="Close the menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link to="/" onClick={() => { setActiveShow('all'); setGuideOpen(false); }} className="flex items-center gap-1.5">
              <img src="/icons/icon.svg" alt="" width={28} height={28} className="rounded-[7px]" />
              <span className="text-[20px] font-semibold tracking-[-0.5px]">Sang</span>
            </Link>
          </div>
        )}

        <div className="space-y-0.5">
          {guideItems.map((item) => {
            const Icon = item.icon;
            const cls = `flex w-full items-center rounded-[10px] text-left transition-colors cursor-pointer ${
              item.active ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
            } ${
              guideOpen
                ? 'h-10 gap-5 px-3 text-[14px]'
                : isExpandedDesktop
                  ? 'md:h-[68px] md:flex-col md:justify-center md:gap-1.5 md:px-0 md:text-[10px] xl:h-10 xl:flex-row xl:justify-start xl:gap-5 xl:px-3 xl:text-[14px]'
                  : 'md:h-[68px] md:flex-col md:justify-center md:gap-1.5 md:px-0 md:text-[10px]'
            }`;

            if (item.to) {
              return (
                <Link key={item.key} to={item.to} onClick={() => setGuideOpen(false)} className={cls}>
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            }
            return (
              <button key={item.key} type="button" onClick={item.onClick} className={cls}>
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className={guideOpen ? 'block' : isExpandedDesktop ? 'hidden xl:block' : 'hidden'}>
          {libraries.length > 0 && (
            <>
              <hr className="my-3 border-border" />
              <div className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Sources
              </div>
              {libraries.map((lib) => {
                const isDrive = Array.isArray(lib.sources) && lib.sources.some((s) => s.type === 'drive' || s.drive);
                const LibIcon = isDrive ? Cloud : Folder;
                const active = pathname === '/' && activeShow === `lib:${lib.id}`;
                return (
                  <button
                    key={lib.id}
                    type="button"
                    onClick={() => goSection(`lib:${lib.id}`)}
                    className={`flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-left text-[14px] cursor-pointer ${
                      active ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <LibIcon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{lib.name}</span>
                  </button>
                );
              })}
            </>
          )}

          <hr className="my-3 border-border" />

          {me?.user?.admin && (
            <Link
              to="/admin"
              onClick={() => setGuideOpen(false)}
              className={`flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-[14px] ${
                pathname === '/admin' ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
              }`}
            >
              <Shield className="h-5 w-5 shrink-0" />
              <span>Admin</span>
            </Link>
          )}

          <Link
            to="/settings"
            onClick={() => setGuideOpen(false)}
            className={`flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-[14px] ${
              pathname === '/settings' ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
            }`}
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span>Settings</span>
          </Link>

          {me?.user && (
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-left text-[14px] hover:bg-[var(--hover)] cursor-pointer"
            >
              <LogOut className="h-5 w-5 shrink-0" />
              <span>Sign out</span>
            </button>
          )}

          <p className="px-3 pt-4 text-xs text-muted-foreground">
            Sang: watch together. Press <kbd className="rounded border border-border px-1 py-0.5 text-[11px]">/</kbd> to search or paste a link.
          </p>
        </div>
      </nav>
        </>
      )}

      {/* Main Content (bottom padding on mobile clears YT bottom bar; wrapper stays mounted across transitions) */}
      <main
        className={
          hideChrome
            ? undefined
            : `pb-20 md:pb-12 transition-[margin] duration-150 ${
                isExpandedDesktop ? 'md:ml-[72px] xl:ml-60' : 'md:ml-[72px]'
              }`
        }
      >
        {children}
      </main>

      {!hideChrome && (
        <>
          {/* YouTube-Android-style Mobile Bottom Navigation (Home/Browse screens ONLY — hidden inside Watch!) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex md:hidden items-center justify-around border-t border-border bg-background/95 backdrop-blur-md px-1 pt-1"
        style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={() => goSection('all')}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium cursor-pointer ${
            pathname === '/' && activeShow !== 'rooms' ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <Home className="h-5 w-5" />
          <span>Home</span>
        </button>
        <Link
          to="/libraries"
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
            pathname === '/libraries' ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <Library className="h-5 w-5" />
          <span>Sources</span>
        </Link>
        <button
          type="button"
          onClick={() => setNewRoomOpen(true)}
          aria-label="New room"
          className="flex flex-1 flex-col items-center justify-center py-0.5 cursor-pointer"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--chip)] text-foreground">
            <Plus className="h-5 w-5" />
          </span>
        </button>
        <Link
          to="/saved"
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
            pathname === '/saved' ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <Download className="h-5 w-5" />
          <span>Saved</span>
        </Link>
        <Link
          to="/settings"
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
            pathname === '/settings' ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <Settings className="h-5 w-5" />
          <span>You</span>
        </Link>
      </nav>

      {/* Persistent Sleek Movable PiP Mini Player */}
      <MovablePiPBox />

      {/* New Room Dialog */}
      <Sheet open={newRoomOpen} onClose={() => setNewRoomOpen(false)} title="New room">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createRoom.mutate();
          }}
          className="space-y-4 px-5 pb-4"
        >
          <div className="space-y-1.5">
            <label htmlFor="new-room-name" className="text-sm font-medium">
              Room name
            </label>
            <Input
              id="new-room-name"
              placeholder="Movie night"
              maxLength={40}
              required
              autoFocus
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
            />
          </div>

          {!me?.hosted && (
            <div className="space-y-1.5">
              <label htmlFor="new-room-pass" className="text-sm font-medium">
                Password <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Input
                id="new-room-pass"
                type="password"
                maxLength={200}
                placeholder="Empty: anyone with the link can join"
                value={newRoomPass}
                onChange={(e) => setNewRoomPass(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">With a password, people type it once per device.</p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewRoomOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createRoom.isPending}>
              {createRoom.isPending ? 'Creating…' : 'Create'}
            </Button>
          </div>
        </form>
      </Sheet>
        </>
      )}
    </div>
  );
}
