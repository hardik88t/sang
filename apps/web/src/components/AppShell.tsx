import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Cloud,
  Download,
  History,
  HardDrive,
  Home,
  Library,
  ListVideo,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Shield,
  Shuffle,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { suggestRoomName, type Visibility } from '@sang/core';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { usePlayLink } from '@/lib/playLink';
import { useBackLayer } from '@/lib/backLayer';
import { mayPullToReload } from '@/lib/reload';
import { tidyDownloads, tidySince } from '@/lib/tidy';
import { isSolo } from '@/lib/soloRoom';
import { VERSION } from '@/lib/version';
import { WatchPage } from '@/routes/WatchPage';
import { Avatar } from './Avatar';
import { InstallButton } from './InstallButton';
import { PlusSheet } from './PlusSheet';
import { NEW_ROOM_MAX, RoomSizePicker } from './RoomSize';
import { AddToLibrary } from './library/AddToLibrary';
import { RoomLibrariesPicker } from './library/RoomLibraries';
import { VisibilityPicker } from './Visibility';
import { rememberPage } from '@/lib/lastPage';
import { useShell } from './ShellContext';
import { Button } from './ui/button';
import { Input, Sheet } from './ui/primitives';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [prefs] = usePrefs();
  const {
    searchQuery,
    setSearchQuery,
    newRoomOpen,
    setNewRoomOpen,
    activeWatch,
    leaveWatch,
    activeShow,
    setActiveShow,
  } = useShell();

  const [guideOpen, setGuideOpen] = useState(false);
  const [guideMini, setGuideMini] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  useBackLayer(guideOpen, () => setGuideOpen(false));
  useBackLayer(accountOpen, () => setAccountOpen(false));
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [newRoomName, setNewRoomName] = useState(() => suggestRoomName());
  const [newRoomPass, setNewRoomPass] = useState('');
  const [selectedLibs, setSelectedLibs] = useState<string[] | null>(null);
  const [newRoomLevel, setNewRoomLevel] = useState<Visibility>('unlisted');
  const [newRoomMax, setNewRoomMax] = useState<number | null>(NEW_ROOM_MAX);
  const [plusOpen, setPlusOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const playLink = usePlayLink();

  const isAuthPage = pathname === '/login' || pathname === '/signin' || pathname.startsWith('/invite/');
  const isWatchPage = pathname.startsWith('/r/') || pathname === '/solo';
  const href = useRouterState({ select: (s) => s.location.href });
  useEffect(() => {
    if (!isWatchPage && !isAuthPage) rememberPage(href);
  }, [href, isWatchPage, isAuthPage]);
  const isMinimizedWatch = Boolean(activeWatch && pathname !== (isSolo(activeWatch.roomId) ? '/solo' : `/r/${activeWatch.roomId}`));

  // Pulling down to reload: only where that loses nothing (lib/reload.ts).
  const pullToReload = mayPullToReload(pathname, Boolean(activeWatch));
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-pull-reload', pullToReload);
  }, [pullToReload]);

  // Pre-fill a friendly random room name whenever the New Room sheet opens
  useEffect(() => {
    if (newRoomOpen) {
      setNewRoomName((cur) => cur.trim() || suggestRoomName());
    }
  }, [newRoomOpen]);

  // Cleanly end any active watch if navigating into Login/Invite (the offline Solo player does it itself)
  useEffect(() => {
    if (activeWatch && isAuthPage) {
      leaveWatch();
    }
  }, [activeWatch, isAuthPage, leaveWatch]);

  // Films not watched in 7 days go, once each time Sang opens (unless it's turned off).
  useEffect(() => {
    tidySince();
    if (prefs.tidyDownloads) void tidyDownloads().catch(() => {});
  }, [prefs.tidyDownloads]);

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
        name: (newRoomName.trim() || suggestRoomName()).slice(0, 20),
        ...(newRoomPass.trim() && !me?.hosted ? { password: newRoomPass.trim() } : {}),
        ...(selectedLibs ? { libraries: selectedLibs } : {}),
        ...(me?.hosted ? { visibility: newRoomLevel } : {}),
        maxPeople: newRoomMax,
      }),
    onSuccess: (room) => {
      setNewRoomOpen(false);
      setNewRoomName(suggestRoomName());
      setNewRoomPass('');
      setSelectedLibs(null);
      setNewRoomLevel('unlisted');
      setNewRoomMax(NEW_ROOM_MAX);
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      void navigate({ to: '/r/$roomId', params: { roomId: room.id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Paste-anywhere URL handler right from the top Search bar!
  // Android's share sheet opens /?share=<text>: put the shared link in the search
  // box, ready to play with one tap, as the old home page did.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shared = params.get('share');
    if (shared === null) return;
    params.delete('share');
    const rest = params.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (rest ? `?${rest}` : ''));
    const link = /https?:\/\/\S+/i.exec(shared)?.[0];
    if (!link) return;
    setSearchQuery(link);
    setMobileSearch(true);
    setTimeout(() => searchInputRef.current?.focus(), 20);
  }, [setSearchQuery]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (/^https?:\/\/\S+/i.test(raw)) {
      setSearchQuery('');
      setMobileSearch(false);
      await playLink(raw);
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
    leaveWatch();
    await api.logout().catch(() => {});
    // Drop everything cached for the previous account (api.logout clears its offline copies).
    qc.clear();
    toast.success('Signed out');
    void navigate({ to: '/login' });
  };

  const libraries = libData?.libraries || [];

  const guideItems = [
    { key: 'all', label: 'Home', icon: Home, onClick: () => goSection('all'), active: pathname === '/' && activeShow === 'all' },
    { key: 'rooms', label: 'Rooms', icon: Users, to: '/rooms' as const, active: pathname.startsWith('/rooms') },
    { key: 'continue', label: 'Continue', icon: History, onClick: () => goSection('continue'), active: pathname === '/' && activeShow === 'continue' },
    { key: 'library', label: 'Library', icon: Library, to: '/library' as const, active: pathname === '/library' || pathname === '/libraries' },
    { key: 'saved', label: 'Downloads', icon: Download, to: '/saved' as const, active: pathname === '/saved' },
  ];

  const isExpandedDesktop = !guideMini;

  // IMPORTANT: Keep ONE consistent outer tree around {children} + persistent <WatchPage />
  // so Watch <-> Mini-Player/PiP NEVER unmounts <video>, YT.Player, or WebRTC calls!
  return (
    <div className={hideChrome ? undefined : 'min-h-dvh bg-background text-foreground'}>
      {!hideChrome && (
        <>
          {/* Top bar — YT Android minimal (no + button beside PFP!) */}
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

            {/* Right actions (no + button beside PFP!) */}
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
                      {me.user.admin && (
                        <Link
                          to="/admin/storage"
                          onClick={() => setAccountOpen(false)}
                          className="flex items-center gap-3 px-3.5 py-2 text-sm hover:bg-[var(--hover)]"
                        >
                          <HardDrive className="h-4 w-4" /> Storage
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
                      <p className="mt-1.5 border-t border-border px-3.5 pb-1 pt-2 text-[11px] text-muted-foreground">
                        Version {VERSION}
                      </p>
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
                    Playlists
                  </div>
                  {libraries.map((lib) => {
                    const isDrive = Array.isArray(lib.sources) && lib.sources.some((s) => s.type === 'drive' || s.drive);
                    const LibIcon = isDrive ? Cloud : ListVideo;
                    const active = pathname === `/playlist/${lib.id}`;
                    return (
                      <Link
                        key={lib.id}
                        to="/playlist/$id"
                        params={{ id: lib.id }}
                        onClick={() => setGuideOpen(false)}
                        className={`flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-left text-[14px] cursor-pointer ${
                          active ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
                        }`}
                      >
                        <LibIcon className="h-5 w-5 shrink-0" />
                        <span className="truncate">{lib.name}</span>
                      </Link>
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
              {me?.user?.admin && (
                <Link
                  to="/admin/storage"
                  onClick={() => setGuideOpen(false)}
                  className={`flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-[14px] ${
                    pathname === '/admin/storage' ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
                  }`}
                >
                  <HardDrive className="h-5 w-5 shrink-0" />
                  <span>Storage</span>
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

      {/* Main Content */}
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

      {/* Persistent Active Watch Session — NEVER unmounts on minimize, keeping video, YouTube, and WebRTC calls 100% live! */}
      {activeWatch && !isAuthPage && (
        <WatchPage
          key={activeWatch.roomId}
          roomId={activeWatch.roomId}
          play={activeWatch.play}
          link={activeWatch.link}
          title={activeWatch.title}
          t={activeWatch.t}
          launchNonce={activeWatch.launchNonce}
          minimized={isMinimizedWatch}
        />
      )}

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
                pathname === '/' ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              <Home className="h-5 w-5" />
              <span>Home</span>
            </button>
            <Link
              to="/rooms"
              className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
                pathname.startsWith('/rooms') ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              <Users className="h-5 w-5" />
              <span>Rooms</span>
            </Link>
            <button
              type="button"
              onClick={() => setPlusOpen(true)}
              aria-label="Play or add"
              title="Play a link, make a room or add to your Library"
              className="flex flex-1 flex-col items-center justify-center py-0.5 cursor-pointer"
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--chip)] text-foreground">
                <Plus className="h-5 w-5" />
              </span>
            </button>
            <Link
              to="/library"
              className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
                pathname === '/library' || pathname === '/libraries' || pathname.startsWith('/playlist/') || pathname.startsWith('/video/') ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              <Library className="h-5 w-5" />
              <span>Library</span>
            </Link>
            <Link
              to="/saved"
              className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${
                pathname === '/saved' ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              <Download className="h-5 w-5" />
              <span>Downloads</span>
            </Link>
          </nav>

          <PlusSheet
            open={plusOpen}
            onClose={() => setPlusOpen(false)}
            onNewRoom={() => { setPlusOpen(false); setNewRoomOpen(true); }}
            onAdd={() => { setPlusOpen(false); setAddOpen(true); }}
          />
          {addOpen && <AddToLibrary open onClose={() => setAddOpen(false)} />}

          {/* New Room Dialog — pre-filled with a random friendly suggestion (editable!) */}
          <Sheet
            open={newRoomOpen}
            onClose={() => {
              setNewRoomOpen(false);
              setNewRoomName('');
            }}
            title="New room"
          >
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
                <div className="flex items-center gap-2">
                  <Input
                    id="new-room-name"
                    placeholder="Movie night"
                    maxLength={20}
                    required
                    autoFocus
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setNewRoomName((cur) => suggestRoomName(cur))}
                    title="Suggest another room name"
                    aria-label="Suggest another room name"
                    className="sang-icon-btn !h-10 !w-10 border border-border bg-[var(--chip)] hover:bg-[var(--chip-hover)]"
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <RoomSizePicker value={newRoomMax} onChange={setNewRoomMax} most={me?.maxPeople || 8} />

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

              {me?.hosted && (
                <>
                  <div className="space-y-1.5">
                    <div className="text-sm font-medium">Who can open it</div>
                    <VisibilityPicker kind="room" value={newRoomLevel} onChange={setNewRoomLevel} />
                  </div>
                  {libraries.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-sm font-medium">Playlists to share in it</div>
                      <RoomLibrariesPicker value={selectedLibs} onChange={setSelectedLibs} />
                    </div>
                  )}
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setNewRoomOpen(false);
                    setNewRoomName('');
                  }}
                >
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
