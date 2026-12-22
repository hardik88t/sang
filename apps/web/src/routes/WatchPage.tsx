import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Hls from 'hls.js';
import {
  ALargeSmall,
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Captions,
  Copy,
  Download,
  Ear,
  FastForward,
  Film,
  Gauge,
  GripHorizontal,
  GripVertical,
  HardDriveUpload,
  Headphones,
  Home,
  Info,
  Keyboard,
  Library,
  Link2,
  ListPlus,
  ListVideo,
  Lock,
  LogOut,
  Maximize,
  Maximize2,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Radio,
  RefreshCw,
  RectangleHorizontal,
  RotateCcw,
  Search,
  Settings,
  Share2,
  Shield,
  SmilePlus,
  Trash2,
  Unlock,
  Upload,
  Users,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EMOJI_CHOICES,
  EMOJI_FX,
  formatClock,
  oneEmoji,
  parseItem,
  tidyTitle,
  type ChatMessage,
  type LibrarySource,
  type MovieItem,
} from '@sang/core';
import { api } from '@/lib/api';
import {
  DATA_MODE_OPTIONS,
  allEmojiSlots,
  deviceSaveData,
  myEmojis,
  railEmojis,
  saveEmojiSlot,
  usePrefs,
  type CaptionSize,
  type EmojiBarOpacity,
  type EmojiBarSize,
  type ThemeChoice,
} from '@/lib/prefs';
import { createUnifiedCall, detectAudioHardware, type CallStatus } from '@/lib/call';
import { createFilmSaver, findSavedFilmForMedia, listSavedFilms, primeFilm, readSavedFilmBlob, type SavedFilmEntry, type SaveStatus } from '@/lib/saver';
import { createP2pVideo, type P2pVideoStatus } from '@/lib/p2pVideo';
import { checkDriveMedia, getPreparedFilm, prepareDriveFilm, PrepareError, preparedTracks } from '@/lib/prepare';
import { followFilm, useFilmAudio } from '@/lib/useFilmAudio';
import { itemFromKey, useLibrary } from '@/lib/media';
import { takePlayAll } from '@/lib/playAll';
import { roomSocket } from '@/lib/roomSocket';
import { isSolo, takeCarried } from '@/lib/soloRoom';
import { WatchTogetherSheet } from '@/components/WatchTogetherSheet';
import { subtitleFileToVttUrl } from '@/lib/subtitles';
import { YouTubeController, type YtCaptionTrack } from '@/lib/youtube';
import { LEVEL_LABEL, LEVEL_TEXT, roomLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { RoomLibrariesPicker } from '@/components/library/RoomLibraries';
import { SaveToPlaylistSheet } from '@/components/library/SaveToPlaylistSheet';
import { Avatar } from '@/components/Avatar';
import { CallBubblesLayer } from '@/components/CallBubblesLayer';
import {
  EarFilled,
  LibraryFilled,
  ListVideoFilled,
  MessageSquareFilled,
  MicFilled,
  PictureInPictureFilled,
  RectangleHorizontalFilled,
  SmileFilled,
  VideoFilled,
} from '@/components/icons';
import { InstallButton } from '@/components/InstallButton';
import { KeyboardGuide, KeyboardSpot } from '@/components/KeyboardGuide';
import { useShell } from '@/components/ShellContext';
import { Button } from '@/components/ui/button';
import { Badge, Input, SegmentedControl, Sheet, Switch } from '@/components/ui/primitives';

const TRANSPARENT_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const CC_LABELS: Record<CaptionSize, string> = {
  small: 'Small',
  normal: 'Normal',
  large: 'Large',
  huge: 'Extra large',
};
const ANIM_CLASSES = ['', 'anim-bounce', 'anim-arc', 'anim-wiggle'] as const;
// Touch: hold the emoji bar's handle this long before it drags, so a quick tap never moves it.
const RAIL_HOLD_MS = 280;

// Keeps children mounted for a short exit animation after `show` turns false.
function Presence({ show, ms = 160, children }: { show: boolean; ms?: number; children: (leaving: boolean) => React.ReactNode }) {
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) {
      setMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [show, ms]);
  if (!show && !mounted) return null;
  return <>{children(!show)}</>;
}

function extractVideoUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!m) return null;
  const u = m[0]!;
  if (/youtube\.com|youtu\.be|drive\.google\.com|\.(mp4|webm|mkv|m3u8)(\?|$)/i.test(u)) return u;
  return null;
}

function parseTimestampToSec(tok: string): number | null {
  const parts = tok.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  return null;
}

interface FloatingReaction {
  id: number;
  emoji: string;
  who: string;
  leftPct: number;
  swayPx: number;
  tiltDeg: number;
  animCls: string;
  sizeScale: number;
}

interface FxPulse {
  id: number;
  cls: string;
}

interface ChatToastItem {
  id: number;
  from: string;
  text: string;
}

type RailDock = 'right' | 'left' | 'bottom' | 'float';
interface RailPos {
  side: RailDock;
  x: number;
  y: number;
}

function ytIdFromUrl(u?: string | null): string | null {
  if (!u) return null;
  const m = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1]! : null;
}

function sortQueueNaturally(list: MovieItem[]): MovieItem[] {
  return [...list].sort((a, b) => {
    const pa = parseItem(a.name, a.path);
    const pb = parseItem(b.name, b.path);
    if (pa.show && pb.show) {
      const sc = pa.show.localeCompare(pb.show, undefined, { numeric: true });
      if (sc !== 0) return sc;
      const sa = pa.season ?? 0;
      const sb = pb.season ?? 0;
      if (sa !== sb) return sa - sb;
      const ea = pa.episode ?? 0;
      const eb = pb.episode ?? 0;
      if (ea !== eb) return ea - eb;
    }
    return pa.title.localeCompare(pb.title, undefined, { numeric: true });
  });
}

export interface WatchPageProps {
  roomId: string;
  play?: string;
  link?: string;
  title?: string;
  t?: number;
  launchNonce?: number;
  minimized?: boolean;
}

export function WatchPage({
  roomId,
  play: launchPlay,
  link: launchLink,
  title: launchTitle,
  t: launchT,
  launchNonce = 0,
  minimized = false,
}: WatchPageProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [prefs, setPref] = usePrefs();
  const { setMini, leaveWatch } = useShell();
  // Watching solo: no people, chat or call, and the room picture's place offers a room (lib/soloRoom.ts).
  const solo = isSolo(roomId);
  const [togetherOpen, setTogetherOpen] = useState(false);
  const openRoute = solo ? { to: '/solo' as const } : { to: '/r/$roomId' as const, params: { roomId } };

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const playerRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytRef = useRef<YouTubeController | null>(null);
  const altAudioRef = useRef<HTMLAudioElement | null>(null);
  const subFileInputRef = useRef<HTMLInputElement | null>(null);
  const p2pFileInputRef = useRef<HTMLInputElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const callRef = useRef<ReturnType<typeof createUnifiedCall> | null>(null);
  const saverRef = useRef<ReturnType<typeof createFilmSaver> | null>(null);
  const p2pRef = useRef<ReturnType<typeof createP2pVideo> | null>(null);
  const lastFsExitAtRef = useRef(0);
  const p2pBlobUrlRef = useRef<string | null>(null);
  const messagesListRef = useRef<HTMLOListElement | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbVidRef = useRef<HTMLVideoElement | null>(null);
  const lastThumbAtRef = useRef<number>(-1);
  const infoSwipeRef = useRef<{ id: number; x0: number; y0: number } | null>(null);
  const pipDragRef = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const [pipPos, setPipPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 400;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const boxW = w < 640 ? Math.min(248, Math.round(w * 0.62)) : 300;
    const boxH = Math.round((boxW * 9) / 16);
    const bottomPad = w < 768 ? 76 : 18;
    return { x: Math.max(12, w - boxW - 12), y: Math.max(64, h - boxH - bottomPad) };
  });
  const [verticalFs, setVerticalFs] = useState(false);
  const [ytReadyTick, setYtReadyTick] = useState(0);
  const [ytCaptionTracks, setYtCaptionTracks] = useState<YtCaptionTrack[]>([]);
  const [ytCaptionLang, setYtCaptionLang] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<'chat' | 'queue' | 'library'>(solo ? 'queue' : 'chat');
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1000px) and (min-height: 560px)').matches : false,
  );
  const [isLandscapePhone, setIsLandscapePhone] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(orientation: landscape) and (max-height: 559px)').matches : false,
  );
  const [prepStatus, setPrepStatus] = useState<{ step: 'checking' | 'download' | 'remux'; pct: number } | null>(null);
  const [osPip, setOsPip] = useState(false);
  const docPipWinRef = useRef<Window | null>(null);
  const prepAbortRef = useRef<AbortController | null>(null);
  const localPauseRef = useRef(false);
  const prepBlobUrlRef = useRef<string | null>(null);
  const prepTracksRef = useRef<number[] | null>(null);
  const autoRetrySrcRef = useRef<{ src: string; count: number }>({ src: '', count: 0 });
  const [queueDrag, setQueueDrag] = useState<{
    tier: 'synced' | 'library';
    from: number;
    over: number;
  } | null>(null);
  const queueDragRef = useRef<{
    tier: 'synced' | 'library';
    pointerId: number;
    from: number;
    over: number;
  } | null>(null);

  // Touch & gesture refs (YT swipe up/down, pinch-zoom & pan, horizontal scrub, 2x hold, double-tap streak)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    kind: 'maybe' | 'swipe' | 'scrub' | 'pinch' | 'pan' | 'hold';
    x0: number;
    y0: number;
    t0: number;
    time0: number;
    d0?: number;
    scale0?: number;
    panX0?: number;
    panY0?: number;
    to?: number;
    holdTimer?: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right'; streak: number } | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const rippleTimerRef = useRef<number | null>(null);
  const lastTouchAtRef = useRef(0);
  const lastPointerTypeRef = useRef<string>('mouse');
  const mouseHoldRef = useRef<number | null>(null);
  const swallowClickRef = useRef(false);

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const { data: roomMeta } = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => api.room(roomId),
    enabled: !solo,
  });
  const { data: allRooms = [] } = useQuery({
    queryKey: ['rooms'],
    queryFn: () => api.rooms(),
    staleTime: 20_000,
  });
  const { data: moviesData, refetch: refetchMovies } = useQuery({
    queryKey: ['movies', roomId],
    queryFn: () => api.movies(solo ? undefined : { room: roomId }),
    staleTime: 20_000,
  });

  // Identity
  const [localName, setLocalName] = useState(() => localStorage.getItem('wp-name') || '');
  const [nameInput, setNameInput] = useState(() => localStorage.getItem('wp-name') || '');
  const myName = me?.user?.name || localName || (solo ? 'You' : '');
  const needsName = Boolean(me && !me.hosted && !myName);

  // Shared single Room WebSocket state (ZERO ghost peers on minimize/expand!)
  const sessionSnap = useSyncExternalStore(
    useCallback((cb) => roomSocket.subscribe(cb), []),
    () => roomSocket.getSnapshot(),
  );
  const isCurrentSession = sessionSnap.roomId === roomId;
  const connState = isCurrentSession ? sessionSnap.connState : 'connecting';
  const myId = isCurrentSession ? sessionSnap.myId : null;
  const roomState = isCurrentSession ? sessionSnap.roomState : null;
  const messages = isCurrentSession ? sessionSnap.messages : [];
  const [chatText, setChatText] = useState('');
  const [unread, setUnread] = useState(0);
  const [chatOpen, setChatOpen] = useState(() =>
    typeof window !== 'undefined'
      ? !window.matchMedia('(orientation: landscape) and (max-height: 559px)').matches
      : true,
  );
  const [chatToasts, setChatToasts] = useState<ChatToastItem[]>([]);

  // Player state
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [controlsShown, setControlsShown] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [holding2x, setHolding2x] = useState(false);
  const [screenLocked, setScreenLocked] = useState(false);
  const [unlockHint, setUnlockHint] = useState(false);
  const [fillMode, setFillMode] = useState(false);
  const [videoScale, setVideoScale] = useState(1);
  const [videoPan, setVideoPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pullY, setPullY] = useState(0);
  const [gesturePill, setGesturePill] = useState('');
  const [ripple, setRipple] = useState<{ side: 'left' | 'right'; sec: number } | null>(null);
  const [seekTip, setSeekTip] = useState<{ x: number; sec: number; hasFrame: boolean } | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null);
  const [endedPrompt, setEndedPrompt] = useState(false);
  const [activeCaption, setActiveCaption] = useState<number>(-1);
  const [customSub, setCustomSub] = useState<{ label: string; src: string } | null>(null);
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const [audioHw, setAudioHw] = useState<{ hasBluetoothMic: boolean; hasWiredHeadset: boolean }>({
    hasBluetoothMic: false,
    hasWiredHeadset: false,
  });
  const [p2pState, setP2pState] = useState<P2pVideoStatus>({
    role: 'idle',
    title: '',
    peerCount: 0,
    connecting: false,
    remoteStream: null,
    error: '',
  });
  const [p2pLocalSrc, setP2pLocalSrc] = useState<string | null>(null);

  // Drawers, Popovers & Sheets
  const [guideOpen, setGuideOpen] = useState(false);
  // The keyboard help in the fullscreen chat: its pop-up, or the marked spot on the chat.
  const [keyboardHelp, setKeyboardHelp] = useState<'guide' | 'spot' | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareFallback, setShareFallback] = useState(false);
  const [levelOpen, setLevelOpen] = useState(false);      // who can open this room
  const [savingItem, setSavingItem] = useState<LibrarySource | null>(null); // the Save to playlist sheet
  const { canManage: canSaveToPlaylist, hosted: hostedSang, add: addToLibrary } = useLibrary();
  // A link pasted to play is kept in the Library: by the server on the hosted
  // Sang, and on the PC's (which has no accounts) in this device's own list.
  const keepPastedRef = useRef<(link: string, title?: string) => void>(() => {});
  keepPastedRef.current = (link, title) => {
    if (!hostedSang && canSaveToPlaylist) void addToLibrary(link, title).catch(() => { /* there already, or not a video link: the room says so */ });
  };
  const [roomLibsOpen, setRoomLibsOpen] = useState(false); // which playlists it shares
  const [savingLibs, setSavingLibs] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
  const [libTab, setLibTab] = useState<'library' | 'queue'>('library');
  const [libQuery, setLibQuery] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkHeaders, setLinkHeaders] = useState('');
  const [videoSettingsOpen, setVideoSettingsOpen] = useState(false);
  const [videoSettingsPage, setVideoSettingsPage] = useState<'main' | 'speed' | 'cc' | 'ccSize' | 'audio' | 'app'>('main');
  const [savedPickerOpen, setSavedPickerOpen] = useState(false);
  const [savedFilms, setSavedFilms] = useState<SavedFilmEntry[]>([]);
  const [localSavedMatch, setLocalSavedMatch] = useState<SavedFilmEntry | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [emojiSlot, setEmojiSlot] = useState<number | null>(null);
  const [customEmojiText, setCustomEmojiText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [topSearch, setTopSearch] = useState('');

  // Emoji bar state (scrollable chat strip when chat open; full movable emoji bar ONLY when chat closed in fullscreen/desktop!)
  const [chatEmojiOpen, setChatEmojiOpen] = useState(false);
  const [screenEmojiOpen, setScreenEmojiOpen] = useState(true);
  const [snapPreview, setSnapPreview] = useState<'left' | 'right' | 'bottom' | null>(null);
  const [railPos, setRailPos] = useState<RailPos>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('sang-rail-pos') || 'null');
      if (saved && ['right', 'left', 'bottom', 'float'].includes(saved.side)) return saved;
    } catch {}
    return { side: 'right', x: 16, y: 120 };
  });
  const railDragRef = useRef<{
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
    armed: boolean;
    timer: number | null;
  } | null>(null);
  // True while the emoji bar is held/dragged by its handle (lifts the bar).
  const [railLifted, setRailLifted] = useState(false);

  // Individual floating reactions (NO x5 batching!) & edge FX
  const [floats, setFloats] = useState<FloatingReaction[]>([]);
  const [fxPulses, setFxPulses] = useState<FxPulse[]>([]);
  const nextIdRef = useRef(1);

  // Up Next naturally sorted reorderable folder queue
  const [queue, setQueue] = useState<MovieItem[]>([]);
  useEffect(() => {
    if (moviesData?.movies) setQueue(sortQueueNaturally(moviesData.movies));
  }, [moviesData]);

  // Unified Call state (independent Voice & Video toggles; both off = call off)
  const [callState, setCallState] = useState<CallStatus>({
    joined: false,
    joining: false,
    voice: false,
    cam: false,
    hasCam: false,
    mic: false,
    focus: false,
    error: '',
    speaking: new Set(),
    othersTalking: false,
    local: null,
    remote: new Map(),
  });

  const myIdRef = useRef<number | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const chatBeforeFsRef = useRef(true);
  const prefsRef = useRef(prefs);
  const roomStateRef = useRef(roomState);
  const videoScaleRef = useRef(videoScale);
  const videoPanRef = useRef(videoPan);
  const controlsShownRef = useRef(controlsShown);
  const seekingRef = useRef(seeking);
  const videoSettingsOpenRef = useRef(videoSettingsOpen);
  const isYouTubeRef = useRef(false);
  const minimizedRef = useRef(minimized);
  const verticalFsRef = useRef(verticalFs);
  const syncedQueueLenRef = useRef(0);
  const hasUpNextRef = useRef(false);
  const durationRef = useRef(duration);
  // True while this device watches someone else's P2P share: its <video> plays a live
  // MediaStream, so its currentTime is time-since-stream-start, never the film position.
  const p2pViewerRef = useRef(false);
  const mouseBoostingRef = useRef(false);
  const localSeekAtRef = useRef(0);
  const customSubUrlRef = useRef<string | null>(null);
  useEffect(() => { chatOpenRef.current = chatOpen; }, [chatOpen]);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);
  useEffect(() => { roomStateRef.current = roomState; }, [roomState]);
  useEffect(() => { videoScaleRef.current = videoScale; }, [videoScale]);
  useEffect(() => { videoPanRef.current = videoPan; }, [videoPan]);
  useEffect(() => { controlsShownRef.current = controlsShown; }, [controlsShown]);
  useEffect(() => { seekingRef.current = seeking; }, [seeking]);
  useEffect(() => { videoSettingsOpenRef.current = videoSettingsOpen; }, [videoSettingsOpen]);
  useEffect(() => { minimizedRef.current = minimized; }, [minimized]);
  useEffect(() => { verticalFsRef.current = verticalFs; }, [verticalFs]);
  useEffect(() => { durationRef.current = duration; }, [duration]);

  const emojiRow = myEmojis(prefs);

  // Remember last room
  useEffect(() => {
    if (!solo) localStorage.setItem('wp-last-room', roomId);
  }, [roomId, solo]);

  // Track wide desktop layout & landscape phone vs vertical mobile portrait so emoji controls NEVER leak onto small vertical video
  useEffect(() => {
    const mqDesk = window.matchMedia('(min-width: 1000px) and (min-height: 560px)');
    const mqLand = window.matchMedia('(orientation: landscape) and (max-height: 559px)');
    let prevLand = mqLand.matches;
    const sync = () => {
      setIsDesktop(mqDesk.matches);
      setIsLandscapePhone(mqLand.matches);
      if (mqLand.matches && !prevLand) {
        chatBeforeFsRef.current = chatOpenRef.current;
        setChatOpen(false);
      } else if (!mqLand.matches && prevLand && !document.fullscreenElement) {
        setChatOpen(true);
      }
      prevLand = mqLand.matches;
    };
    sync();
    mqDesk.addEventListener('change', sync);
    mqLand.addEventListener('change', sync);
    return () => {
      mqDesk.removeEventListener('change', sync);
      mqLand.removeEventListener('change', sync);
    };
  }, []);

  // Visual Viewport (--app-h) fix for Android keyboard & installed PWA
  useEffect(() => {
    const syncViewport = () => {
      const h = window.visualViewport?.height || window.innerHeight;
      if (rootRef.current) rootRef.current.style.setProperty('--app-h', `${Math.round(h)}px`);
      if (!minimizedRef.current && window.innerWidth < 1000 && window.scrollY !== 0) window.scrollTo(0, 0);
    };
    syncViewport();
    window.visualViewport?.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      window.visualViewport?.removeEventListener('resize', syncViewport);
      window.visualViewport?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, []);

  // Keep the mini player on screen when the window resizes or the phone rotates.
  useEffect(() => {
    const clamp = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const boxW = w < 640 ? Math.min(248, Math.round(w * 0.62)) : 300;
      const boxH = Math.round((boxW * 9) / 16);
      const bottomPad = w < 768 ? 72 : 12;
      setPipPos((p) => {
        const x = Math.max(10, Math.min(w - boxW - 10, p.x));
        const y = Math.max(60, Math.min(h - boxH - bottomPad, p.y));
        return x === p.x && y === p.y ? p : { x, y };
      });
    };
    window.addEventListener('resize', clamp);
    window.addEventListener('orientationchange', clamp);
    return () => {
      window.removeEventListener('resize', clamp);
      window.removeEventListener('orientationchange', clamp);
    };
  }, []);

  const send = useCallback((msg: Record<string, unknown>) => {
    roomSocket.send(msg);
  }, []);

  // Init Unified Call, Film Saver & Direct P2P Video once for the entire lifetime of this Watch session
  // (NEVER torn down on minimize/PiP — only when truly leaving the room!)
  useEffect(() => {
    const c = createUnifiedCall({
      send,
      onChange: (st) => setCallState(st),
      getHeadphones: () => prefsRef.current.headphones,
      getAvoidBluetoothMic: () => prefsRef.current.avoidBluetoothMic,
    });
    callRef.current = c;
    const s = createFilmSaver((st) => setSaveStatus(st));
    saverRef.current = s;
    const p2p = createP2pVideo({
      send,
      onChange: (st) => setP2pState(st),
    });
    p2pRef.current = p2p;
    void detectAudioHardware().then(setAudioHw);
    // A deliberate leave (Leave room, closing the mini player, sign-out) tells the
    // room we left the call and stopped sharing before the socket closes.
    const offLeave = roomSocket.onBeforeLeave(() => {
      c.leave();
      p2p.stopHosting(true);
    });
    return () => {
      offLeave();
      c.leave();
      s.stop();
      p2p.stopHosting(true);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (customSubUrlRef.current) {
        URL.revokeObjectURL(customSubUrlRef.current);
        customSubUrlRef.current = null;
      }
      if (p2pBlobUrlRef.current) {
        URL.revokeObjectURL(p2pBlobUrlRef.current);
        p2pBlobUrlRef.current = null;
      }
      prepAbortRef.current?.abort();
      if (prepBlobUrlRef.current) {
        URL.revokeObjectURL(prepBlobUrlRef.current);
        prepBlobUrlRef.current = null;
      }
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    };
  }, [send]);

  // Spawn INDIVIDUAL playful floating emojis (NO x5 batching!) + cooldown-throttled edge-only FX
  const fxCooldownRef = useRef<Record<string, number>>({});
  const pushReaction = useCallback((emoji: string, who: string) => {
    if (!prefsRef.current.reactions) return;
    if (prefsRef.current.emojiEffects) {
      const fx = EMOJI_FX[emoji];
      const now = Date.now();
      if (fx && now - (fxCooldownRef.current[fx] || 0) > 1200) {
        fxCooldownRef.current[fx] = now;
        const fxId = nextIdRef.current++;
        const cls = `fx-${fx}`;
        setFxPulses((prev) => [...prev.filter((x) => x.cls !== cls).slice(-1), { id: fxId, cls }]);
        window.setTimeout(() => setFxPulses((prev) => prev.filter((x) => x.id !== fxId)), 1450);
      }
    }
    const id = nextIdRef.current++;
    const animCls = ANIM_CLASSES[Math.floor(Math.random() * ANIM_CLASSES.length)]!;
    const item: FloatingReaction = {
      id,
      emoji,
      who,
      leftPct: 10 + Math.random() * 80,
      swayPx: (Math.random() > 0.5 ? 1 : -1) * (12 + Math.random() * 22),
      tiltDeg: (Math.random() > 0.5 ? 1 : -1) * (6 + Math.random() * 12),
      animCls,
      sizeScale: 0.9 + Math.random() * 0.32,
    };
    setFloats((prev) => [...prev.slice(-23), item]);
    window.setTimeout(() => setFloats((cur) => cur.filter((x) => x.id !== id)), 3000);
  }, []);

  // Connect via single persistent RoomSocket (stays alive across Watch <-> Mini-Player/PiP!)
  const pendingLaunchRef = useRef<{ play?: string; link?: string; title?: string; t?: number } | null>(
    launchPlay || launchLink || launchT ? { play: launchPlay, link: launchLink, title: launchTitle, t: launchT } : null,
  );

  const flushPendingLaunch = useCallback(() => {
    // Coming from watching solo: the same film, second and queue.
    for (const msg of takeCarried(roomId)) roomSocket.send(msg);
    const launch = pendingLaunchRef.current;
    if (!launch) return;
    pendingLaunchRef.current = null;
    if (solo) {
      // A new pick starts over: what was queued behind the last one goes.
      roomSocket.send({ type: 'queue-clear' });
      const at = launch.t ? { pos: launch.t } : {};
      if (launch.link) roomSocket.send({ type: 'link', url: launch.link, title: launch.title, ...at });
      else if (launch.play) roomSocket.send({ type: 'select', movie: launch.play, title: launch.title, play: true, ...at });
      if (launch.link) keepPastedRef.current(launch.link);
      const rest = launch.play ? takePlayAll(launch.play) : null;
      if (rest) roomSocket.send(rest);
      return;
    }
    if (launch.link) {
      roomSocket.send({ type: 'link', url: launch.link });
      keepPastedRef.current(launch.link);
    } else if (launch.play) {
      if (launch.play.startsWith('drive:')) {
        roomSocket.send({
          type: 'link',
          url: `https://drive.google.com/file/d/${launch.play.slice(6)}/view`,
          ...(launch.t ? { pos: launch.t } : {}),
        });
      } else if (launch.play.startsWith('yt:')) {
        roomSocket.send({
          type: 'link',
          url: `https://www.youtube.com/watch?v=${launch.play.slice(3)}`,
          ...(launch.t ? { pos: launch.t } : {}),
        });
      } else if (launch.play.startsWith('url:')) {
        roomSocket.send({ type: 'link', url: launch.play.slice(4), ...(launch.t ? { pos: launch.t } : {}) });
      } else {
        roomSocket.send({ type: 'select', movie: launch.play, play: true, ...(launch.t ? { pos: launch.t } : {}) });
      }
      const rest = takePlayAll(launch.play);     // the rest of a playlist, into Up Next
      if (rest) roomSocket.send(rest);
    } else if (launch.t && launch.t > 0) {
      roomSocket.send({ type: 'seek', pos: launch.t });
    }
  }, [roomId, solo]);

  // Handle subsequent play/link launches into this already-open Watch session
  const lastLaunchNonceRef = useRef(launchNonce);
  useEffect(() => {
    if (launchNonce === lastLaunchNonceRef.current) return;
    lastLaunchNonceRef.current = launchNonce;
    if (launchPlay || launchLink || launchT) {
      pendingLaunchRef.current = { play: launchPlay, link: launchLink, title: launchTitle, t: launchT };
      if (roomSocket.getSnapshot().connState === 'open' && roomSocket.getSnapshot().myId !== null) {
        flushPendingLaunch();
      }
    }
  }, [launchNonce, launchPlay, launchLink, launchTitle, launchT, flushPendingLaunch]);

  useEffect(() => {
    myIdRef.current = myId;
  }, [myId]);

  const myNameRef = useRef(myName);
  useEffect(() => { myNameRef.current = myName; }, [myName]);

  // Update display name without tearing down the WebSocket or active calls/P2P (M9 fix)
  useEffect(() => {
    if (!myName) return;
    if (roomSocket.getSnapshot().roomId === roomId) {
      roomSocket.connect(roomId, myName);
    }
  }, [roomId, myName]);

  useEffect(() => {
    const initialName = myNameRef.current;
    if (!initialName) return;
    roomSocket.connect(roomId, initialName);

    if (roomSocket.getSnapshot().connState === 'open' && roomSocket.getSnapshot().myId !== null) {
      flushPendingLaunch();
    }

    const unsub = roomSocket.onEvent((msg) => {
      const t = msg.type;
      if (t === 'welcome') {
        flushPendingLaunch();
      } else if (t === 'chat') {
        const cm = msg as unknown as ChatMessage;
        if (!solo && !chatOpenRef.current && cm.fromId !== myIdRef.current) {
          setUnread((u) => u + 1);
          if (prefsRef.current.toasts && !cm.system && cm.from && !minimizedRef.current) {
            const tid = nextIdRef.current++;
            setChatToasts((prev) => [...prev.slice(-2), { id: tid, from: cm.from!, text: cm.text }]);
            window.setTimeout(() => setChatToasts((cur) => cur.filter((x) => x.id !== tid)), 4500);
          }
        }
      } else if (t === 'react') {
        pushReaction(String(msg.emoji || ''), String(msg.from || ''));
      } else if (t === 'library') {
        // Its playlists changed, or who may see them.
        void qc.invalidateQueries({ queryKey: ['movies', roomId] });
        void qc.invalidateQueries({ queryKey: ['room', roomId] });
      } else if (t === 'link-status') {
        const txt = String(msg.text || '');
        if (msg.ok === false) toast.error(txt);
        else if (!msg.pending) {
          if (txt) toast.success(txt);
          // Whoever plays a link has it in their Library from then on.
          void qc.invalidateQueries({ queryKey: ['libraries'] });
        }
      } else if (t === 'error') {
        toast.error(String(msg.text || 'Error'));
      } else if (t === 'call-rtc') {
        void callRef.current?.signal(
          Number(msg.from),
          msg.data as { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
        );
      } else if (t === 'call-full') {
        callRef.current?.full(Number(msg.max || 4));
      } else if (t === 'p2p-rtc') {
        void p2pRef.current?.signal(
          Number(msg.from),
          msg.data as { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
        );
      }
    });

    return () => {
      unsub();
      if (roomSocket.getSnapshot().roomId === roomId) {
        roomSocket.disconnect();
      }
    };
  }, [roomId, Boolean(myName), pushReaction, flushPendingLaunch]);

  useEffect(() => {
    if (connState === 'missing') {
      toast.error(me?.hosted ? 'This room was deleted, or it’s private now' : 'This room no longer exists');
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      leaveWatch();
      void navigate({ to: '/' });
    } else if (connState === 'kicked') {
      toast.error('You were removed from this room');
    } else if (connState === 'locked') {
      if (me?.hosted) {
        // Hosted Sang: 4401 means the session ended, so sign in again.
        toast.error('Please sign in again to join this room');
        leaveWatch();
        void qc.invalidateQueries({ queryKey: ['me'] });
        void navigate({ to: '/login', search: { next: `/r/${roomId}` } });
      } else {
        toast.error('This room is locked with a password');
      }
    }
  }, [connState, leaveWatch, navigate, me?.hosted, qc, roomId]);

  // Sync Call & P2P Video rosters
  useEffect(() => {
    if (roomState?.users && myId !== null) {
      callRef.current?.setRoom(myId, roomState.users);
      p2pRef.current?.syncRoom(myId, roomState.users, roomState.p2p ?? null);
    }
  }, [roomState?.users, roomState?.p2p, myId]);

  // Where the room's film is right now by the room clock (the position every player syncs to).
  const roomClockPos = useCallback(() => {
    const st = roomStateRef.current;
    if (!st) return 0;
    const elapsed = st.running ? Math.max(0, (Date.now() - st.at) / 1000) * (st.rate || 1) : 0;
    return Math.max(0, (st.pos || 0) + elapsed);
  }, []);

  // The Bluetooth audio offset shifts only this device's picture; positions sent to
  // the room take it back out so it never moves anyone else.
  const audioOffsetSec = useCallback(() => (prefsRef.current.audioOffsetMs || 0) / 1000, []);

  // Helper to read active player currentTime & duration (works identically for <video> and YouTube!)
  const getActiveTime = useCallback(() => {
    if (p2pViewerRef.current) return roomClockPos();
    const t = isYouTubeRef.current ? ytRef.current?.currentTime : videoRef.current?.currentTime;
    if (t === undefined || t === null) return roomStateRef.current?.pos ?? 0;
    return Math.max(0, t - audioOffsetSec());
  }, [roomClockPos, audioOffsetSec]);

  const getActiveDuration = useCallback(() => {
    if (p2pViewerRef.current) return roomStateRef.current?.p2p?.duration || 0;
    if (isYouTubeRef.current) return ytRef.current?.duration || 0;
    const d = videoRef.current?.duration;
    return d && Number.isFinite(d) && d > 0 ? d : 0;
  }, []);

  // Persist cross-device Continue Watching progress every 25s + on leave
  useEffect(() => {
    const movieKey = roomState?.movie;
    if (!movieKey || movieKey.startsWith('p2p:')) return;
    api.watching(movieKey);
    const title = tidyTitle(roomState?.media?.title || movieKey) || 'Film';
    const save = () => {
      const pos = Math.floor(getActiveTime());
      if (pos < 5) return;
      const dur = getActiveDuration();
      void api.saveProgress({
        movie: movieKey,
        title,
        pos,
        duration: dur > 0 ? Math.floor(dur) : undefined,
      });
    };
    const iv = window.setInterval(save, 25_000);
    return () => {
      clearInterval(iv);
      save();
    };
  }, [roomState?.movie, roomState?.media?.title, getActiveTime, getActiveDuration]);

  // Sleep timer
  useEffect(() => {
    if (!sleepAt) return;
    const ms = sleepAt - Date.now();
    if (ms <= 0) {
      send({ type: 'pause', pos: getActiveTime() });
      setSleepAt(null);
      return;
    }
    const id = window.setTimeout(() => {
      send({ type: 'pause', pos: getActiveTime() });
      setSleepAt(null);
      toast.info('Sleep timer paused playback');
    }, ms);
    return () => clearTimeout(id);
  }, [sleepAt, send, getActiveTime]);

  // Auto-scroll ONLY the chat list
  useEffect(() => {
    const el = messagesListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Resolve media source (supports Drive/Direct/HLS/YouTube + Direct P2P local file!)
  const isP2p = Boolean(roomState?.p2p || roomState?.media?.kind === 'p2p');
  const isP2pHost = Boolean(isP2p && roomState?.p2p && myId !== null && roomState.p2p.hostId === myId);
  p2pViewerRef.current = isP2p && !isP2pHost;
  const mediaSrc = useMemo(() => {
    if (isP2p) return isP2pHost ? p2pLocalSrc : 'p2p-remote';
    if (!roomState?.movie && !roomState?.media) return null;
    const m = roomState.media;
    if (m?.src) return m.src;
    if (m?.url) return m.url;
    if (roomState.movie?.startsWith('yt:')) return `https://www.youtube.com/watch?v=${roomState.movie.slice(3)}`;
    if (roomState.movie) return `/media/${roomState.movie.split('/').map(encodeURIComponent).join('/')}`;
    return null;
  }, [isP2p, isP2pHost, p2pLocalSrc, roomState?.movie, roomState?.media]);

  const ytId = useMemo(() => {
    const m = roomState?.media;
    if (m?.kind === 'youtube' || m?.kind === 'yt') {
      return m.videoId || m.id || ytIdFromUrl(m.url || mediaSrc);
    }
    if (roomState?.movie?.startsWith('yt:')) return roomState.movie.slice(3);
    return ytIdFromUrl(mediaSrc);
  }, [roomState?.media, roomState?.movie, mediaSrc]);
  const isYouTube = Boolean(ytId);
  useEffect(() => { isYouTubeRef.current = isYouTube; }, [isYouTube]);

  // Keep ShellContext's `mini` metadata in sync when minimized, or auto-leave if room is empty (no video + no call)
  useEffect(() => {
    if (!minimized) {
      setMini(null);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    if (verticalFsRef.current) setVerticalFs(false);
    if (!mediaSrc && !callState.joined) {
      leaveWatch();
      return;
    }
    setMini({
      roomId,
      roomName: solo ? 'Solo' : roomMeta?.name || roomId,
      userName: myName,
      title: tidyTitle(roomState?.media?.title || roomState?.movie || '') || (callState.joined ? 'In call' : 'Playing'),
      playing: Boolean(roomState?.running),
      peopleCount: roomState?.users.length ?? 1,
      inCall: callState.joined,
    });
  }, [
    minimized,
    mediaSrc,
    callState.joined,
    roomId,
    roomMeta?.name,
    myName,
    roomState?.media?.title,
    roomState?.movie,
    roomState?.running,
    roomState?.users.length,
    setMini,
    leaveWatch,
  ]);

  const subtitleTracks = useMemo(() => {
    const m = roomState?.media;
    const base = m?.subtitleTracks?.length
      ? m.subtitleTracks
      : m?.subtitles
        ? [{ label: 'Subtitles', src: m.subtitles }]
        : [];
    return customSub ? [...base, customSub] : base;
  }, [roomState?.media, customSub]);

  const sidecarAudio = useMemo(() => roomState?.media?.audioTracks || [], [roomState?.media]);
  const filmAudio = useFilmAudio({
    videoRef,
    audioRef: altAudioRef,
    src: isYouTube || (isP2p && !isP2pHost) || roomState?.media?.kind === 'hls' || /\.m3u8(\?|$)/i.test(mediaSrc || '') ? null : mediaSrc,
    sidecars: sidecarAudio,
    preparedUrlRef: prepBlobUrlRef,
    preparedTracksRef: prepTracksRef,
  });
  const lookForAudio = filmAudio.look;
  useEffect(() => {
    if (videoSettingsOpen) lookForAudio();
  }, [videoSettingsOpen, lookForAudio, mediaSrc]);

  // Mount synced YouTube IFrame API controller (YT.Player) inside ytHostRef
  useEffect(() => {
    if (needsName) return;
    const host = ytHostRef.current;
    if (!host) return;
    const ctrl = new YouTubeController(host, {
      onReady: () => {
        setVideoError('');
        setYtReadyTick((n) => n + 1);
      },
      onTimeUpdate: ({ currentTime: ct, duration: dur, bufferedPct: buf }) => {
        if (!isYouTubeRef.current) return;
        if (!seekingRef.current) setCurrentTime(Math.max(0, ct - (prefsRef.current.audioOffsetMs || 0) / 1000));
        if (dur > 0) setDuration(dur);
        setBufferedPct(buf);
      },
      onPlaying: () => {
        setNeedsTap(false);
        setVideoError('');
      },
      onEnded: () => {
        if (!isYouTubeRef.current) return;
        const nextItem = roomStateRef.current?.queue?.[0];
        if (syncedQueueLenRef.current > 0 && nextItem) {
          // id: the server ignores it if someone else already moved the queue on.
          send({ type: 'queue-play-next', after: roomStateRef.current?.movie, id: nextItem.id });
          return;
        }
        send({ type: 'pause', pos: ytRef.current?.duration || durationRef.current });
        if (hasUpNextRef.current) setEndedPrompt(true);
      },
      onError: (msg) => {
        if (isYouTubeRef.current) setVideoError(msg);
      },
      onCaptionTracks: (tracks) => {
        setYtCaptionTracks(tracks);
      },
    });
    ytRef.current = ctrl;
    return () => {
      ctrl.destroy();
      ytRef.current = null;
    };
  }, [needsName, send]);

  // Sync Sang's Captions setting (Off or chosen language) directly to YouTube's IFrame API!
  useEffect(() => {
    if (!isYouTube) return;
    ytRef.current?.setCaptionLang(ytCaptionLang);
  }, [isYouTube, ytCaptionLang, ytReadyTick]);

  // Load or unload YouTube video via YT.Player
  useEffect(() => {
    const yt = ytRef.current;
    if (!yt) return;
    if (!ytId) {
      yt.unload();
      return;
    }
    setVideoError('');
    setEndedPrompt(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setVideoScale(1);
    setVideoPan({ x: 0, y: 0 });
    setFillMode(false);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
    }
    const st = roomStateRef.current;
    const elapsed = st?.running ? Math.max(0, (Date.now() - st.at) / 1000) * (st.rate || 1) : 0;
    const startSec = Math.max(0, (st?.pos || 0) + elapsed);
    void yt.load(ytId, startSec);
  }, [ytId]);

  // Attach incoming WebRTC P2P video stream for viewers
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !isP2p || isP2pHost) return;
    if (p2pState.remoteStream) {
      if (vid.srcObject !== p2pState.remoteStream) {
        vid.removeAttribute('src');
        vid.srcObject = p2pState.remoteStream;
      }
      void vid.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
    }
  }, [isP2p, isP2pHost, p2pState.remoteStream]);

  // On-device Drive MKV -> MP4 remux helper (uses mediabunny + OPFS cache, zero PC/server help needed!)
  const runDrivePrepare = useCallback(
    async (src: string, key: string, title: string, size?: number) => {
      const ctl = new AbortController();
      const old = prepAbortRef.current;
      prepAbortRef.current = ctl;
      old?.abort();
      const prepMovie = roomStateRef.current?.movie;
      // Cancelled (not replaced by a newer prepare): stop holding the room up.
      ctl.signal.addEventListener('abort', () => {
        if (prepAbortRef.current === ctl) send({ type: 'loading', loading: false, movie: prepMovie });
      });
      setVideoError('');
      setPrepStatus({ step: 'checking', pct: 0 });
      send({ type: 'loading', loading: true, movie: prepMovie, prep: 0 });

      let lastPrepPct = 0;
      try {
        const cached = await getPreparedFilm(key);
        if (ctl.signal.aborted) return;
        if (cached && videoRef.current) {
          if (prepBlobUrlRef.current) URL.revokeObjectURL(prepBlobUrlRef.current);
          const url = URL.createObjectURL(cached);
          prepBlobUrlRef.current = url;
          prepTracksRef.current = preparedTracks(key);
          setPrepStatus(null);
          videoRef.current.src = url;
          videoRef.current.load();
          return;
        }

        const plan = await checkDriveMedia(src);
        if (ctl.signal.aborted) return;
        if (plan.asIs && videoRef.current) {
          setPrepStatus(null);
          videoRef.current.src = src;
          videoRef.current.load();
          if (roomStateRef.current?.movie) {
            const mNow = roomStateRef.current.media;
            void saverRef.current?.start(
              src,
              { movie: roomStateRef.current.movie, title },
              { size: mNow?.size, etag: mNow?.version, type: mNow?.type },
            );
          }
          return;
        }

        const { file, lostSound, tracks } = await prepareDriveFilm(
          { key, src, size, title, plan },
          (step, frac) => {
            if (ctl.signal.aborted) return;
            const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
            setPrepStatus({ step, pct });
            const overall = step === 'download' ? frac * 0.55 : 0.55 + frac * 0.45;
            // Progress comes per fetch chunk: tell the room only when the whole percent moves.
            const overallPct = Math.round(overall * 100);
            if (overallPct === lastPrepPct) return;
            lastPrepPct = overallPct;
            send({ type: 'loading', loading: true, movie: roomStateRef.current?.movie, prep: overallPct });
          },
          ctl.signal,
        );
        if (ctl.signal.aborted || !videoRef.current) return;
        if (prepBlobUrlRef.current) URL.revokeObjectURL(prepBlobUrlRef.current);
        const url = URL.createObjectURL(file);
        prepBlobUrlRef.current = url;
        prepTracksRef.current = tracks;
        setPrepStatus(null);
        if (lostSound) toast.warning('Prepared video without audio (audio track was unsupported on this device)');
        videoRef.current.src = url;
        videoRef.current.load();
      } catch (err: any) {
        if (ctl.signal.aborted || err?.name === 'AbortError') return;
        setPrepStatus(null);
        send({ type: 'loading', loading: false, movie: roomStateRef.current?.movie });
        setVideoError(err instanceof PrepareError ? err.message : 'Could not prepare this Drive video on this device.');
      }
    },
    [send],
  );

  // Load media & captions into <video> (auto-remuxes Drive MKVs on-device via mediabunny!)
  const loadedSrcRef = useRef<string | null>(null);
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || isYouTube || !mediaSrc || (isP2p && !isP2pHost)) {
      prepAbortRef.current?.abort();
      setPrepStatus(null);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (!isP2p) loadedSrcRef.current = null;
      if (!isP2p) saverRef.current?.stop();
      return;
    }
    if (loadedSrcRef.current === mediaSrc) return;
    loadedSrcRef.current = mediaSrc;
    prepAbortRef.current?.abort();
    setPrepStatus(null);
    setVideoError('');
    setEndedPrompt(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setVideoScale(1);
    setVideoPan({ x: 0, y: 0 });
    setFillMode(false);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (vid.srcObject) vid.srcObject = null;

    const title = tidyTitle(roomState?.media?.title || roomState?.movie || '') || 'Film';
    // Drive MKV (or non-MP4 container marked prepare=true): check & remux on-device cleanly!
    if (!isP2p && roomState?.media?.kind === 'drive' && roomState.media.prepare) {
      const prepKey = roomState.media.version || roomState.movie || mediaSrc;
      void runDrivePrepare(mediaSrc, prepKey, title, roomState.media.size);
      return;
    }

    const isHls = !isP2p && (roomState?.media?.kind === 'hls' || /\.m3u8(\?|$)/i.test(mediaSrc));
    const mMeta = {
      size: roomState?.media?.size,
      etag: roomState?.media?.version,
      type: roomState?.media?.type,
    };

    // Prime SangFilms cache metadata BEFORE loading <video> so sw.js serves & locks from chunk 0
    // (prevents duplicate Google Drive fetches and Chrome mixed-source errors!).
    let cancelled = false;
    void (async () => {
      if (!isHls && !isP2p && mMeta.size && mMeta.etag) {
        await primeFilm(mediaSrc, mMeta);
      }
      if (cancelled || !videoRef.current || loadedSrcRef.current !== mediaSrc) return;
      if (isHls && Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true });
        hlsRef.current = hls;
        hls.loadSource(mediaSrc);
        hls.attachMedia(videoRef.current);
      } else {
        videoRef.current.src = mediaSrc;
        videoRef.current.load();
      }
      if (!isHls && !isP2p && roomState?.movie) {
        void saverRef.current?.start(mediaSrc, { movie: roomState.movie, title }, mMeta);
      }
      // Check if a complete local saved copy exists for Drive-down / offline P2P fallback
      const hit = await findSavedFilmForMedia(mediaSrc, mMeta.etag).catch(() => null);
      if (!cancelled) setLocalSavedMatch(hit);
    })();
    return () => { cancelled = true; };
  }, [
    mediaSrc,
    isYouTube,
    isP2p,
    isP2pHost,
    roomState?.media?.kind,
    roomState?.media?.prepare,
    roomState?.media?.version,
    roomState?.media?.size,
    roomState?.media?.title,
    roomState?.movie,
    prefs.dataMode,
    runDrivePrepare,
  ]);

  // Sync active subtitle track mode on <video>
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const tracks = [...vid.textTracks];
    tracks.forEach((tr, i) => {
      tr.mode = i === activeCaption ? 'showing' : 'disabled';
    });
  }, [activeCaption, subtitleTracks]);

  // Server-authoritative playback clock sync (drives BOTH <video> AND YouTube YT.Player!)
  // Reads only refs, so the same function serves new room state, the 1 s tick,
  // a return to the tab, and pauses/plays this page didn't ask for.
  const syncPlayer = useCallback(() => {
    const st = roomStateRef.current;
    if (!st || p2pViewerRef.current) return;
    const target = Math.max(0, roomClockPos() + audioOffsetSec());
    const rate = st.rate || 1;
    // Also hold off right after our own seek, until the room's answer arrives.
    const userSeeking = seekingRef.current || (st.at < localSeekAtRef.current && Date.now() - localSeekAtRef.current < 2000);

    if (isYouTubeRef.current) {
      const yt = ytRef.current;
      if (!yt || !yt.isReady) return;
      if (!userSeeking && Math.abs(yt.currentTime - target) > 0.9) {
        const dur = yt.duration;
        yt.currentTime = dur > 0 ? Math.min(dur, target) : target;
      }
      if (yt.playbackRate !== rate) yt.playbackRate = rate;
      if (st.running) {
        if (yt.paused) {
          if (yt.ended) yt.currentTime = 0;
          void yt
            .play()
            .then(() => setNeedsTap(false))
            .catch(() => setNeedsTap(true));
        }
      } else if (!yt.paused) {
        yt.pause();
      }
      return;
    }

    const vid = videoRef.current;
    if (!vid) return;
    const dur = vid.duration;
    const hasDur = Number.isFinite(dur) && dur > 0;
    const atEnd = hasDur && target >= dur - 0.5;
    if (vid.readyState >= 1 && !userSeeking && !vid.seeking) {
      // Up to 2 s off while playing (after a short stall, say): speed up or slow
      // down a little until caught up. Further off (or paused): jump.
      const drift = vid.currentTime - (hasDur ? Math.min(dur, target) : target);
      if (Math.abs(drift) > (st.running ? 2 : 0.15)) {
        vid.currentTime = hasDur ? Math.min(dur, target) : target;
        vid.playbackRate = rate;
      } else if (st.running && Math.abs(drift) > 0.25) {
        const k = Math.abs(drift) > 1 ? 0.1 : 0.05;
        vid.playbackRate = rate * (drift > 0 ? 1 - k : 1 + k);
      } else if (vid.playbackRate !== rate) {
        vid.playbackRate = rate;
      }
    } else if (vid.playbackRate !== rate) {
      vid.playbackRate = rate;
    }
    if (st.running) {
      if (vid.paused && !localPauseRef.current && !(vid.ended && atEnd) && (vid.currentSrc || vid.srcObject)) {
        if (vid.ended) vid.currentTime = Math.max(0, target);
        void vid
          .play()
          .then(() => setNeedsTap(false))
          .catch((err) => {
            if ((err as DOMException)?.name === 'NotAllowedError') setNeedsTap(true);
          });
      }
    } else if (!vid.paused) {
      vid.pause();
    }

    // Keep alternate language audio track tightly synced with <video> (H5 fix)
    if (altAudioRef.current) followFilm(altAudioRef.current, vid);
  }, [roomClockPos, audioOffsetSec]);

  useEffect(() => {
    // A new room state is the room speaking: it outranks a pause made on this device.
    localPauseRef.current = false;
    syncPlayer();
    // (Not on `seeking`: the room hasn't heard the new position yet when a drag ends,
    // so syncing then would yank the player back; the 1 s tick and the next state cover it.)
  }, [roomState, isYouTube, ytReadyTick, isP2p, isP2pHost, prefs.audioOffsetMs, syncPlayer]);

  // The room only sends state when something changes, so keep this player tight
  // to the room clock between messages, and catch up on returning to the tab.
  useEffect(() => {
    const iv = window.setInterval(() => {
      if (!roomStateRef.current?.running || isYouTubeRef.current || p2pViewerRef.current) return;
      // Live streams (no finite duration) can't be held to the room clock every second.
      const v = videoRef.current;
      if (v && v.currentSrc && !Number.isFinite(v.duration)) return;
      syncPlayer();
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        localPauseRef.current = false;
        syncPlayer();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [syncPlayer]);

  // The <video> paused or played on its own (system picture-in-picture, Android's
  // media notification, a headset button): bring it back in line with the room.
  const onNativePlayPause = useCallback(() => {
    const st = roomStateRef.current;
    const vid = videoRef.current;
    if (!st || !vid || isYouTubeRef.current || p2pViewerRef.current) return;
    if (vid.paused === !st.running) {
      if (!vid.paused) localPauseRef.current = false;
      return;
    }
    // In the system picture-in-picture window, pause/play is the person's own choice:
    // pass it to the room, as the old client did. Anywhere else (Android pausing in the
    // background, an autoplay refusal) the room's state wins.
    if (typeof document !== 'undefined' && document.pictureInPictureElement === vid) {
      const dur = getActiveDuration();
      const pos = dur > 0 ? Math.min(dur, roomClockPos()) : roomClockPos();
      send(vid.paused ? { type: 'pause', pos } : { type: 'play', pos });
      return;
    }
    // A headset button, the media notification or a phone call paused just this
    // device: leave it paused (the 1 s tick won't restart it) until the room's next
    // state or the person comes back to the tab.
    if (vid.paused && st.running) {
      localPauseRef.current = true;
      return;
    }
    localPauseRef.current = false;
    syncPlayer();
  }, [syncPlayer, send, getActiveDuration, roomClockPos]);

  // Apply volume & film ducking (drives both <video> and YouTube!)
  useEffect(() => {
    const duckMult = prefs.duck && !callState.focus && callState.othersTalking ? 0.28 : 1;
    const effVol = Math.max(0, Math.min(1, volume * duckMult));
    if (isYouTube) {
      ytRef.current?.setVolume(effVol, muted);
      return;
    }
    const vid = videoRef.current;
    const alt = altAudioRef.current;
    if (!vid) return;
    vid.muted = muted || filmAudio.separate;
    vid.volume = effVol;
    if (alt) {
      alt.muted = muted;
      alt.volume = effVol;
    }
  }, [isYouTube, ytReadyTick, muted, volume, prefs.duck, callState.focus, callState.othersTalking, filmAudio.separate]);

  // Smooth ~2.2s controls auto-hide (matching YouTube APK; never flips off in <1s!)
  const scheduleHide = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      if (roomStateRef.current?.running && !seekingRef.current && !videoSettingsOpenRef.current) {
        setControlsShown(false);
      }
    }, 2200);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsShown(true);
    scheduleHide();
  }, [scheduleHide]);

  // Keep controls visible when paused, and smoothly fade ~2.2s after playback starts
  const wasRunningRef = useRef(false);
  useEffect(() => {
    const running = Boolean(roomState?.running);
    if (!running) {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      setControlsShown(true);
    } else if (!wasRunningRef.current) {
      scheduleHide();
    }
    wasRunningRef.current = running;
  }, [roomState?.running, scheduleHide]);

  // Fullscreen + Auto-Rotate on mobile (landscape for normal FS, portrait for vertical FS!)
  const lockOrientation = useCallback(async (want?: 'landscape' | 'portrait') => {
    const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (!so?.lock) return;
    const v = videoRef.current;
    const target = want || (!isYouTubeRef.current && v && v.videoHeight > v.videoWidth ? 'portrait' : 'landscape');
    try {
      await so.lock(target);
    } catch {
      /* desktop or unsupported browser */
    }
  }, []);

  useEffect(() => {
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (fs) {
        chatBeforeFsRef.current = chatOpenRef.current;
        setChatOpen(false);
        if (window.matchMedia('(pointer: coarse)').matches) {
          void lockOrientation(verticalFsRef.current ? 'portrait' : undefined);
        }
      } else {
        lastFsExitAtRef.current = Date.now();
        setVerticalFs(false);
        verticalFsRef.current = false;
        // Returning from fullscreen to portrait mobile: always restore chat panel so video emoji bar never leaks;
        // on desktop restore whatever state it had before fullscreen.
        if (!window.matchMedia('(min-width: 1000px) and (min-height: 560px)').matches) {
          setChatOpen(true);
        } else {
          setChatOpen(chatBeforeFsRef.current);
        }
        try { screen.orientation?.unlock?.(); } catch {}
        setFillMode(false);
        setVideoScale(1);
        setVideoPan({ x: 0, y: 0 });
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [lockOrientation]);

  const vfsPushedRef = useRef(false);

  const enterVerticalFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!verticalFsRef.current && typeof history !== 'undefined') {
      try {
        history.pushState({ ...(history.state || {}), sangVfs: true }, '');
        vfsPushedRef.current = true;
      } catch { /* ignore */ }
    }
    setVerticalFs(true);
    verticalFsRef.current = true;
    wakeControls();
    if (el && !document.fullscreenElement) {
      try {
        await el.requestFullscreen();
        if (window.matchMedia('(pointer: coarse)').matches) await lockOrientation('portrait');
      } catch {
        /* CSS .is-vertical-fs fallback handles full-viewport vertical fullscreen cleanly */
      }
    }
  }, [lockOrientation, wakeControls]);

  const exitAnyFullscreen = useCallback(async (fromPopState = false) => {
    lastFsExitAtRef.current = Date.now();
    setVerticalFs(false);
    verticalFsRef.current = false;
    if (!window.matchMedia('(min-width: 1000px) and (min-height: 560px)').matches) {
      setChatOpen(true);
    }
    if (vfsPushedRef.current) {
      vfsPushedRef.current = false;
      if (!fromPopState) {
        try { history.back(); } catch { /* ignore */ }
      }
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      try { screen.orientation?.unlock?.(); } catch {}
      setFillMode(false);
      setVideoScale(1);
      setVideoPan({ x: 0, y: 0 });
    }
  }, []);

  // Browser/hardware Back exits vertical fullscreen back to portrait room view instead of leaving the room!
  useEffect(() => {
    const onPop = () => {
      if (verticalFsRef.current) {
        void exitAnyFullscreen(true);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [exitAnyFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement || verticalFsRef.current) {
      await exitAnyFullscreen();
    } else {
      setVerticalFs(false);
      verticalFsRef.current = false;
      await el.requestFullscreen().catch(() => {});
      if (window.matchMedia('(pointer: coarse)').matches) await lockOrientation();
    }
  }, [exitAnyFullscreen, lockOrientation]);

  // Playback actions (drive both <video> and YouTube!)
  const togglePlay = useCallback(() => {
    const cur = getActiveTime();
    const dur = getActiveDuration();
    const endedNow = isYouTubeRef.current
      ? Boolean(ytRef.current?.ended || (dur > 0 && cur >= dur - 0.15))
      : Boolean(videoRef.current && (videoRef.current.ended || (dur > 0 && cur >= dur - 0.15)));
    // The room clock, not this player's (possibly stalled or drifting) currentTime.
    const roomPos = dur > 0 ? Math.min(dur, roomClockPos()) : roomClockPos();
    // Paused only on this device (headset, notification): Play picks the room back up.
    if (localPauseRef.current && roomStateRef.current?.playing && !endedNow) {
      localPauseRef.current = false;
      syncPlayer();
      return;
    }
    if (roomStateRef.current?.playing && !endedNow) {
      send({ type: 'pause', pos: roomPos });
    } else {
      const startPos = endedNow ? 0 : roomPos;
      if (endedNow && !p2pViewerRef.current) {
        if (isYouTubeRef.current && ytRef.current) ytRef.current.currentTime = 0;
        else if (videoRef.current) videoRef.current.currentTime = 0;
      }
      setEndedPrompt(false);
      send({ type: 'play', pos: startPos });
    }
  }, [send, getActiveTime, getActiveDuration, roomClockPos, syncPlayer]);

  const seekTo = useCallback(
    (pos: number) => {
      const dur = duration || getActiveDuration();
      const clamped = Math.max(0, Math.min(dur || 1e9, pos));
      setCurrentTime(clamped);
      // Positions are in room time; this player runs ahead by the audio offset.
      const local = Math.max(0, clamped + audioOffsetSec());
      localSeekAtRef.current = Date.now();
      if (isYouTubeRef.current && ytRef.current) ytRef.current.currentTime = local;
      else if (videoRef.current && !p2pViewerRef.current) videoRef.current.currentTime = local;
      send({ type: 'seek', pos: clamped });
    },
    [duration, getActiveDuration, send, audioOffsetSec],
  );

  // Seek bar: commit a drag (or arrow-key steps) however it ends, so the bar never
  // stays stuck in seeking mode with the player no longer following the room.
  const commitSeekInput = (e: React.SyntheticEvent<HTMLInputElement>) => {
    if (!seekingRef.current) return;
    seekingRef.current = false;
    setSeeking(false);
    seekTo(Number(e.currentTarget.value));
    wakeControls();
  };

  // Smooth Minimize to Floating PiP (NEVER unmounts <video>, YT.Player, or WebRTC call!)
  const enterMiniPlayer = useCallback(() => {
    if (document.fullscreenElement || verticalFsRef.current) {
      void exitAnyFullscreen();
    }
    if (!mediaSrc && !callState.joined) {
      leaveWatch();
      void navigate({ to: '/' });
      return;
    }
    void navigate({ to: '/' });
  }, [mediaSrc, callState.joined, exitAnyFullscreen, leaveWatch, navigate]);

  const handleLeaveRoom = useCallback(() => {
    setMenuOpen(false);
    if (document.fullscreenElement || verticalFsRef.current) {
      void exitAnyFullscreen();
    }
    leaveWatch();
    void navigate({ to: '/' });
  }, [exitAnyFullscreen, leaveWatch, navigate]);

  const startExplicitDownload = useCallback(() => {
    if (!mediaSrc || isYouTube || isP2p) {
      toast.info('Offline download works for library and direct videos');
      return;
    }
    const mNow = roomStateRef.current?.media;
    const title = tidyTitle(mNow?.title || roomStateRef.current?.movie || '') || 'Film';
    saverRef.current?.promoteFull();
    void saverRef.current?.start(
      mediaSrc,
      { movie: roomStateRef.current?.movie || mediaSrc, title, duration },
      { forceFull: true, size: mNow?.size, etag: mNow?.version, type: mNow?.type },
    );
    toast.success(`Downloading "${title}" for offline watching`);
  }, [mediaSrc, isYouTube, isP2p, duration]);

  const startLocalP2pBlob = useCallback((blob: Blob, title: string) => {
    const vid = videoRef.current;
    if (!vid) return;
    const peersNow = Math.max(0, (roomStateRef.current?.users.length ?? 1) - 1);
    if (peersNow >= 4) {
      toast.warning(`Sharing to ${peersNow} peers directly from your device may strain upload bandwidth.`);
    }
    if (p2pBlobUrlRef.current) URL.revokeObjectURL(p2pBlobUrlRef.current);
    const blobUrl = URL.createObjectURL(blob);
    p2pBlobUrlRef.current = blobUrl;
    setP2pLocalSrc(blobUrl);
    loadedSrcRef.current = blobUrl;
    setVideoError('');
    setPrepStatus(null);
    vid.srcObject = null;
    vid.src = blobUrl;
    const cleanTitle = title.replace(/\.[^.]+$/, '').slice(0, 120) || 'Local video';
    const onReady = () => {
      vid.removeEventListener('canplay', onReady);
      void vid.play().then(() => {
        const ok = p2pRef.current?.startHosting(vid, cleanTitle, vid.duration);
        if (ok) toast.success(`Sharing "${cleanTitle}" peer-to-peer`);
      }).catch(() => toast.error('Tap play to start P2P sharing'));
    };
    vid.addEventListener('canplay', onReady);
    vid.load();
  }, []);

  const startLocalP2pFile = useCallback((file: File) => {
    startLocalP2pBlob(file, file.name);
  }, [startLocalP2pBlob]);

  const startSavedP2p = useCallback(async (entry: SavedFilmEntry) => {
    setSavedPickerOpen(false);
    const blob = await readSavedFilmBlob(entry);
    if (!blob) {
      toast.error('That saved download isn’t complete yet (needs 100% downloaded to stream P2P).');
      return;
    }
    startLocalP2pBlob(blob, entry.title);
  }, [startLocalP2pBlob]);

  const openSavedPicker = useCallback(async () => {
    const list = await listSavedFilms().catch(() => []);
    setSavedFilms(list);
    setSavedPickerOpen(true);
  }, []);

  const selectMovie = (m: MovieItem) => {
    setLibOpen(false);
    setEndedPrompt(false);
    if (m.path.startsWith('drive:')) {
      send({ type: 'link', url: `https://drive.google.com/file/d/${m.path.slice(6)}/view` });
    } else if (m.path.startsWith('yt:')) {
      send({ type: 'link', url: `https://www.youtube.com/watch?v=${m.path.slice(3)}` });
    } else if (m.path.startsWith('url:')) {
      send({ type: 'link', url: m.link || m.path.slice(4), title: tidyTitle(m.name) });
    } else {
      send({ type: 'select', movie: m.path, play: true });
    }
  };

  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const u = linkUrl.trim();
    if (!u) return;
    send({
      type: 'link',
      url: u,
      ...(linkTitle.trim() ? { title: linkTitle.trim() } : {}),
      ...(linkHeaders.trim() ? { headers: linkHeaders.trim() } : {}),
    });
    keepPastedRef.current(u, linkTitle.trim() || undefined);
    setLinkUrl('');
    setLinkTitle('');
    setLinkHeaders('');
    setLinkOpen(false);
  };

  const sendChat = (e?: React.FormEvent) => {
    e?.preventDefault();
    const t = chatText.trim();
    if (!t) return;
    send({ type: 'chat', text: t });
    setChatText('');
    if (chatInputRef.current) chatInputRef.current.style.height = '36px';
  };

  const sendReact = useCallback((emoji: string) => {
    if (!solo) send({ type: 'react', emoji });
  }, [send, solo]);

  // The system picture-in-picture window (floats over other apps). Separate
  // from the in-app mini player, which swipe-down, Back and ⌄ open.
  useEffect(() => {
    const v = videoRef.current as (HTMLVideoElement & {
      webkitPresentationMode?: string;
    }) | null;
    if (!v) return;
    const on = () => setOsPip(true);
    const off = () => setOsPip(false);
    const onWebkit = () => setOsPip(v.webkitPresentationMode === 'picture-in-picture');
    v.addEventListener('enterpictureinpicture', on);
    v.addEventListener('leavepictureinpicture', off);
    v.addEventListener('webkitpresentationmodechanged', onWebkit);
    return () => {
      v.removeEventListener('enterpictureinpicture', on);
      v.removeEventListener('leavepictureinpicture', off);
      v.removeEventListener('webkitpresentationmodechanged', onWebkit);
    };
  }, [needsName]);

  const toggleOsPip = useCallback(async () => {
    const v = videoRef.current as (HTMLVideoElement & {
      webkitPresentationMode?: string;
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
    }) | null;
    if (docPipWinRef.current && !docPipWinRef.current.closed) {
      docPipWinRef.current.close();
      return;
    }
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => {});
      return;
    }
    if (v?.webkitPresentationMode === 'picture-in-picture' && v.webkitSetPresentationMode) {
      v.webkitSetPresentationMode('inline');
      return;
    }

    if (isYouTubeRef.current) {
      const docPip = (window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
        };
      }).documentPictureInPicture;
      const ytId = (() => {
        const m = roomStateRef.current?.media;
        if (m?.kind === 'youtube' && m.videoId) return m.videoId;
        const p = roomStateRef.current?.movie || '';
        return p.startsWith('yt:') ? p.slice(3) : '';
      })();

      if (docPip && ytId) {
        try {
          const pipWin = await docPip.requestWindow({ width: 480, height: 270 });
          docPipWinRef.current = pipWin;
          pipWin.document.title = document.title || 'Sang';
          pipWin.document.body.style.cssText = 'margin:0;background:#000;width:100vw;height:100vh;overflow:hidden;';
          const cur = Math.max(0, Math.floor(getActiveTime()));
          const running = Boolean(roomStateRef.current?.playing);
          const iframe = pipWin.document.createElement('iframe');
          iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?autoplay=${running ? 1 : 0}&start=${cur}&controls=1&rel=0&playsinline=1&enablejsapi=1`;
          iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
          iframe.allowFullscreen = true;
          iframe.style.cssText = 'border:0;width:100%;height:100%;display:block;';
          pipWin.document.body.appendChild(iframe);

          ytRef.current?.setVolume(volume, true);
          setOsPip(true);

          pipWin.addEventListener('pagehide', () => {
            docPipWinRef.current = null;
            setOsPip(false);
            ytRef.current?.setVolume(volume, muted);
          });
          return;
        } catch {
          // Fall through to fullscreen + Home swipe fallback
        }
      }

      toast.info('Picture-in-picture isn’t supported for YouTube in this browser');
      return;
    }

    if (!v) {
      toast.info('Picture-in-picture isn’t available for this video');
      return;
    }
    if (v.readyState < 1) {
      toast.info('Wait for the video to start, then try again');
      return;
    }
    if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
      try {
        await v.requestPictureInPicture();
        return;
      } catch {
        toast.error('This browser didn’t allow picture-in-picture');
        return;
      }
    }
    if (v.webkitSupportsPresentationMode?.('picture-in-picture') && v.webkitSetPresentationMode) {
      try {
        v.webkitSetPresentationMode('picture-in-picture');
        return;
      } catch {
        toast.error('This browser didn’t allow picture-in-picture');
        return;
      }
    }
    toast.info('This browser doesn’t support picture-in-picture from a button (try fullscreen + Home on Android)');
  }, [getActiveTime, volume, muted]);

  // Media Session: the title and the play/pause/seek buttons on Android's media
  // notification, the lock screen and the system picture-in-picture window. The
  // old app had these and the rebuild lost them. Each action goes to the room,
  // like the on-screen buttons.
  const mediaActionsRef = useRef({ togglePlay, seekTo, getActiveTime, toggleOsPip });
  mediaActionsRef.current = { togglePlay, seekTo, getActiveTime, toggleOsPip };
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const a = () => mediaActionsRef.current;
    const set = (action: string, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action as MediaSessionAction, handler);
      } catch {
        /* this browser doesn't know that action */
      }
    };
    set('play', () => {
      if (!roomStateRef.current?.playing || localPauseRef.current) a().togglePlay();
    });
    set('pause', () => {
      if (roomStateRef.current?.playing && !localPauseRef.current) a().togglePlay();
    });
    set('seekbackward', (d) => a().seekTo(Math.max(0, a().getActiveTime() - (d.seekOffset || 10))));
    set('seekforward', (d) => a().seekTo(a().getActiveTime() + (d.seekOffset || 10)));
    set('seekto', (d) => {
      if (typeof d.seekTime === 'number') a().seekTo(d.seekTime);
    });
    // Chrome asks this when the person leaves the tab while the film plays.
    set('enterpictureinpicture', () => {
      if (!document.pictureInPictureElement) void a().toggleOsPip();
    });
    return () => {
      for (const k of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'enterpictureinpicture']) set(k, null);
    };
  }, []);

  const mediaTitle = tidyTitle(roomState?.media?.title || roomState?.movie || '');
  const mediaIsYouTube = isYouTube;
  const mediaThumb = roomState?.media?.thumb || '';
  const mediaPlaying = Boolean(roomState?.playing);
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = mediaTitle
        ? new MediaMetadata({
            title: mediaTitle,
            artist: mediaIsYouTube ? 'YouTube · Sang' : 'Sang',
            artwork: mediaThumb ? [{ src: mediaThumb, sizes: '320x180', type: 'image/jpeg' }] : [],
          })
        : null;
      ms.playbackState = mediaTitle ? (mediaPlaying ? 'playing' : 'paused') : 'none';
    } catch {
      /* older browsers */
    }
  }, [mediaTitle, mediaIsYouTube, mediaThumb, mediaPlaying]);

  useEffect(() => {
    return () => {
      if (docPipWinRef.current && !docPipWinRef.current.closed) {
        docPipWinRef.current.close();
      }
    };
  }, []);

  // Keyboard shortcuts (only when expanded — never hijack keys while minimized on Home!)
  useEffect(() => {
    if (minimized) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape' && verticalFsRef.current) {
        e.preventDefault();
        void exitAnyFullscreen();
      } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setKeysOpen((v) => !v);
      } else if (e.key === '/') {
        e.preventDefault();
        setLibOpen(true);
      } else if (e.key === 'k' || e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'j') {
        seekTo(currentTime - 10);
      } else if (e.key === 'l') {
        seekTo(currentTime + 10);
      } else if (e.key === 'ArrowLeft') {
        seekTo(currentTime - 5);
      } else if (e.key === 'ArrowRight') {
        seekTo(currentTime + 5);
      } else if (e.key === '<') {
        const idx = SPEEDS.indexOf((roomStateRef.current?.rate as (typeof SPEEDS)[number]) || 1);
        if (idx > 0) send({ type: 'rate', rate: SPEEDS[idx - 1] });
      } else if (e.key === '>') {
        const idx = SPEEDS.indexOf((roomStateRef.current?.rate as (typeof SPEEDS)[number]) || 1);
        if (idx >= 0 && idx < SPEEDS.length - 1) send({ type: 'rate', rate: SPEEDS[idx + 1] });
      } else if (e.key === 'c') {
        if (isYouTubeRef.current) {
          setYtCaptionLang((cur) => (cur ? null : ytCaptionTracks[0]?.languageCode || 'en'));
        } else if (subtitleTracks.length) {
          setActiveCaption((v) => (v < 0 ? 0 : -1));
        }
      } else if (e.key === 'm') {
        setMuted((v) => !v);
      } else if (e.key === 'f') {
        void toggleFullscreen();
      } else if (e.key === 't') {
        setPref('cinema', !prefs.cinema);
      } else if (e.key === 'i') {
        enterMiniPlayer();
      } else if (e.key === 'p') {
        void toggleOsPip();
      } else if (e.key === 'C' && e.shiftKey) {
        setChatOpen((v) => !v);
      } else if (e.key === 'r') {
        if (chatOpen) setChatEmojiOpen((v) => !v);
        else setScreenEmojiOpen((v) => !v);
      } else if (e.shiftKey && e.code.startsWith('Digit')) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx < emojiRow.length) sendReact(emojiRow[idx]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [minimized, exitAnyFullscreen, togglePlay, seekTo, currentTime, prefs.cinema, setPref, enterMiniPlayer, toggleOsPip, toggleFullscreen, chatOpen, emojiRow, sendReact, send, subtitleTracks.length]);

  // Up Next queue helpers
  // What's playing, as something to save to a playlist (not the PC's own files or a P2P film).
  const nowPlaying = (() => {
    const key = roomState?.movie || '';
    const src = roomState?.media?.url || roomState?.media?.src;
    return itemFromKey(key.startsWith('link:') && src && /^https?:/.test(src) ? `url:${src}` : key, tidyTitle(roomState?.media?.title || '') || undefined);
  })();
  const isPlayingLibraryItem = Boolean(roomState?.movie && queue.some((m) => m.path === roomState.movie));
  const currentIdx = useMemo(() => queue.findIndex((m) => m.path === roomState?.movie), [queue, roomState?.movie]);
  const upNext = currentIdx >= 0 && currentIdx + 1 < queue.length ? queue[currentIdx + 1]! : null;
  useEffect(() => { hasUpNextRef.current = Boolean(upNext); }, [upNext]);

  const reorderLibraryQueue = useCallback((from: number, to: number) => {
    if (from === to) return;
    setQueue((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const startQueueDrag = (tier: 'synced' | 'library', idx: number, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    queueDragRef.current = { tier, pointerId: e.pointerId, from: idx, over: idx };
    setQueueDrag({ tier, from: idx, over: idx });
  };

  const moveQueueDrag = (e: React.PointerEvent) => {
    const d = queueDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const rows = document.querySelectorAll<HTMLElement>(`[data-queue-row^="${d.tier}:"]`);
    let targetIdx = d.over;
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const parsed = Number(row.dataset.queueRow?.split(':')[1]);
        if (Number.isFinite(parsed)) targetIdx = parsed;
        break;
      }
    }
    if (targetIdx !== d.over) {
      d.over = targetIdx;
      setQueueDrag({ tier: d.tier, from: d.from, over: targetIdx });
    }
  };

  const endQueueDrag = (e: React.PointerEvent) => {
    const d = queueDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    queueDragRef.current = null;
    setQueueDrag(null);
    if (d.from !== d.over) {
      if (d.tier === 'synced') send({ type: 'queue-move', from: d.from, to: d.over });
      else reorderLibraryQueue(d.from, d.over);
    }
  };

  // Local-only hover scrub preview ($0 server cost — ONLY buffered/saved frames)
  const handleSeekHover = (clientX: number, rect: DOMRect) => {
    if (!duration) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const sec = frac * duration;
    const vid = videoRef.current;
    let buffered = saveStatus?.state === 'saved';
    if (!buffered && vid?.buffered?.length) {
      for (let i = 0; i < vid.buffered.length; i++) {
        if (sec >= vid.buffered.start(i) && sec <= vid.buffered.end(i)) {
          buffered = true;
          break;
        }
      }
    }
    setSeekTip({
      x: Math.max(44, Math.min(rect.width - 44, frac * rect.width)),
      sec,
      hasFrame: Boolean(buffered && vid?.currentSrc && !isYouTube),
    });
    if (buffered && vid?.currentSrc && !isYouTube && Math.abs(sec - lastThumbAtRef.current) > 1.5) {
      lastThumbAtRef.current = sec;
      if (!thumbVidRef.current || thumbVidRef.current.src !== vid.currentSrc) {
        const tv = document.createElement('video');
        tv.muted = true;
        tv.preload = 'metadata';
        tv.crossOrigin = 'anonymous';
        tv.src = vid.currentSrc;
        thumbVidRef.current = tv;
      }
      const tv = thumbVidRef.current;
      tv.onseeked = () => {
        const c = thumbCanvasRef.current;
        if (!c) return;
        const ctx = c.getContext('2d');
        if (ctx && tv.videoWidth) ctx.drawImage(tv, 0, 0, c.width, c.height);
      };
      try { tv.currentTime = sec; } catch {}
    }
  };

  // Draggable & Attachable Full On-Screen Emoji Bar (ONLY when Chat is CLOSED in fullscreen/desktop!)
  // Only the handle drags: mouse drags straight away, touch after a short hold.
  const dragRailStart = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const rail = e.currentTarget.closest<HTMLElement>('.sang-emoji-rail');
    if (!rail) return;
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    const rect = rail.getBoundingClientRect();
    const pRect = playerRef.current?.getBoundingClientRect();
    const d = {
      sx: e.clientX,
      sy: e.clientY,
      ox: rect.left - (pRect?.left || 0),
      oy: rect.top - (pRect?.top || 0),
      moved: false,
      armed: e.pointerType === 'mouse',
      timer: null as number | null,
    };
    if (!d.armed) {
      d.timer = window.setTimeout(() => {
        d.timer = null;
        if (railDragRef.current !== d) return;
        d.armed = true;
        setRailLifted(true);
        try { navigator.vibrate?.(8); } catch {}
      }, RAIL_HOLD_MS);
    }
    railDragRef.current = d;
  };
  const dragRailMove = (e: React.PointerEvent) => {
    const d = railDragRef.current;
    const pRect = playerRef.current?.getBoundingClientRect();
    if (!d || !pRect) return;
    const far = Math.abs(e.clientX - d.sx) > 6 || Math.abs(e.clientY - d.sy) > 6;
    if (!d.armed) {
      // Finger moved before the hold finished: not a drag.
      if (far) {
        if (d.timer) window.clearTimeout(d.timer);
        railDragRef.current = null;
      }
      return;
    }
    if (far && !d.moved) {
      d.moved = true;
      setRailLifted(true);
    }
    if (!d.moved) return;
    const nx = Math.max(8, Math.min(pRect.width - 56, d.ox + (e.clientX - d.sx)));
    const ny = Math.max(8, Math.min(pRect.height - 56, d.oy + (e.clientY - d.sy)));
    setRailPos({ side: 'float', x: nx, y: ny });
    if (nx < 52) setSnapPreview('left');
    else if (nx > pRect.width - 108) setSnapPreview('right');
    else if (ny > pRect.height - 96) setSnapPreview('bottom');
    else setSnapPreview(null);
  };
  const dragRailEnd = () => {
    const d = railDragRef.current;
    railDragRef.current = null;
    if (d?.timer) window.clearTimeout(d.timer);
    setRailLifted(false);
    const preview = snapPreview;
    setSnapPreview(null);
    const pRect = playerRef.current?.getBoundingClientRect();
    if (!d || !d.moved || !pRect) return;
    let next: RailPos = railPos;
    if (preview === 'left' || railPos.x < 52) next = { side: 'left', x: 12, y: railPos.y };
    else if (preview === 'right' || railPos.x > pRect.width - 108) next = { side: 'right', x: 12, y: railPos.y };
    else if (preview === 'bottom' || railPos.y > pRect.height - 96) next = { side: 'bottom', x: railPos.x, y: 12 };
    setRailPos(next);
    localStorage.setItem('sang-rail-pos', JSON.stringify(next));
  };

  // Minimized PiP drag & tap-to-expand handlers (zero-cut continuous DOM element!)
  const pipWidth = typeof window !== 'undefined' && window.innerWidth < 640
    ? Math.min(248, Math.round(window.innerWidth * 0.62))
    : 300;

  const onPipPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-pip-btn]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pipDragRef.current = { sx: e.clientX, sy: e.clientY, ox: pipPos.x, oy: pipPos.y, moved: false };
  };

  const onPipPointerMove = (e: React.PointerEvent) => {
    const d = pipDragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) d.moved = true;
    if (!d.moved) return;
    const boxH = Math.round((pipWidth * 9) / 16);
    const bottomPad = window.innerWidth < 768 ? 72 : 12;
    setPipPos({
      x: Math.max(10, Math.min(window.innerWidth - pipWidth - 10, d.ox + dx)),
      y: Math.max(60, Math.min(window.innerHeight - boxH - bottomPad, d.oy + dy)),
    });
  };

  const onPipPointerUp = (e: React.PointerEvent) => {
    const d = pipDragRef.current;
    pipDragRef.current = null;
    if (!d) return;
    if (d.moved) {
      const boxH = Math.round((pipWidth * 9) / 16);
      const bottomPad = window.innerWidth < 768 ? 72 : 12;
      const snapX = pipPos.x + pipWidth / 2 < window.innerWidth / 2 ? 12 : Math.max(12, window.innerWidth - pipWidth - 12);
      const snapY = Math.max(60, Math.min(window.innerHeight - boxH - bottomPad, pipPos.y));
      setPipPos({ x: snapX, y: snapY });
    } else if (!(e.target as HTMLElement).closest('[data-pip-btn]')) {
      void navigate(openRoute);
    }
  };

  // Swipe-down from the video title + room & buttons area -> enters Vertical Fullscreen (like YouTube Android!)
  const onInfoPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || isFullscreen || verticalFs) return;
    infoSwipeRef.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
  };
  const onInfoPointerMove = (e: React.PointerEvent) => {
    const sw = infoSwipeRef.current;
    if (!sw || sw.id !== e.pointerId) return;
    const dx = e.clientX - sw.x0;
    const dy = e.clientY - sw.y0;
    if (dy > 56 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      infoSwipeRef.current = null;
      void enterVerticalFullscreen();
    }
  };
  const onInfoPointerUp = (e: React.PointerEvent) => {
    if (infoSwipeRef.current?.id === e.pointerId) infoSwipeRef.current = null;
  };

  // Full YouTube Touch + Mouse Gesture Engine (swipe up -> FS, swipe down -> exit FS / Mini Player, pinch zoom & pan, horizontal scrub, 2x hold, double-tap ±5s)
  const onPlayerPointerDown = (e: React.PointerEvent) => {
    lastPointerTypeRef.current = e.pointerType;
    if (e.pointerType !== 'mouse') lastTouchAtRef.current = Date.now();
    if (minimized) {
      onPipPointerDown(e);
      return;
    }
    if (screenLocked) {
      if (!(e.target as HTMLElement).closest('[data-unlock-btn]')) {
        setUnlockHint(true);
        window.setTimeout(() => setUnlockHint(false), 2400);
      }
      return;
    }
    if ((e.target as HTMLElement).closest('button, input, a, .sang-emoji-rail, [data-call-bubble], [data-call-bubble-menu]')) return;

    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      const holdEl = e.currentTarget as HTMLElement;
      const holdPointer = e.pointerId;
      clearTimeout(mouseHoldRef.current || 0);
      mouseHoldRef.current = window.setTimeout(() => {
        // Capture once the hold starts, so letting go outside the player still ends it
        // (and no hold starts if the button was already let go somewhere else).
        try { holdEl.setPointerCapture(holdPointer); } catch { /* ignore */ }
        if (!holdEl.hasPointerCapture(holdPointer)) return;
        if (roomStateRef.current?.movie && roomStateRef.current?.playing) {
          mouseBoostingRef.current = true;
          setHolding2x(true);
          swallowClickRef.current = true;
          send({ type: 'boost', on: true });
        }
      }, 420);
      return;
    }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointersRef.current.values()];
    if (pts.length === 2) {
      if (gestureRef.current?.holdTimer) clearTimeout(gestureRef.current.holdTimer);
      const d0 = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      gestureRef.current = {
        kind: 'pinch',
        x0: (pts[0]!.x + pts[1]!.x) / 2,
        y0: (pts[0]!.y + pts[1]!.y) / 2,
        t0: performance.now(),
        time0: getActiveTime(),
        d0: Math.max(10, d0),
        scale0: videoScaleRef.current,
        panX0: videoPanRef.current.x,
        panY0: videoPanRef.current.y,
      };
    } else if (pts.length === 1) {
      const g: NonNullable<typeof gestureRef.current> = {
        kind: 'maybe',
        x0: e.clientX,
        y0: e.clientY,
        t0: performance.now(),
        time0: getActiveTime(),
        panX0: videoPanRef.current.x,
        panY0: videoPanRef.current.y,
      };
      g.holdTimer = window.setTimeout(() => {
        if (gestureRef.current === g && g.kind === 'maybe' && pointersRef.current.size === 1 && roomStateRef.current?.playing) {
          g.kind = 'hold';
          setHolding2x(true);
          send({ type: 'boost', on: true });
          navigator.vibrate?.(15);
        }
      }, 420);
      gestureRef.current = g;
    }
  };

  const onPlayerPointerMove = (e: React.PointerEvent) => {
    if (minimized) {
      onPipPointerMove(e);
      return;
    }
    if (screenLocked) return;
    // Only real mouse movement wakes controls (NEVER synthetic touch mousemove!)
    if (e.pointerType === 'mouse') {
      if (Math.abs(e.movementX) > 0 || Math.abs(e.movementY) > 0) {
        wakeControls();
      }
      return;
    }
    if (!pointersRef.current.has(e.pointerId) || !gestureRef.current) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;

    if (g.kind === 'pinch' && pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const d = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      const nextScale = Math.max(1, Math.min(2.5, (g.scale0 || 1) * (d / (g.d0 || 1))));
      const cx = (pts[0]!.x + pts[1]!.x) / 2;
      const cy = (pts[0]!.y + pts[1]!.y) / 2;
      setVideoScale(nextScale);
      if (nextScale <= 1.04) {
        setVideoPan({ x: 0, y: 0 });
        setFillMode(false);
        setGesturePill('Fit');
      } else {
        setVideoPan({
          x: Math.max(-180, Math.min(180, (g.panX0 || 0) + (cx - g.x0))),
          y: Math.max(-120, Math.min(120, (g.panY0 || 0) + (cy - g.y0))),
        });
        setGesturePill(`Zoom ${nextScale.toFixed(1)}×`);
      }
      return;
    }

    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (g.kind === 'maybe' && Math.hypot(dx, dy) > 16) {
      if (g.holdTimer) clearTimeout(g.holdTimer);
      if (videoScaleRef.current > 1.05) {
        g.kind = 'pan';
      } else if (Math.abs(dx) > Math.abs(dy) && duration > 0) {
        g.kind = 'scrub';
      } else {
        g.kind = 'swipe';
      }
    }

    if (g.kind === 'pan') {
      setVideoPan({
        x: Math.max(-220, Math.min(220, (g.panX0 || 0) + dx)),
        y: Math.max(-150, Math.min(150, (g.panY0 || 0) + dy)),
      });
    } else if (g.kind === 'swipe' && dy > 0 && !document.fullscreenElement && !verticalFsRef.current) {
      setPullY(Math.min(dy, 220));
    } else if (g.kind === 'scrub') {
      const span = Math.min(duration, 180);
      const w = playerRef.current?.clientWidth || 360;
      const to = Math.max(0, Math.min(duration, g.time0 + (dx / w) * span));
      g.to = to;
      const delta = to - g.time0;
      setGesturePill(`${formatClock(to)} · ${delta < 0 ? '−' : '+'}${formatClock(Math.abs(delta))}`);
    }
  };

  // Ends a mouse press-and-hold; true when it had turned into a 2× hold.
  const endMouseHold = () => {
    clearTimeout(mouseHoldRef.current || 0);
    mouseHoldRef.current = null;
    if (!mouseBoostingRef.current) return false;
    mouseBoostingRef.current = false;
    swallowClickRef.current = false;
    setHolding2x(false);
    send({ type: 'boost', on: false });
    return true;
  };

  const onPlayerPointerUp = (e: React.PointerEvent) => {
    if (minimized) {
      onPipPointerUp(e);
      return;
    }
    if (screenLocked) {
      if (e.pointerType === 'mouse') endMouseHold();
      return;
    }

    if (e.pointerType === 'mouse') {
      if (endMouseHold()) return;
      if (swallowClickRef.current) {
        swallowClickRef.current = false;
        return;
      }
      if ((e.target as HTMLElement).closest('button, input, a, .sang-emoji-rail, [data-call-bubble], [data-call-bubble-menu]')) return;
      togglePlay();
      wakeControls();
      return;
    }

    if (!pointersRef.current.delete(e.pointerId)) return;
    const g = gestureRef.current;
    if (!g) return;
    if (g.holdTimer) clearTimeout(g.holdTimer);

    if (g.kind === 'pinch') {
      if (pointersRef.current.size === 0) {
        gestureRef.current = null;
        if (videoScaleRef.current <= 1.08) {
          setVideoScale(1);
          setVideoPan({ x: 0, y: 0 });
        }
        window.setTimeout(() => setGesturePill(''), 700);
      }
      return;
    }

    gestureRef.current = null;
    setPullY(0);

    if (g.kind === 'hold') {
      setHolding2x(false);
      send({ type: 'boost', on: false });
      return;
    }
    if (g.kind === 'pan') return;
    if (g.kind === 'scrub') {
      setGesturePill('');
      if (g.to !== undefined) seekTo(g.to);
      return;
    }
    if (g.kind === 'swipe') {
      const dy = e.clientY - g.y0;
      const full = Boolean(document.fullscreenElement || verticalFsRef.current);
      if (dy < -55 && !full) void toggleFullscreen();
      else if (Math.abs(dy) > 55 && verticalFsRef.current) {
        void exitAnyFullscreen();
      } else if (dy > 55 && full) {
        void exitAnyFullscreen();
      } else if (dy > 80 && !full && Date.now() - lastFsExitAtRef.current > 450) {
        enterMiniPlayer();
      }
      return;
    }

    // Tap / double-tap ±5s on touch (symmetric 38% left/right zones; supports rapid streak +5s/+10s/+15s; explicit boolean avoids <1s flash!)
    if ((e.target as HTMLElement).closest('button, input, a, .sang-emoji-rail, [data-call-bubble], [data-call-bubble-menu]')) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const now = Date.now();
    const wantShow = !controlsShownRef.current;
    if (relX < 0.38 || relX > 0.62) {
      const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right';
      const isChain = Boolean(lastTapRef.current && lastTapRef.current.side === side && now - lastTapRef.current.time < 380);
      if (isChain) {
        if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
        const streak = (lastTapRef.current?.streak ?? 0) + 1;
        lastTapRef.current = { time: now, side, streak };
        const delta = side === 'left' ? -5 : 5;
        seekTo(getActiveTime() + delta);
        setRipple({ side, sec: streak * 5 });
        if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
        rippleTimerRef.current = window.setTimeout(() => {
          setRipple(null);
          lastTapRef.current = null;
        }, 700);
        return;
      }
      lastTapRef.current = { time: now, side, streak: 0 };
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      tapTimerRef.current = window.setTimeout(() => {
        if (!wantShow && !roomStateRef.current?.running) return;
        setControlsShown(wantShow);
        if (wantShow) scheduleHide();
      }, 220);
      return;
    }
    if (!wantShow && !roomStateRef.current?.running) return;
    setControlsShown(wantShow);
    if (wantShow) scheduleHide();
  };

  // Share with visible "✓ Copied" flip + selectable fallback dialog
  const shareUrl = typeof window !== 'undefined' ? `${location.origin}/r/${encodeURIComponent(roomId)}` : '';
  const shareRoom = async () => {
    // Its link opens a private room for nobody else: offer the choice instead.
    if (roomMeta?.visibility === 'private') {
      setMenuOpen(false);
      setLevelOpen(true);
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({ title: roomMeta?.name || 'Sang room', url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      toast.success('Room link copied');
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setShareFallback(true);
    }
  };

  const handleDeleteRoom = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await api.deleteRoom(roomId);
      await qc.invalidateQueries({ queryKey: ['rooms'] });
      toast.success('Room deleted');
      leaveWatch();
      void navigate({ to: '/' });
    } catch (e) {
      toast.error((e as Error).message);
    }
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

  if (needsName) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = nameInput.trim();
            if (!n) return;
            localStorage.setItem('wp-name', n);
            setLocalName(n);
          }}
          className="w-full max-w-[360px] rounded-xl border border-border bg-card p-6 shadow-xl space-y-4"
        >
          <h1 className="text-lg font-semibold">What should we call you?</h1>
          <Input
            placeholder="Your name"
            maxLength={24}
            required
            autoFocus
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
          />
          <Button type="submit" className="w-full">
            Join
          </Button>
        </form>
      </div>
    );
  }

  const roomName = solo ? 'Solo' : roomMeta?.name || roomId;
  const watchTitle = tidyTitle(roomState?.media?.title || roomState?.movie || '') || 'Nothing playing';
  const peopleCount = roomState?.users.length ?? 0;
  const emptyLibraryText = roomMeta?.mine === false && !(moviesData?.movies || []).length
    ? 'Nothing to pick from here. Whoever made the room can share a playlist with it.'
    : 'No videos here yet.';
  const peopleNames = (roomState?.users || []).map((u) => (u.id === myId ? 'You' : u.name)).join(', ');
  const activeCallPeers = (roomState?.users || []).filter((u) => u.call).length;
  const talkingNames = callState.focus
    ? [...callState.remote.entries()]
        .filter(([, p]) => p.speaking)
        .map(([uid]) => roomState?.users.find((u) => u.id === uid)?.name || 'Someone')
        .join(', ')
    : '';

  const filteredMovies = queue.filter(
    (m) => !libQuery.trim() || `${m.name} ${m.path}`.toLowerCase().includes(libQuery.trim().toLowerCase()),
  );
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isAtEnd = duration > 0 && currentTime >= duration - 0.2;
  const showCenterPlay = Boolean(mediaSrc && !roomState?.playing && !needsTap);
  const inAnyFullscreen = isFullscreen || verticalFs || isLandscapePhone;
  const isVerticalSmall = !inAnyFullscreen && !isDesktop;
  const sideChatVisible = chatOpen && !verticalFs;

  // Beside the video on a touch screen, a keyboard that isn't floating covers half of both.
  const keyboardHelpFits = sideChatVisible && !minimized && panelTab === 'chat' && inAnyFullscreen
    && window.matchMedia('(pointer: coarse) and (orientation: landscape)').matches;

  // On-screen movable/attachable emoji bar NEVER shows in vertical portrait mode OR when side chat is open!
  const showOnScreenEmojiBar = Boolean(!solo && screenEmojiOpen && !isVerticalSmall && !sideChatVisible);
  const showVideoEmojiBtn = Boolean(!solo && !isVerticalSmall && !sideChatVisible);
  // Plain value, not useMemo: hooks can't follow the `needsName` early return above.
  const allRailEmojis = railEmojis(prefs);
  // Same backing docked or floating; even "Subtle" stays readable over a bright film.
  const railOpacityCls =
    prefs.emojiBarOpacity === 'solid'
      ? 'bg-[#181818]/95'
      : prefs.emojiBarOpacity === 'subtle'
        ? 'bg-black/55 opacity-90 hover:opacity-100 focus-within:opacity-100'
        : 'bg-black/72';
  const railBtnSizeCls =
    prefs.emojiBarSize === 'sm'
      ? 'h-8 w-8 text-lg'
      : prefs.emojiBarSize === 'lg'
        ? 'h-11 w-11 text-2xl'
        : 'h-9 w-9 text-xl';
  const syncedQueue = roomState?.queue || [];
  syncedQueueLenRef.current = syncedQueue.length;
  const nextQueuedItem = syncedQueue[0] || null;
  const handleTogglePin = async () => {
    const nextPinned = !(roomMeta?.pinned ?? true);
    try {
      await api.pinRoom(roomId, nextPinned);
      await qc.invalidateQueries({ queryKey: ['room', roomId] });
      await qc.invalidateQueries({ queryKey: ['rooms'] });
      toast.success(nextPinned ? 'Room pinned on Home' : 'Watch will auto-clear when empty');
    } catch {
      toast.error('Could not update room pin');
    }
  };

  return (
    <div
      ref={rootRef}
      className={`sang-watch-root ${minimized ? 'is-minimized' : ''} ${prefs.cinema ? 'cinema' : ''} ${!controlsShown ? 'is-idle' : ''}`}
    >
      {/* Desktop Watch Topbar — hidden when minimized to PiP */}
      {!minimized && (
      <header className="sang-watch-topbar sticky top-0 z-30 flex h-14 items-center justify-between gap-4 bg-background px-4 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => setGuideOpen((v) => !v)} className="sang-icon-btn" aria-label="Menu">
            <Menu className="h-5 w-5" />
          </button>
          <Link to="/" className="flex items-center gap-1.5 rounded-lg px-1 py-1 no-underline" aria-label="Sang home">
            <img src="/icons/icon.svg" alt="" width={28} height={28} className="rounded-[7px]" />
            <span className="text-[20px] font-semibold tracking-[-0.5px]">Sang</span>
          </Link>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setLibQuery(topSearch);
            setLibTab('library');
            setLibOpen(true);
          }}
          className="hidden sm:flex flex-initial w-full max-w-[600px] items-center mx-auto min-w-0"
        >
          <input
            type="search"
            value={topSearch}
            onChange={(e) => setTopSearch(e.target.value)}
            placeholder="Search the library"
            aria-label="Search the library"
            className="h-10 min-w-0 flex-1 rounded-l-full border border-r-0 border-[var(--input-line)] bg-[var(--input)] px-4 text-[15px] text-foreground placeholder:text-muted-foreground outline-none focus:border-[var(--link)]"
          />
          <button
            type="submit"
            aria-label="Search"
            className="grid h-10 w-14 shrink-0 place-items-center rounded-r-full border border-[var(--input-line)] bg-[var(--chip)] hover:bg-[var(--chip-hover)] cursor-pointer"
          >
            <Search className="h-4 w-4" />
          </button>
        </form>

        <div className="relative flex items-center gap-2 shrink-0">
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
                  <Link to="/admin" onClick={() => setAccountOpen(false)} className="flex items-center gap-3 px-3.5 py-2 text-sm hover:bg-[var(--hover)]">
                    <Shield className="h-4 w-4" /> Admin console
                  </Link>
                )}
                <Link to="/settings" onClick={() => setAccountOpen(false)} className="flex items-center gap-3 px-3.5 py-2 text-sm hover:bg-[var(--hover)]">
                  <Settings className="h-4 w-4" /> Settings
                </Link>
                <button type="button" onClick={handleLogout} className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-[var(--hover)] cursor-pointer">
                  <LogOut className="h-4 w-4" /> Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </header>
      )}

      {/* Slide-over Watch Guide Drawer */}
      {!minimized && guideOpen && (
        <>
          <div className="fixed inset-0 z-35 bg-[var(--overlay-scrim)]" onClick={() => setGuideOpen(false)} />
          <nav className="fixed left-0 top-0 bottom-0 z-40 w-60 overflow-y-auto bg-popover p-3 shadow-[var(--shadow)]">
            <div className="mb-2 flex h-11 items-center gap-2 px-1">
              <button type="button" onClick={() => setGuideOpen(false)} className="sang-icon-btn" aria-label="Close">
                <Menu className="h-5 w-5" />
              </button>
              <Link to="/" className="flex items-center gap-1.5">
                <img src="/icons/icon.svg" alt="" width={28} height={28} className="rounded-[7px]" />
                <span className="text-[20px] font-semibold tracking-[-0.5px]">Sang</span>
              </Link>
            </div>
            <Link to="/" className="flex h-10 items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)]">
              <Home className="h-5 w-5" /> Home
            </Link>
            <button type="button" onClick={() => { setGuideOpen(false); setLibTab('library'); setLibOpen(true); }} className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer">
              <Library className="h-5 w-5" /> Library
            </button>
            <Link to="/saved" className="flex h-10 items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)]">
              <Download className="h-5 w-5" /> Downloads
            </Link>
            <button type="button" onClick={() => { setGuideOpen(false); setLinkOpen(true); }} className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer">
              <Link2 className="h-5 w-5" /> Play a link
            </button>
            <hr className="my-3 border-border" />
            <div className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Rooms</div>
            {allRooms.map((r) => (
              <Link
                key={r.id}
                to="/r/$roomId"
                params={{ roomId: r.id }}
                onClick={() => setGuideOpen(false)}
                className={`flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm ${
                  r.id === roomId ? 'bg-[var(--chip)] font-medium' : 'hover:bg-[var(--hover)]'
                }`}
              >
                <Avatar kind="room" name={r.name} size="xs" className="h-6 w-6 rounded-md" />
                <span className="truncate flex-1">{r.name}</span>
                {r.people > 0 && <span className="h-2 w-2 rounded-full bg-[var(--live)]" />}
              </Link>
            ))}
            <hr className="my-3 border-border" />
            <Link to="/settings" onClick={() => setGuideOpen(false)} className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)]">
              <Settings className="h-5 w-5" /> Settings
            </Link>
            <button type="button" onClick={() => { setGuideOpen(false); setKeysOpen(true); }} className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer">
              <Keyboard className="h-5 w-5" /> Keyboard shortcuts
            </button>
          </nav>
        </>
      )}

      {/* Main 3-Layout Watch Stage (stays mounted during minimize -> zero cut, zero call drop!) */}
      <main
        ref={stageRef}
        className={`sang-watch-stage ${!chatOpen ? 'chat-off' : ''} ${verticalFs ? 'is-vertical-fs' : ''}`}
      >
        {/* 1. VIDEO PLAYER (SAME DOM element smoothly becomes floating movable PiP when minimized!) */}
        <section
          ref={playerRef}
          role={minimized ? 'region' : undefined}
          aria-label={minimized ? 'Mini player' : undefined}
          style={
            minimized
              ? { left: pipPos.x, top: pipPos.y, width: pipWidth }
              : pullY > 0
                ? { transform: `translateY(${pullY * 0.48}px) scale(${1 - pullY / 1100})` }
                : undefined
          }
          className={
            minimized
              ? 'pointer-events-auto fixed z-50 aspect-video overflow-hidden rounded-2xl bg-black text-white ring-1 ring-white/15 shadow-[var(--shadow)] select-none touch-none cursor-grab active:cursor-grabbing flex items-center justify-center'
              : 'sang-watch-player relative flex items-center justify-center overflow-hidden bg-black text-white select-none touch-none transition-transform duration-150'
          }
          onPointerDown={onPlayerPointerDown}
          onPointerMove={onPlayerPointerMove}
          onPointerUp={onPlayerPointerUp}
          onPointerCancel={(e) => {
            if (!minimized && e.pointerType === 'mouse') {
              endMouseHold();
              return;
            }
            onPlayerPointerUp(e);
          }}
          onLostPointerCapture={(e) => {
            if (e.pointerType === 'mouse') endMouseHold();
          }}
          onDoubleClick={(e) => {
            if (minimized) return;
            // NEVER trigger fullscreen/orientation change on touch double-tap (touch double-tap is strictly ±5s seek!)
            if (lastPointerTypeRef.current !== 'mouse' || Date.now() - lastTouchAtRef.current < 900) return;
            if (!(e.target as HTMLElement).closest('button, input, a, .sang-emoji-rail, [data-call-bubble], [data-call-bubble-menu]')) {
              void toggleFullscreen();
            }
          }}
          onContextMenu={(e) => {
            if (holding2x) e.preventDefault();
          }}
        >
          <audio ref={altAudioRef} preload="auto" hidden />
          <input
            ref={subFileInputRef}
            type="file"
            accept=".srt,.vtt,text/vtt"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const loaded = await subtitleFileToVttUrl(f);
              if (customSubUrlRef.current) URL.revokeObjectURL(customSubUrlRef.current);
              customSubUrlRef.current = loaded.url;
              setCustomSub({ label: loaded.label, src: loaded.url });
              setActiveCaption(subtitleTracks.length);
              toast.success(`Loaded subtitles: ${loaded.label}`);
              e.target.value = '';
            }}
          />
          <input
            ref={p2pFileInputRef}
            type="file"
            accept="video/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) startLocalP2pFile(f);
              e.target.value = '';
            }}
          />

          {/* Synced YouTube IFrame API player host (always mounted, pointer-events: none under Sang controls!) */}
          <div
            ref={ytHostRef}
            className={`sang-yt-host ${isYouTube ? '' : 'hidden'}`}
            style={
              isYouTube && !minimized && videoScale > 1.01
                ? { transform: `translate3d(${videoPan.x}px, ${videoPan.y}px, 0) scale(${videoScale})` }
                : undefined
            }
          />

          {/* Native HTML5 <video> element (always mounted for Drive/Direct/HLS/P2P, zero reload on PiP!) */}
          <video
            ref={videoRef}
            poster={TRANSPARENT_POSTER}
            playsInline
            preload="auto"
            style={
              !minimized && videoScale > 1.01
                ? { transform: `translate3d(${videoPan.x}px, ${videoPan.y}px, 0) scale(${videoScale})` }
                : undefined
            }
            onLoadedMetadata={(e) => {
              if (isYouTubeRef.current) return;
              if (p2pViewerRef.current) {
                // A live P2P stream has no length of its own: use the shared film's.
                setDuration(roomStateRef.current?.p2p?.duration || 0);
                return;
              }
              const dur = e.currentTarget.duration || 0;
              setDuration(dur);
              saverRef.current?.setDuration(dur);
              syncPlayer();     // a paused room says nothing more: go to its second now
            }}
            onTimeUpdate={(e) => {
              if (isYouTubeRef.current) return;
              const v = e.currentTarget;
              if (p2pViewerRef.current) {
                if (!seekingRef.current) setCurrentTime(roomClockPos());
                return;
              }
              if (!seekingRef.current) setCurrentTime(Math.max(0, (v.currentTime || 0) - (prefsRef.current.audioOffsetMs || 0) / 1000));
              if (v.duration && v.buffered.length) {
                setBufferedPct(Math.min(100, (v.buffered.end(v.buffered.length - 1) / v.duration) * 100));
              }
              if (v.duration && roomStateRef.current?.media?.size) {
                saverRef.current?.setProgress(v.currentTime / v.duration, roomStateRef.current.media.size);
              }
            }}
            onWaiting={() => {
              if (!isYouTubeRef.current && !videoError && !isP2p) {
                send({ type: 'loading', loading: true, movie: roomStateRef.current?.movie });
              }
            }}
            onCanPlay={() => {
              if (isYouTubeRef.current) return;
              setVideoError('');
              if (!isP2p) send({ type: 'loading', loading: false, movie: roomStateRef.current?.movie });
            }}
            onError={(e) => {
              if (isYouTubeRef.current) return;
              const vid = e.currentTarget;
              const code = vid.error?.code;
              const srcNow = vid.currentSrc || mediaSrc || '';
              send({ type: 'loading', loading: false, movie: roomStateRef.current?.movie });
              setNeedsTap(false);

              // Probe external/Drive streams so transient HTTP 403/429/5xx isn't mislabeled as an MKV/codec error!
              if (srcNow && /^https?:\/\//i.test(srcNow) && (code === 4 || code === 2)) {
                void (async () => {
                  try {
                    const res = await fetch(srcNow, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
                    if (res.status === 403 || res.status === 429) {
                      const txt = await res.text().catch(() => '');
                      if (/<title>\s*Sorry|unusual traffic|automated queries/i.test(txt)) {
                        setVideoError('Google has paused Drive downloads for this network after too many requests. Try mobile data, or wait a few hours.');
                      } else if (/downloadQuotaExceeded/i.test(txt)) {
                        setVideoError('Google Drive hit this file’s 24-hour download limit. Make a copy in Drive or try another episode.');
                      } else if (/quota|rateLimit|userRateLimit/i.test(txt)) {
                        setVideoError('Google Drive briefly rate-limited requests — wait ~1–2 minutes and tap Retry.');
                      } else {
                        setVideoError('Access to this video link was temporarily refused (HTTP ' + res.status + '). Tap Retry in a moment.');
                      }
                      return;
                    }
                    if (res.status >= 500 || res.status === 0) {
                      const prev = autoRetrySrcRef.current;
                      const count = prev.src === srcNow ? prev.count : 0;
                      if (count < 1) {
                        autoRetrySrcRef.current = { src: srcNow, count: count + 1 };
                        window.setTimeout(() => {
                          if (videoRef.current && videoRef.current.currentSrc === srcNow) {
                            setVideoError('');
                            videoRef.current.load();
                          }
                        }, 1500);
                        return;
                      }
                      setVideoError('Temporary server hiccup loading this video (HTTP ' + res.status + '). Tap Retry.');
                      return;
                    }
                    const ct = res.headers.get('Content-Type') || '';
                    if (res.ok && (/^video\//i.test(ct) || /octet-stream/i.test(ct) || /matroska/i.test(ct))) {
                      const mNow = roomStateRef.current?.media;
                      if (mNow?.kind === 'drive' && !prepBlobUrlRef.current && mNow.src) {
                        void runDrivePrepare(mNow.src, mNow.version || roomStateRef.current?.movie || srcNow, mNow.title || roomStateRef.current?.movie || '', mNow.size);
                        return;
                      }
                      setVideoError('This browser can’t decode this video format (e.g. MKV or unsupported codec). Try Chrome/Vivaldi or convert it on PC.');
                      return;
                    }
                    setVideoError('Could not load this video stream (HTTP ' + res.status + '). Tap Retry or check the link.');
                  } catch {
                    setVideoError('Network error loading this video stream. Check your connection and tap Retry.');
                  }
                })();
                return;
              }

              if (code === 4 || code === 3) {
                setVideoError('This browser can’t decode this video format (e.g. MKV or missing H.264 codec). Try Chrome/Vivaldi or convert it on PC.');
              } else {
                setVideoError('Could not play this video stream. Check that the link is reachable and still valid.');
              }
            }}
            onPlay={onNativePlayPause}
            onPause={onNativePlayPause}
            onEnded={() => {
              if (isYouTubeRef.current) return;
              if (syncedQueue.length > 0 && !isP2p) {
                // id: the server ignores it if someone else already moved the queue on.
                send({ type: 'queue-play-next', after: roomStateRef.current?.movie, id: syncedQueue[0]!.id });
                return;
              }
              send({ type: 'pause', pos: videoRef.current?.duration ?? duration });
              if (upNext) setEndedPrompt(true);
            }}
            className={`h-full w-full transition-transform duration-75 ${isYouTube || !mediaSrc ? 'hidden' : ''} ${
              minimized ? 'object-contain pointer-events-none' : fillMode ? 'object-cover' : 'object-contain'
            } ${prefs.ccSize !== 'normal' ? `cc-${prefs.ccSize}` : ''}`}
          >
            {subtitleTracks.map((tr, i) => (
              <track key={tr.src} kind="subtitles" label={tr.label} src={tr.src} default={i === activeCaption} />
            ))}
          </video>

          {/* Sleek Floating PiP Overlay when minimized (keeps exact <video>, YouTube, AND WebRTC call alive!) */}
          {minimized && (
            <>
              {/* Transparent drag/tap surface so YouTube mini-player drags smoothly instead of iframe eating pointer events */}
              <div className="absolute inset-0 z-10" aria-hidden="true" />
              {!mediaSrc && callState.joined && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-zinc-950 px-3 text-center">
                  <Avatar kind="room" name={roomName} size="md" className="h-10 w-10 rounded-xl" />
                  <div className="text-xs font-semibold text-white truncate max-w-full">{roomName}</div>
                  <div className="text-[11px] text-emerald-400">Call active · Tap to return</div>
                </div>
              )}

              {mediaSrc && (
                <button
                  type="button"
                  data-pip-btn
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  className="absolute left-2 top-2 z-20 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85 cursor-pointer"
                  aria-label={roomState?.running ? 'Pause' : 'Play'}
                >
                  {roomState?.running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                </button>
              )}

              {callState.joined && (
                <button
                  type="button"
                  data-pip-btn
                  onClick={(e) => {
                    e.stopPropagation();
                    void callRef.current?.toggleVoice();
                  }}
                  className={`absolute ${mediaSrc ? 'left-11' : 'left-2'} top-2 z-20 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85 cursor-pointer`}
                  aria-label={callState.voice ? 'Turn off voice' : 'Turn on voice'}
                  title={callState.voice ? 'Voice on' : 'Voice off'}
                >
                  {callState.voice ? <MicFilled className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                </button>
              )}

              <button
                type="button"
                data-pip-btn
                onClick={(e) => {
                  e.stopPropagation();
                  leaveWatch();
                }}
                className="absolute right-2 top-2 z-20 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85 cursor-pointer"
                title={solo ? 'Close mini player' : 'Leave room & close mini player'}
                aria-label="Close mini player"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-2.5 pb-2 pt-5">
                <div className="truncate text-[11px] font-medium text-white drop-shadow">
                  {mediaSrc ? watchTitle : `${roomName} · Call`}
                </div>
              </div>

              {mediaSrc && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-white/25">
                  <div className="h-full bg-[var(--bar)]" style={{ width: `${progressPct}%` }} />
                </div>
              )}
            </>
          )}

          {/* Full Watch overlays (hidden when minimized to PiP) */}
          {!minimized && (
            <>
          {/* Drive MKV on-device MP4 preparation progress overlay */}
          {prepStatus && !videoError && (
            <div data-theme="dark" className="absolute inset-0 z-25 flex flex-col items-center justify-center gap-3 bg-black/85 p-5 text-center text-white">
              <div className="text-sm font-medium">
                {prepStatus.step === 'checking'
                  ? 'Checking video format…'
                  : prepStatus.step === 'download'
                    ? `Downloading from Drive${prepStatus.pct > 0 ? ` · ${prepStatus.pct}%` : '…'}`
                    : `Preparing video for this browser · ${prepStatus.pct}%`}
              </div>
              <div className="h-1.5 w-52 overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full bg-[var(--coral)] transition-[width] duration-200"
                  style={{ width: `${Math.max(4, prepStatus.pct)}%` }}
                />
              </div>
              <p className="max-w-xs text-xs text-white/70">
                Saved on this device once ready so it plays smoothly next time.
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  prepAbortRef.current?.abort();
                  setPrepStatus(null);
                  send({ type: 'loading', loading: false, movie: roomStateRef.current?.movie });
                }}
              >
                Cancel
              </Button>
            </div>
          )}

          {/* Graceful error banner (works for both HTML5 video & YouTube, with offline/saved P2P fallback!) */}
          {videoError && mediaSrc && (
            <div data-theme="dark" className="absolute inset-0 z-25 flex flex-col items-center justify-center gap-3 bg-black/85 p-5 text-center text-white">
              <AlertTriangle className="h-7 w-7 text-[var(--warn)]" />
              <p className="max-w-md text-sm leading-snug">{videoError}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {localSavedMatch && (
                  <Button size="sm" onClick={() => void startSavedP2p(localSavedMatch)}>
                    <Radio className="h-3.5 w-3.5" /> Stream my download (P2P)
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setVideoError('');
                    const mNow = roomStateRef.current?.media;
                    if (isYouTube && ytId) void ytRef.current?.load(ytId, getActiveTime());
                    else if (mNow?.kind === 'drive' && mNow.prepare && mNow.src) {
                      void runDrivePrepare(mNow.src, mNow.version || roomStateRef.current?.movie || mNow.src, mNow.title || roomStateRef.current?.movie || '', mNow.size);
                    } else videoRef.current?.load();
                  }}
                >
                  Retry
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void openSavedPicker()}>
                  Downloads (P2P)
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (inAnyFullscreen) {
                      setLibTab('library');
                      setLibOpen(true);
                    } else {
                      setPanelTab('library');
                      setChatOpen(true);
                    }
                  }}
                >
                  Pick another video
                </Button>
              </div>
            </div>
          )}

          {/* Empty state — Open library, Play a link, AND Direct P2P Local File */}
          {!mediaSrc && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-[#aaa]">
              <p className="text-[15px]">Nothing playing yet</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLibTab('library');
                    setLibOpen(true);
                  }}
                  className="sang-chip-btn !bg-[#f1f1f1] !text-[#0f0f0f]"
                >
                  <Library className="h-4 w-4" />
                  <span>Open library</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLinkOpen(true);
                  }}
                  className="sang-chip-btn !bg-white/15 !text-white hover:!bg-white/25"
                >
                  <Link2 className="h-4 w-4" />
                  <span>Play a link</span>
                </button>
                <button
                  type="button"
                  hidden={solo}
                  onClick={(e) => {
                    e.stopPropagation();
                    p2pFileInputRef.current?.click();
                  }}
                  className="sang-chip-btn !bg-white/15 !text-white hover:!bg-white/25"
                  title="Stream a local video directly peer-to-peer (best for 2–4 people, 0 server bandwidth)"
                >
                  <HardDriveUpload className="h-4 w-4" />
                  <span>Share local file (P2P)</span>
                </button>
              </div>
            </div>
          )}

          {/* Edge-only Special Emoji FX (keeps center of movie 100% clear) */}
          {fxPulses.map((p) => (
            <div key={p.id} className={`sang-fx ${p.cls}`} aria-hidden="true" />
          ))}

          {/* Individual Playful Floating Emoji Reactions (NO x5 batching!) */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-10" aria-hidden="true">
            {floats.map((f) => (
              <div
                key={f.id}
                className={`sang-float ${f.animCls} flex flex-col items-center`}
                style={{
                  left: `${f.leftPct}%`,
                  ['--sway' as string]: `${f.swayPx}px`,
                  ['--tilt' as string]: `${f.tiltDeg}deg`,
                }}
              >
                <span
                  style={{ fontSize: `${Math.round(30 * f.sizeScale)}px` }}
                  className="leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,.6)]"
                >
                  {f.emoji}
                </span>
                {f.who && (
                  <span className="mt-0.5 text-[11px] font-medium text-white drop-shadow-[0_1px_3px_#000]">{f.who}</span>
                )}
              </div>
            ))}
          </div>

          {/* Double-tap Skip Ripple */}
          {ripple && (
            <div
              className={`pointer-events-none absolute top-0 bottom-0 z-10 flex w-[38%] flex-col items-center justify-center bg-white/15 text-xs font-medium text-white ${
                ripple.side === 'left' ? 'left-0 rounded-r-full' : 'right-0 rounded-l-full'
              }`}
            >
              <span>{ripple.side === 'left' ? `« ${ripple.sec}s` : `${ripple.sec}s »`}</span>
            </div>
          )}

          {/* Gesture Feedback Pill (scrub time / pinch zoom) */}
          {gesturePill && (
            <div className="pointer-events-none absolute left-1/2 top-[14%] z-20 -translate-x-1/2 rounded-full bg-black/75 px-3.5 py-1.5 text-sm font-medium tabular-nums text-white">
              {gesturePill}
            </div>
          )}

          {/* Screen Lock Unlock Button */}
          {screenLocked && unlockHint && (
            <button
              type="button"
              data-unlock-btn
              onClick={(e) => {
                e.stopPropagation();
                setScreenLocked(false);
                setUnlockHint(false);
                wakeControls();
              }}
              className="absolute bottom-14 left-1/2 z-30 -translate-x-1/2 flex items-center gap-2 rounded-full bg-black/75 px-4 py-2 text-sm font-medium text-white shadow-xl cursor-pointer"
            >
              <Unlock className="h-4 w-4" /> Tap to unlock
            </button>
          )}

          {/* Buffering / Waiting Banner (positioned top-left away from call avatars; hidden when solo!) */}
          {peopleCount > 1 && (roomState?.waiting?.length ?? 0) > 0 && !videoError && (
            <div className="absolute left-3 top-14 z-20 flex items-center gap-2 rounded-full bg-black/75 py-1.5 pl-3 pr-1.5 text-xs text-white backdrop-blur-md border border-white/10">
              <span>Waiting for {roomState!.waiting.join(', ')}…</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  send({ type: 'force' });
                }}
                className="rounded-full bg-white/15 px-2.5 py-1 font-semibold text-[#ffb39e] hover:bg-white/25 cursor-pointer"
              >
                Play anyway
              </button>
            </div>
          )}

          {/* 2x Hold Boost Badge */}
          {(holding2x || roomState?.boost) && (
            <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white">
              <FastForward className="h-3.5 w-3.5" /> 2×
            </div>
          )}

          {/* Call Muted Speaking Alert */}
          {talkingNames && (
            <div className="absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-xs font-medium text-emerald-300 border border-emerald-400/35">
              <Mic className="h-3.5 w-3.5" /> {talkingNames} talking (Call muted)
            </div>
          )}

          {/* Center Play / Replay button when paused or autoplay blocked (NEVER overlaps error or checking overlays!) */}
          {needsTap && !videoError && !prepStatus ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isYouTube) {
                  void ytRef.current?.play().then(() => setNeedsTap(false)).catch(() => {});
                } else {
                  void videoRef.current?.play().then(() => setNeedsTap(false)).catch(() => {});
                }
              }}
              className="absolute inset-0 z-25 m-auto h-fit w-fit rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#0f0f0f] shadow-xl cursor-pointer"
            >
              Tap to join playback
            </button>
          ) : (
            showCenterPlay && !screenLocked && !videoError && !prepStatus && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlay();
                }}
                aria-label={isAtEnd ? 'Replay' : 'Play'}
                className="hidden [@media(pointer:fine)]:grid absolute inset-0 z-20 m-auto h-16 w-16 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
              >
                {isAtEnd ? <RotateCcw className="h-8 w-8" /> : <Play className="h-8 w-8 ml-1" />}
              </button>
            )
          )}

          {/* Up Next End-of-Episode Prompt */}
          {endedPrompt && upNext && (
            <div className="absolute bottom-16 right-4 z-25 flex items-center gap-3 rounded-xl bg-black/85 p-3 text-white shadow-xl backdrop-blur-md border border-white/15">
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-wider text-zinc-400">Up next</div>
                <div className="max-w-[200px] truncate text-sm font-medium">{tidyTitle(upNext.name)}</div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectMovie(upNext);
                }}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#0f0f0f] cursor-pointer"
              >
                Play now
              </button>
            </div>
          )}

          {/* Chat Toasts over film when chat is closed */}
          {chatToasts.length > 0 && (
            <div
              className={`pointer-events-none absolute left-3 z-20 flex max-w-[min(360px,calc(100%-24px))] flex-col gap-1.5 transition-transform duration-200 ${
                controlsShown ? 'bottom-16' : 'bottom-4'
              }`}
            >
              {chatToasts.map((ct) => (
                <div
                  key={ct.id}
                  onClick={() => {
                    setChatOpen(true);
                    setUnread(0);
                  }}
                  className="pointer-events-auto flex items-center gap-2 rounded-full bg-black/75 px-2.5 py-1.5 text-xs text-white backdrop-blur-md cursor-pointer"
                >
                  <Avatar name={ct.from} size="xs" />
                  <span className="truncate">
                    <b className="mr-1.5 font-medium text-zinc-300">{ct.from}</b>
                    {ct.text}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Edge-snap drop target while dragging emoji bar near Left / Right / Bottom edge */}
          {snapPreview === 'left' && (
            <div className="sang-snap-zone left-2 top-1/2 -translate-y-1/2 h-[56%] w-12">
              <span className="[writing-mode:vertical-rl] rotate-180">Attach left</span>
            </div>
          )}
          {snapPreview === 'right' && (
            <div className="sang-snap-zone right-2 top-1/2 -translate-y-1/2 h-[56%] w-12">
              <span className="[writing-mode:vertical-rl]">Attach right</span>
            </div>
          )}
          {snapPreview === 'bottom' && (
            <div className="sang-snap-zone bottom-3 left-1/2 -translate-x-1/2 h-11 w-[62%] max-w-[320px]">
              Attach bottom
            </div>
          )}

          {/* Movable, Attachable, Swipeable Full On-Screen Emoji Bar — NEVER shown in vertical portrait mode or when side chat is open! */}
          <Presence show={showOnScreenEmojiBar && !screenLocked}>
            {(leaving) => (
            <div
              onClick={(e) => e.stopPropagation()}
              style={railPos.side === 'float' ? { left: railPos.x, top: railPos.y } : undefined}
              className={`sang-emoji-rail absolute z-30 ${railOpacityCls} ${leaving ? 'is-leaving' : ''} ${railLifted ? 'is-lifted' : ''} backdrop-blur-md rounded-2xl border border-white/15 p-1 shadow-xl touch-none ${
                railPos.side === 'right'
                  ? 'right-2.5 top-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 max-h-[70%]'
                  : railPos.side === 'left'
                    ? 'left-2.5 top-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 max-h-[70%]'
                    : railPos.side === 'bottom'
                      ? `left-1/2 -translate-x-1/2 ${controlsShown ? 'bottom-16' : 'bottom-3'} flex items-center gap-0.5 max-w-[90%]`
                      : 'flex items-center gap-0.5 max-w-[min(320px,84vw)]'
              }`}
            >
              <div
                aria-hidden="true"
                onPointerDown={dragRailStart}
                onPointerMove={dragRailMove}
                onPointerUp={dragRailEnd}
                onPointerCancel={dragRailEnd}
                onContextMenu={(e) => e.preventDefault()}
                title="Hold and drag to move · Drop near an edge to attach"
                className={`sang-rail-handle grid shrink-0 place-items-center rounded-full touch-none select-none transition-colors ${railBtnSizeCls} ${
                  railLifted ? 'bg-white/20 text-white cursor-grabbing' : 'text-white/70 hover:bg-white/10 hover:text-white cursor-grab'
                }`}
              >
                {railPos.side === 'left' || railPos.side === 'right' ? (
                  <GripHorizontal className="h-5 w-5" />
                ) : (
                  <GripVertical className="h-5 w-5" />
                )}
              </div>
              <div
                className={`flex gap-0.5 no-scrollbar touch-pan-x touch-pan-y ${
                  railPos.side === 'left' || railPos.side === 'right'
                    ? 'flex-col overflow-y-auto max-h-[calc(70vh-70px)] py-0.5'
                    : 'flex-row overflow-x-auto max-w-[260px] px-0.5'
                }`}
              >
                {allRailEmojis.map((em) => (
                  <button
                    key={em}
                    type="button"
                    data-emoji-item
                    onClick={() => sendReact(em)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setVideoSettingsPage('app');
                      setVideoSettingsOpen(true);
                    }}
                    title="Tap to react · Slide for more · Right-click to customize"
                    className={`grid shrink-0 place-items-center rounded-full hover:bg-white/15 active:scale-90 transition-transform cursor-pointer ${railBtnSizeCls}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
            )}
          </Presence>

          {/* Smooth GPU Controls Overlay — works over HTML5 video AND synced YouTube! */}
          {mediaSrc && !screenLocked && !videoError && !prepStatus && (
            <div
              className={`sang-controls absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-t from-black/75 via-transparent to-black/50 ${
                controlsShown ? '' : 'is-hidden'
              }`}
              onPointerDown={() => wakeControls()}
              onClick={(e) => e.stopPropagation()}
            >
              {/* TOP: chevron down, Title (fullscreen) ..... Download progress/button, Settings icon */}
              <div className="flex items-center gap-1.5 px-2.5 pt-2">
                <button
                  type="button"
                  onClick={enterMiniPlayer}
                  title="Minimize to mini player (i)"
                  aria-label="Mini player"
                  className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/15 cursor-pointer"
                >
                  <ChevronDown className="h-6 w-6" />
                </button>
                <span className={`min-w-0 flex-1 truncate text-base font-normal drop-shadow ${inAnyFullscreen ? 'visible' : 'invisible'}`}>
                  {watchTitle}
                </span>
                {videoScale > 1.05 && (
                  <button
                    type="button"
                    onClick={() => { setVideoScale(1); setVideoPan({ x: 0, y: 0 }); }}
                    className="rounded-full bg-black/60 px-2.5 py-0.5 text-xs text-white hover:bg-black/80 cursor-pointer"
                  >
                    Reset {videoScale.toFixed(1)}×
                  </button>
                )}
                {/* Subtle P2P indicator (fades with controls — never permanently stuck over the movie!) */}
                {isP2p && (
                  <span
                    title={
                      isP2pHost
                        ? `Peer-to-peer · ${p2pState.peerCount} viewer${p2pState.peerCount === 1 ? '' : 's'}`
                        : `Peer-to-peer from ${roomState?.p2p?.hostName || 'host'}`
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-black/50 px-2 text-[11px] font-medium text-white/90"
                  >
                    <Radio className="h-3 w-3 text-[var(--ok)]" />
                    <span>P2P</span>
                    {isP2pHost && (
                      <button
                        type="button"
                        onClick={() => {
                          p2pRef.current?.stopHosting(true);
                          setP2pLocalSrc(null);
                        }}
                        title="Stop P2P share"
                        aria-label="Stop P2P share"
                        className="-mr-1.5 grid h-6 w-6 place-items-center rounded-full hover:bg-white/20 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                )}
                {!isP2p && !isYouTube && saveStatus?.state !== 'saved' && (
                  <button
                    type="button"
                    onClick={startExplicitDownload}
                    title={
                      saveStatus?.state === 'saving'
                        ? `Downloading ${Math.round(saveStatus.pct)}%`
                        : saveStatus?.state === 'buffered'
                          ? `Buffered ~${saveStatus.aheadMin || 3}m · Tap to save full video`
                          : 'Download video for offline watching'
                    }
                    aria-label="Download for offline"
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-black/55 px-2.5 text-xs text-white/95 hover:bg-black/75 cursor-pointer tabular-nums"
                  >
                    <Download className={`h-3.5 w-3.5 ${saveStatus?.state === 'saving' ? 'text-[var(--coral)] animate-pulse' : ''}`} />
                    {saveStatus?.state === 'saving' ? (
                      <span>{Math.round(saveStatus.pct)}%</span>
                    ) : (
                      <span className="hidden sm:inline">
                        {saveStatus?.state === 'buffered' ? `~${saveStatus.aheadMin || 3}m` : 'Save'}
                      </span>
                    )}
                  </button>
                )}
                {!isYouTube && saveStatus?.state === 'saved' && (
                  <span className="inline-flex h-8 items-center gap-1 rounded-full bg-black/55 px-2.5 text-xs font-medium text-[#2ba640]">
                    <Check className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Downloaded</span>
                  </span>
                )}
                {/* Top-right Video Settings gear (always visible in vertical, desktop & fullscreen — Captions inside!) */}
                <button
                  type="button"
                  onClick={() => { setVideoSettingsPage('main'); setVideoSettingsOpen(true); }}
                  title="Video settings (speed, captions, picture)"
                  aria-label="Video settings"
                  className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/15 cursor-pointer"
                >
                  <Settings className="h-5 w-5" />
                </button>
              </div>

              {/* MID: Clean Touch Play/Pause (double-tap left/right skips ±5s — no cluttering -5/+5 buttons!) */}
              {!needsTap && (
                <div className="hidden [@media(pointer:coarse)]:flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      togglePlay();
                      wakeControls();
                    }}
                    aria-label={roomState?.playing && !isAtEnd ? 'Pause' : 'Play'}
                    className="grid h-16 w-16 place-items-center rounded-full bg-black/45 text-white active:scale-90 cursor-pointer"
                  >
                    {roomState?.playing && !isAtEnd ? (
                      <Pause className="h-8 w-8" fill="currentColor" />
                    ) : (
                      <Play className="h-8 w-8 ml-1" fill="currentColor" />
                    )}
                  </button>
                </div>
              )}

              {/* Bottom bar: In-overlay Seek Bar (desktop/fullscreen/landscape ONLY; portrait uses anchored seam bar below video!) */}
              <div className="px-3 pb-1">
                <div
                  className="sang-overlay-seek relative"
                  onMouseMove={(e) => handleSeekHover(e.clientX, e.currentTarget.getBoundingClientRect())}
                  onMouseLeave={() => setSeekTip(null)}
                >
                  {seekTip && (
                    <div
                      style={{ left: seekTip.x }}
                      className="pointer-events-none absolute bottom-6 -translate-x-1/2 flex flex-col items-center gap-1 rounded-lg bg-black/90 p-1 shadow-xl border border-white/15"
                    >
                      {seekTip.hasFrame && (
                        <canvas ref={thumbCanvasRef} width={144} height={81} className="rounded bg-black" />
                      )}
                      <span className="px-1.5 text-[11px] font-mono text-white">{formatClock(seekTip.sec)}</span>
                    </div>
                  )}
                  <input
                    type="range"
                    aria-label="Seek"
                    min={0}
                    max={duration || 100}
                    step={0.1}
                    value={currentTime}
                    style={{
                      ['--pct' as string]: `${progressPct}%`,
                      ['--buf' as string]: `${bufferedPct}%`,
                    }}
                    onChange={(e) => {
                      seekingRef.current = true;
                      setSeeking(true);
                      setCurrentTime(Number(e.target.value));
                      wakeControls();
                    }}
                    onPointerUp={commitSeekInput}
                    onMouseUp={commitSeekInput}
                    onTouchEnd={commitSeekInput}
                    onTouchCancel={commitSeekInput}
                    onKeyUp={commitSeekInput}
                    onBlur={commitSeekInput}
                    className="sang-seek"
                  />
                </div>

                <div className="flex h-11 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={roomState?.playing && !isAtEnd ? 'Pause' : 'Play'}
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer [@media(pointer:coarse)]:hidden"
                  >
                    {roomState?.playing && !isAtEnd ? (
                      <Pause className="h-5 w-5" fill="currentColor" />
                    ) : (
                      <Play className="h-5 w-5" fill="currentColor" />
                    )}
                  </button>

                  <div className="group/vol flex items-center">
                    <button
                      type="button"
                      onClick={() => setMuted((v) => !v)}
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                    >
                      {muted || volume === 0 ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setVolume(v);
                        if (v > 0 && muted) setMuted(false);
                      }}
                      aria-label="Volume"
                      className="hidden sm:block w-0 opacity-0 group-hover/vol:w-16 group-hover/vol:opacity-100 group-hover/vol:mx-1.5 transition-all accent-white cursor-pointer"
                    />
                  </div>

                  <span className="px-1.5 sm:px-2 text-[12px] sm:text-[13px] whitespace-nowrap shrink-0 tabular-nums text-[#eee]">
                    {formatClock(currentTime)} / {formatClock(duration)}
                  </span>
                  {roomState?.rate && roomState.rate !== 1 && (
                    <span className="rounded bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                      {roomState.rate}×
                    </span>
                  )}

                  <span className="flex-1" />

                  {/* FULLSCREEN: Movie audio only (Ear), Voice, Video */}
                  {inAnyFullscreen && !solo && (
                    <>
                      <button
                        type="button"
                        disabled={!callState.voice}
                        onClick={() => void callRef.current?.setFocus(!callState.focus)}
                        title={
                          !callState.voice
                            ? 'Movie audio only (turn on voice first)'
                            : callState.focus
                              ? 'Unmute call audio'
                              : 'Movie audio only (mute all call audio)'
                        }
                        aria-label={callState.focus ? 'Unmute call audio' : 'Focus mode'}
                        className={`grid h-10 w-10 place-items-center rounded-full text-white/95 transition-colors ${
                          !callState.voice ? 'opacity-35 cursor-not-allowed' : 'hover:bg-white/10 cursor-pointer'
                        }`}
                      >
                        {callState.focus ? <EarFilled className="h-5 w-5" /> : <Ear className="h-5 w-5" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => void callRef.current?.toggleVoice()}
                        disabled={callState.joining}
                        title={callState.voice ? 'Turn off voice' : activeCallPeers > 0 ? `Join voice (${activeCallPeers} in call)` : 'Start voice'}
                        aria-label={callState.voice ? 'Turn off voice' : 'Voice'}
                        className="relative grid h-10 w-10 place-items-center rounded-full text-white/95 transition-colors hover:bg-white/10 cursor-pointer"
                      >
                        {callState.voice ? <MicFilled className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                        {!callState.joined && activeCallPeers > 0 && (
                          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#2ba640]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void callRef.current?.toggleVideo()}
                        disabled={callState.joining}
                        title={callState.cam ? 'Turn off camera' : 'Turn on camera'}
                        aria-label={callState.cam ? 'Turn off video' : 'Video'}
                        className="grid h-10 w-10 place-items-center rounded-full text-white/95 transition-colors hover:bg-white/10 cursor-pointer"
                      >
                        {callState.cam ? <VideoFilled className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                      </button>
                    </>
                  )}

                  {/* Emoji button: ONLY when NOT vertical small screen AND side chat is OFF! */}
                  {showVideoEmojiBtn && (
                    <button
                      type="button"
                      onClick={() => setScreenEmojiOpen((v) => !v)}
                      title="Toggle emoji bar (r)"
                      aria-label="Emoji bar"
                      className="grid h-10 w-10 place-items-center rounded-full text-white/95 transition-colors hover:bg-white/10 cursor-pointer"
                    >
                      {screenEmojiOpen ? <SmileFilled className="h-5 w-5" /> : <SmilePlus className="h-5 w-5" />}
                    </button>
                  )}

                  {/* Chat toggle (Fullscreen & Desktop — filled when open!) */}
                  {(inAnyFullscreen || isDesktop) && !solo && (
                    <button
                      type="button"
                      onClick={() => {
                        if (verticalFs) {
                          setVerticalFs(false);
                          verticalFsRef.current = false;
                          setPanelTab('chat');
                          setChatOpen(true);
                          setUnread(0);
                          return;
                        }
                        setPanelTab('chat');
                        setChatOpen((v) => !v);
                        setUnread(0);
                      }}
                      title="Toggle chat (Shift+C)"
                      aria-label="Toggle chat"
                      className="relative grid h-10 w-10 place-items-center rounded-full text-white/95 transition-colors hover:bg-white/10 cursor-pointer"
                    >
                      {sideChatVisible ? <MessageSquareFilled className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
                      {unread > 0 && !sideChatVisible && (
                        <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--bar)]" />
                      )}
                    </button>
                  )}

                  {!inAnyFullscreen && isDesktop && (
                    <button
                      type="button"
                      onClick={() => setPref('cinema', !prefs.cinema)}
                      title="Cinema mode (t)"
                      aria-label="Cinema mode"
                      className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                    >
                      {prefs.cinema ? <RectangleHorizontalFilled className="h-5 w-5" /> : <RectangleHorizontal className="h-5 w-5" />}
                    </button>
                  )}

                  {/* System picture-in-picture: always visible beside Fullscreen.
                      Desktop Chrome/Safari enter OS PiP directly; Android Chrome enters
                      OS PiP from fullscreen + Home swipe. (In-app mini player is ⌄ / Back / swipe-down.) */}
                  <button
                    type="button"
                    onClick={() => void toggleOsPip()}
                    title={osPip ? 'Exit picture-in-picture (p)' : 'Picture-in-picture (p)'}
                    aria-label={osPip ? 'Exit picture-in-picture' : 'Picture-in-picture'}
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                  >
                    {osPip ? <PictureInPictureFilled className="h-5 w-5" /> : <PictureInPicture2 className="h-5 w-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    title="Fullscreen (f)"
                    aria-label="Fullscreen"
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                  >
                    {inAnyFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
                  </button>
                </div>
              </div>
            </div>
          )}
            </>
          )}
        </section>

        {/* Portrait Anchored Progress / Seek Bar — sits cleanly BELOW the video edge and NEVER jumps upward! */}
        {!minimized && mediaSrc && !screenLocked && !videoError && (
          <div className="sang-portrait-seek" onClick={(e) => e.stopPropagation()}>
            <input
              type="range"
              aria-label="Seek"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              style={{
                ['--pct' as string]: `${progressPct}%`,
                ['--buf' as string]: `${bufferedPct}%`,
              }}
              onPointerDown={() => wakeControls()}
              onChange={(e) => {
                seekingRef.current = true;
                setSeeking(true);
                setCurrentTime(Number(e.target.value));
                wakeControls();
              }}
              onPointerUp={commitSeekInput}
              onMouseUp={commitSeekInput}
              onTouchEnd={commitSeekInput}
              onTouchCancel={commitSeekInput}
              onKeyUp={commitSeekInput}
              onBlur={commitSeekInput}
              className={`sang-seek sang-seek-seam ${controlsShown || seeking ? '' : 'thumb-hidden'}`}
            />
          </div>
        )}

        {/* 2. BELOW-PLAYER INFO BAR — exact vertical wireframe: Title -> small Room · users -> single line [Room PFP] ... [Ear, Voice, Video, Library, Queue, Chat] */}
        {!minimized && (
        <section
          className="sang-watch-info min-w-0 px-3 py-2 lg:px-0 lg:pt-3 lg:pb-0 border-b border-border lg:border-b-0"
          onPointerDown={onInfoPointerDown}
          onPointerMove={onInfoPointerMove}
          onPointerUp={onInfoPointerUp}
          onPointerCancel={onInfoPointerUp}
        >
          {/* Row 1: Clean Video Title (NO ← back button — pressing Back minimizes like ⌄!) */}
          <h1 className="m-0 text-[16px] lg:text-[20px] font-bold leading-[22px] lg:leading-[28px] line-clamp-1 lg:line-clamp-2">
            {watchTitle}
          </h1>

          {/* Row 2: Small font Room Name · users list (tap to open Room Menu) */}
          {solo ? (
            <p className="m-0 mt-0.5 text-[12px] text-muted-foreground">Watching solo</p>
          ) : (
          <button
            type="button"
            onClick={() => {
              setConfirmDelete(false);
              setMenuOpen(true);
            }}
            title={`${roomName} · Room menu`}
            aria-label={`${roomName} room menu`}
            className="mt-0.5 block max-w-full truncate text-left text-[12px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <span className="font-medium text-foreground/90">{roomName}</span>
            <span> · {peopleCount} watching{peopleNames ? ` · ${peopleNames}` : ''}</span>
          </button>
          )}

          {/* Row 3: Single horizontal line: [Room Icon/PFP] <empty flex-1> [Ear, Voice, Video, Library, Queue, Chat] */}
          <div className="mt-2 flex items-center gap-1.5 min-w-0">
            {solo ? (
              <button
                type="button"
                onClick={() => setTogetherOpen(true)}
                disabled={!mediaSrc}
                title="Watch in a room"
                aria-label="Watch in a room"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--chip)] hover:bg-[var(--chip-hover)] active:scale-95 transition-transform cursor-pointer disabled:opacity-40"
              >
                <Users className="h-5 w-5" />
              </button>
            ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                setMenuOpen(true);
              }}
              title={`${roomName} · Room menu`}
              aria-label="Room menu"
              className="relative shrink-0 rounded-xl cursor-pointer hover:opacity-90 active:scale-95 transition-transform"
            >
              <Avatar kind="room" name={roomName} size="md" className="h-9 w-9 rounded-xl" />
              <span
                className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-background ${
                  connState === 'open' ? 'bg-[var(--ok)]' : connState === 'connecting' ? 'bg-[var(--warn)]' : 'bg-[var(--coral)]'
                }`}
              />
            </button>
            )}

            <span className="flex-1 min-w-2" />

            <div
              role="toolbar"
              aria-label="Room actions"
              className="flex items-center gap-1.5 shrink-0"
            >
              {!solo && (<>
              <button
                type="button"
                disabled={!callState.voice}
                onClick={() => void callRef.current?.setFocus(!callState.focus)}
                title={
                  !callState.voice
                    ? 'Movie audio only (turn on voice first)'
                    : callState.focus
                      ? 'Unmute call audio'
                      : 'Movie audio only (mute all call audio)'
                }
                aria-label={callState.focus ? 'Unmute call audio' : 'Focus mode'}
                className={`sang-chip-btn icon-only !h-9 !w-9 ${!callState.voice ? 'opacity-40 !cursor-not-allowed' : ''}`}
              >
                {callState.focus ? <EarFilled className="h-4 w-4" /> : <Ear className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => void callRef.current?.toggleVoice()}
                disabled={callState.joining}
                title={callState.voice ? 'Turn off voice' : activeCallPeers > 0 ? `Join voice (${activeCallPeers} in call)` : 'Start voice'}
                aria-label={callState.voice ? 'Turn off voice' : 'Voice'}
                className="relative sang-chip-btn icon-only !h-9 !w-9"
              >
                {callState.voice ? <MicFilled className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                {!callState.joined && activeCallPeers > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--ok)] px-1 text-[10px] font-bold text-white">
                    {activeCallPeers}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => void callRef.current?.toggleVideo()}
                disabled={callState.joining}
                title={callState.cam ? 'Turn off camera' : 'Turn on camera'}
                aria-label={callState.cam ? 'Turn off video' : 'Video'}
                className="sang-chip-btn icon-only !h-9 !w-9"
              >
                {callState.cam ? <VideoFilled className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
              </button>
              </>)}

              <button
                type="button"
                onClick={() => {
                  // Same as Chat: a second press closes the panel on desktop.
                  if (panelTab === 'library' && chatOpen && isDesktop) {
                    setChatOpen(false);
                  } else {
                    setPanelTab('library');
                    setChatOpen(true);
                  }
                }}
                title="Library"
                aria-label="Library"
                aria-pressed={panelTab === 'library' && chatOpen}
                className="sang-chip-btn icon-only !h-9 !w-9"
              >
                {panelTab === 'library' && chatOpen ? <LibraryFilled className="h-4 w-4" /> : <Library className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (panelTab === 'queue' && chatOpen && isDesktop) {
                    setChatOpen(false);
                  } else {
                    setPanelTab('queue');
                    setChatOpen(true);
                  }
                }}
                title="Up Next queue"
                aria-label="Up Next"
                aria-pressed={panelTab === 'queue' && chatOpen}
                className="relative sang-chip-btn icon-only !h-9 !w-9"
              >
                {panelTab === 'queue' && chatOpen ? <ListVideoFilled className="h-4 w-4" /> : <ListVideo className="h-4 w-4" />}
                {syncedQueue.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--coral)] px-1 text-[10px] font-bold text-white">
                    {syncedQueue.length}
                  </span>
                )}
              </button>

              {!solo && (
              <button
                type="button"
                onClick={() => {
                  if (panelTab === 'chat' && isDesktop) {
                    setChatOpen((v) => !v);
                  } else {
                    setPanelTab('chat');
                    setChatOpen(true);
                  }
                  setUnread(0);
                }}
                title="Chat"
                aria-label="Chat"
                aria-pressed={panelTab === 'chat' && chatOpen}
                className="relative sang-chip-btn icon-only !h-9 !w-9"
              >
                {panelTab === 'chat' && chatOpen ? <MessageSquareFilled className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                {unread > 0 && (panelTab !== 'chat' || !chatOpen) && (
                  <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--bar)]" />
                )}
              </button>
              )}
            </div>
          </div>

          {callState.joined && audioHw.hasBluetoothMic && !prefs.avoidBluetoothMic && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[var(--chip)] px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <span>Bluetooth mic lowers film audio to mono.</span>
              <button
                type="button"
                onClick={() => {
                  setPref('avoidBluetoothMic', true);
                  toast.info('Built-in mic preferred on next call reconnect to preserve Bluetooth stereo');
                }}
                className="shrink-0 font-semibold text-[var(--link)] hover:underline cursor-pointer"
              >
                Use phone mic
              </button>
            </div>
          )}

          {callState.error && <p className="mt-1.5 text-xs text-[var(--warn)]">{callState.error}</p>}

          {/* Desktop Description / Film Context Box */}
          <div className="hidden lg:block mt-3 rounded-xl bg-[var(--chip)] p-3 text-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-2">
                {duration > 0 && (
                  <span className="font-medium text-foreground">Duration · {formatClock(duration)}</span>
                )}
                {saveStatus && saveStatus.state !== 'off' && (
                  <span>
                    ·{' '}
                    {saveStatus.state === 'saved'
                      ? 'Downloaded: plays offline on this device'
                      : saveStatus.state === 'saving'
                        ? `Saving ${Math.round(saveStatus.pct)}%`
                        : saveStatus.state === 'buffered'
                          ? 'Buffering ahead'
                          : 'Streaming only'}
                  </span>
                )}
              </div>
              {upNext && (
                <button
                  type="button"
                  onClick={() => selectMovie(upNext)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-background/60 px-3 py-1 text-xs font-medium text-foreground hover:bg-background cursor-pointer"
                >
                  <ListVideo className="h-3.5 w-3.5" />
                  <span>Up next: {tidyTitle(upNext.name)}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!solo && (roomState?.users.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-3 pt-0.5">
                {roomState!.users.map((u) => (
                  <span key={u.id} className="inline-flex items-center gap-1.5 text-[13px]">
                    <Avatar name={u.name} size="xs" />
                    <span>
                      {u.name}
                      {u.id === myId ? ' (you)' : ''}
                    </span>
                    {u.loading && <small className="text-[var(--warn)]">buffering</small>}
                  </span>
                ))}
              </div>
            )}

            <p className="m-0 text-xs text-muted-foreground">
              {solo ? 'The room icon carries this on with others.' : 'Everyone here sees the same moment.'} Press{' '}
              <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px]">?</kbd> for keyboard
              shortcuts.
            </p>
          </div>
        </section>
        )}

        {/* 3. DYNAMIC AREA: Chat (default), Queue (inline drag-and-drop), or Library (inline picker) */}
        {!minimized && (
        <aside data-panel={panelTab} className="sang-watch-chat relative flex flex-col min-h-0 min-w-0 overflow-hidden bg-background">
          {panelTab === 'chat' ? (
            <>
              {keyboardHelpFits && keyboardHelp !== 'spot' && (
                <button
                  type="button"
                  onClick={() => {
                    // Put the keyboard away first: the pop-up needs the height.
                    chatInputRef.current?.blur();
                    setKeyboardHelp('guide');
                  }}
                  title="Keep the keyboard off the video"
                  aria-label="Keep the keyboard off the video"
                  className="absolute right-1 top-1 z-10 grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-background/80">
                    <Info className="h-5 w-5" />
                  </span>
                </button>
              )}
              {keyboardHelpFits && keyboardHelp === 'spot' && <KeyboardSpot onDone={() => setKeyboardHelp(null)} />}
              <ol ref={messagesListRef} data-hold-menu className="m-0 flex-1 list-none overflow-y-auto overscroll-contain py-2">
                {messages.map((m, idx) =>
                  m.system ? (
                    <li key={idx} className="px-4 py-1 pl-[52px] text-xs text-muted-foreground">
                      {m.text}
                    </li>
                  ) : (() => {
                    const sharedUrl = extractVideoUrl(m.text);
                    const tokens = m.text.split(/(\b\d{1,2}:\d{2}(?::\d{2})?\b)/g);
                    return (
                      <li key={idx} className="flex items-start gap-3 px-4 py-1 text-[13px] leading-5 hover:bg-[var(--hover)]">
                        <Avatar name={m.from || '?'} size="xs" className="mt-0.5 h-6 w-6" />
                        <div className="min-w-0 flex-1 break-words space-y-1">
                          <div>
                            <b className={`mr-2 font-medium ${m.fromId === myId ? 'text-[var(--link)]' : 'text-muted-foreground'}`}>
                              {m.from}
                            </b>
                            <span className="whitespace-pre-wrap">
                              {tokens.map((tok, ti) => {
                                if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(tok)) {
                                  const sec = parseTimestampToSec(tok);
                                  if (sec !== null) {
                                    return (
                                      <button
                                        key={ti}
                                        type="button"
                                        onClick={() => seekTo(sec)}
                                        className="inline font-mono text-xs text-[var(--link)] hover:underline cursor-pointer"
                                        title={`Seek room to ${tok}`}
                                      >
                                        {tok}
                                      </button>
                                    );
                                  }
                                }
                                return <React.Fragment key={ti}>{tok}</React.Fragment>;
                              })}
                            </span>
                          </div>
                          {sharedUrl && (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs">
                              <span className="truncate text-muted-foreground">{sharedUrl}</span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    send({ type: 'queue-add', url: sharedUrl, title: sharedUrl.replace(/^https?:\/\//, '').slice(0, 60) });
                                    toast.success('Added link to Up Next');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--chip)] px-2 py-0.5 font-medium hover:bg-[var(--chip-hover)] cursor-pointer"
                                >
                                  <ListPlus className="h-3 w-3" /> Up Next
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { send({ type: 'link', url: sharedUrl }); keepPastedRef.current(sharedUrl); }}
                                  className="rounded-full bg-[var(--chip-on)] px-2 py-0.5 font-medium text-[var(--chip-on-text)] cursor-pointer"
                                >
                                  Play
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })(),
                )}
              </ol>

              {/* Horizontally scrolling Emoji Bar (NO "React on video" header, NO "More emojis" button!) */}
              {chatEmojiOpen && (
                <div className="border-t border-border px-2 py-1.5 shrink-0">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar touch-pan-x">
                    {allRailEmojis.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => sendReact(em)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setVideoSettingsPage('app');
                          setVideoSettingsOpen(true);
                        }}
                        title="Send floating video reaction · Right-click to customize"
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[21px] hover:bg-[var(--hover)] active:scale-110 transition-transform cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Chat Composer: Emoji toggle on left, auto-growing textarea, ArrowUp send button */}
              <form
                onSubmit={sendChat}
                className="flex shrink-0 items-end gap-1.5 border-t border-border px-2 py-2"
                style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
              >
                <button
                  type="button"
                  onClick={() => setChatEmojiOpen((v) => !v)}
                  title="Reactions (r)"
                  aria-label="Reactions"
                  className="sang-icon-btn !w-9 !h-9"
                >
                  {chatEmojiOpen ? <SmileFilled className="h-5 w-5" /> : <SmilePlus className="h-5 w-5" />}
                </button>
                <textarea
                  ref={chatInputRef}
                  rows={1}
                  maxLength={1000}
                  value={chatText}
                  onChange={(e) => {
                    setChatText(e.target.value);
                    e.target.style.height = '36px';
                    e.target.style.height = `${Math.min(104, e.target.scrollHeight)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendChat();
                    }
                  }}
                  placeholder="Chat…"
                  aria-label="Chat message"
                  className="min-h-[36px] max-h-[104px] flex-1 resize-none rounded-[18px] bg-[var(--chip)] px-3.5 py-2 text-sm leading-5 text-foreground placeholder:text-muted-foreground outline-none focus:ring-[1.5px] focus:ring-[var(--link)]"
                />
                <button
                  type="submit"
                  disabled={!chatText.trim()}
                  title="Send"
                  aria-label="Send"
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default ${
                    chatText.trim()
                      ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)] hover:opacity-90'
                      : 'bg-[var(--chip)] text-foreground'
                  }`}
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                </button>
              </form>
            </>
          ) : panelTab === 'queue' ? (
            <div className="flex-1 overflow-y-auto overscroll-contain py-2 space-y-4">
              {/* TIER 1: Explicit Synced Up Next Queue (drag-and-drop!) */}
              <div>
                <div className="flex items-center justify-between px-4 pb-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Up Next ({syncedQueue.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {nextQueuedItem && (
                      <button
                        type="button"
                        onClick={() => send({ type: 'queue-play-next', id: nextQueuedItem.id })}
                        className="text-xs font-medium text-[var(--link)] hover:underline cursor-pointer"
                      >
                        Play next now
                      </button>
                    )}
                    {syncedQueue.length > 0 && (
                      <button
                        type="button"
                        onClick={() => send({ type: 'queue-clear' })}
                        className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {syncedQueue.length === 0 ? (
                  <p className="px-4 py-2 text-xs text-muted-foreground">
                    Nothing queued yet. Tap <b>+</b> on any library video or drop a link in chat to queue it next.
                  </p>
                ) : (
                  syncedQueue.map((qItem, idx) => {
                    const isDragging = queueDrag?.tier === 'synced' && queueDrag.from === idx;
                    const isDropOver = queueDrag?.tier === 'synced' && queueDrag.over === idx && queueDrag.from !== idx;
                    return (
                      <div
                        key={qItem.id}
                        data-queue-row={`synced:${idx}`}
                        className={`flex items-center gap-2 px-3 py-2 transition-colors select-none ${
                          isDragging
                            ? 'bg-[var(--chip)] ring-1 ring-[var(--coral)] rounded-lg opacity-90'
                            : isDropOver
                              ? 'border-t-2 border-[var(--coral)] bg-[var(--hover)]'
                              : 'hover:bg-[var(--hover)]'
                        }`}
                      >
                        <button
                          type="button"
                          onPointerDown={(e) => startQueueDrag('synced', idx, e)}
                          onPointerMove={moveQueueDrag}
                          onPointerUp={endQueueDrag}
                          onPointerCancel={endQueueDrag}
                          aria-label={`Drag to reorder ${qItem.title}`}
                          title="Drag to reorder"
                          className="grid h-8 w-7 shrink-0 place-items-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing touch-none"
                        >
                          <GripVertical className="h-4 w-4" />
                        </button>
                        <Badge variant="info" className="shrink-0">{idx + 1}</Badge>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{qItem.title}</div>
                          {qItem.addedBy && <div className="text-[11px] text-muted-foreground">Added by {qItem.addedBy}</div>}
                        </div>
                        <button
                          type="button"
                          onClick={() => send({ type: 'queue-remove', id: qItem.id })}
                          aria-label="Remove from queue"
                          className="sang-icon-btn !w-8 !h-8 text-muted-foreground hover:text-[var(--bad)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* TIER 2: Continuing Library / Series */}
              {queue.length > 0 && (
                <div className="border-t border-border pt-3">
                  <div className="px-4 pb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {roomState?.movie
                      ? isPlayingLibraryItem
                        ? 'Continuing from library'
                        : 'Library videos'
                      : 'Ready to play from library'}
                  </div>
                  {queue.map((m, idx) => {
                    const isNow = m.path === roomState?.movie;
                    const isDragging = queueDrag?.tier === 'library' && queueDrag.from === idx;
                    const isDropOver = queueDrag?.tier === 'library' && queueDrag.over === idx && queueDrag.from !== idx;
                    return (
                      <div
                        key={m.path}
                        data-queue-row={`library:${idx}`}
                        className={`flex items-center gap-2 px-3 py-2 transition-colors select-none ${
                          isDragging
                            ? 'bg-[var(--chip)] ring-1 ring-[var(--coral)] rounded-lg opacity-90'
                            : isDropOver
                              ? 'border-t-2 border-[var(--coral)] bg-[var(--hover)]'
                              : isNow
                                ? 'bg-[var(--coral)]/10 hover:bg-[var(--coral)]/15'
                                : 'hover:bg-[var(--hover)]'
                        }`}
                      >
                        <button
                          type="button"
                          onPointerDown={(e) => startQueueDrag('library', idx, e)}
                          onPointerMove={moveQueueDrag}
                          onPointerUp={endQueueDrag}
                          onPointerCancel={endQueueDrag}
                          aria-label={`Drag to reorder ${tidyTitle(m.name)}`}
                          title="Drag to reorder"
                          className="grid h-8 w-7 shrink-0 place-items-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing touch-none"
                        >
                          <GripVertical className="h-4 w-4" />
                        </button>
                        <Film className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <button type="button" onClick={() => selectMovie(m)} className="min-w-0 flex-1 text-left cursor-pointer">
                          <div className="truncate text-sm font-medium">{tidyTitle(m.name)}</div>
                          {isNow && <div className="text-[11px] text-[var(--coral)]">Playing now</div>}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Inline Library Picker */
            <div className="flex flex-1 flex-col min-h-0">
              <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border shrink-0">
                <input
                  type="search"
                  value={libQuery}
                  onChange={(e) => setLibQuery(e.target.value)}
                  placeholder="Search library…"
                  aria-label="Search library"
                  className="h-10 min-w-0 flex-1 rounded-full border border-[var(--input-line)] bg-[var(--input)] px-3.5 text-sm outline-none placeholder:text-muted-foreground focus:border-[var(--link)]"
                />
                <button
                  type="button"
                  onClick={() => void refetchMovies()}
                  className="sang-icon-btn !w-8 !h-8"
                  title="Refresh library"
                  aria-label="Refresh library"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLinkOpen(true)}
                  className="sang-icon-btn !w-8 !h-8"
                  title="Play a link"
                  aria-label="Play a link"
                >
                  <Link2 className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto overscroll-contain py-1">
                {filteredMovies.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-muted-foreground space-y-3">
                    <p>{emptyLibraryText}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setLinkOpen(true)}>
                        <Link2 className="h-4 w-4" /> Paste a link
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => p2pFileInputRef.current?.click()}>
                        <HardDriveUpload className="h-4 w-4" /> Share local file (P2P)
                      </Button>
                    </div>
                  </div>
                ) : (
                  filteredMovies.map((m) => {
                    const isNow = m.path === roomState?.movie;
                    return (
                      <div
                        key={m.path}
                        className={`flex items-center justify-between gap-2 px-3 py-2 hover:bg-[var(--hover)] ${
                          isNow ? 'bg-[var(--coral)]/10' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{tidyTitle(m.name)}</div>
                          <div className="text-xs text-muted-foreground">
                            {m.duration ? formatClock(m.duration) : ''}
                            {isNow ? ' · Playing now' : ''}
                          </div>
                        </div>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8"
                          onClick={() => {
                            send({ type: 'queue-add', ...(m.path.startsWith('url:') ? { url: m.link || m.path.slice(4) } : { movie: m.path }), title: tidyTitle(m.name) });
                            toast.success(`Added ${tidyTitle(m.name)} to Up Next`);
                          }}
                          title="Add to Up Next queue"
                          aria-label="Add to Up Next"
                        >
                          <ListPlus className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant={isNow ? 'secondary' : 'default'} onClick={() => selectMovie(m)}>
                          {isNow ? 'Restart' : 'Play'}
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </aside>
        )}

        {/* 4. FLOATING MOVABLE, RESIZABLE CALL BUBBLES (no action buttons on circles — Voice/Video/Ear icons control call!) */}
        <CallBubblesLayer
          callState={callState}
          users={roomState?.users || []}
          myId={myId}
          myName={myName}
          playerRef={playerRef}
          minimized={minimized}
          onMute={(uid, on) => callRef.current?.setMuted(uid, on)}
        />

      {/* SHEETS LIVE INSIDE <main ref={stageRef}> SO SETTINGS & MENUS WORK IN NATIVE FULLSCREEN! */}
      {!minimized && (
      <>
      {/* SHEET 1: Library & Two-Tier Up Next (consistent top-right ×!) */}
      <Sheet open={libOpen} onClose={() => setLibOpen(false)} tall>
        <div className="flex flex-col h-full">
          <div className="flex items-center gap-2 px-3 pb-2 pt-2 shrink-0">
            <input
              type="search"
              value={libQuery}
              onChange={(e) => setLibQuery(e.target.value)}
              placeholder="Search library…"
              aria-label="Search library"
              className="h-10 flex-1 rounded-full border border-[var(--input-line)] bg-[var(--input)] px-4 text-sm outline-none placeholder:text-muted-foreground focus:border-[var(--link)]"
            />
            <button
              type="button"
              onClick={() => void refetchMovies()}
              className="sang-icon-btn !w-9 !h-9"
              title="Refresh"
              aria-label="Refresh library"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setLibOpen(false)} className="sang-icon-btn !w-9 !h-9" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex items-center gap-2 px-4 pb-2 border-b border-border shrink-0">
            <button
              type="button"
              onClick={() => setLibTab('library')}
              className={`h-8 rounded-lg px-3 text-xs font-medium cursor-pointer ${
                libTab === 'library' ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)] hover:bg-[var(--chip-hover)]'
              }`}
            >
              Library ({filteredMovies.length})
            </button>
            <button
              type="button"
              onClick={() => setLibTab('queue')}
              className={`h-8 rounded-lg px-3 text-xs font-medium cursor-pointer ${
                libTab === 'queue' ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)] hover:bg-[var(--chip-hover)]'
              }`}
            >
              Up Next{syncedQueue.length > 0 ? ` (${syncedQueue.length})` : ''}
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => {
                setLibOpen(false);
                setLinkOpen(true);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--chip)] px-3 text-xs font-medium hover:bg-[var(--chip-hover)] cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5" /> Paste link
            </button>
          </div>

          <div className="flex-1 overflow-y-auto py-1">
            {libTab === 'library' ? (
              filteredMovies.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-muted-foreground space-y-3">
                  <p>{emptyLibraryText}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => { setLibOpen(false); setLinkOpen(true); }}>
                      <Link2 className="h-4 w-4" /> Paste a link
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => { setLibOpen(false); p2pFileInputRef.current?.click(); }}>
                      <HardDriveUpload className="h-4 w-4" /> Share local file (P2P)
                    </Button>
                  </div>
                </div>
              ) : (
                filteredMovies.map((m) => {
                  const isNow = m.path === roomState?.movie;
                  return (
                    <div
                      key={m.path}
                      className={`flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-[var(--hover)] ${
                        isNow ? 'bg-[var(--coral)]/10' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{tidyTitle(m.name)}</div>
                        <div className="text-xs text-muted-foreground">
                          {m.duration ? formatClock(m.duration) : ''}
                          {isNow ? ' · Playing now' : ''}
                        </div>
                      </div>
                      <Button
                        size="icon"
                        variant="secondary"
                        className="h-8 w-8"
                        onClick={() => {
                          send({ type: 'queue-add', ...(m.path.startsWith('url:') ? { url: m.link || m.path.slice(4) } : { movie: m.path }), title: tidyTitle(m.name) });
                          toast.success(`Added ${tidyTitle(m.name)} to Up Next`);
                        }}
                        title="Add to Up Next queue"
                        aria-label="Add to Up Next"
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant={isNow ? 'secondary' : 'default'} onClick={() => selectMovie(m)}>
                        {isNow ? 'Restart' : 'Play'}
                      </Button>
                    </div>
                  );
                })
              )
            ) : (
              <div className="space-y-4 py-2">
                {/* TIER 1: Explicit Synced Up Next Queue */}
                <div>
                  <div className="flex items-center justify-between px-4 pb-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Queued ({syncedQueue.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {nextQueuedItem && (
                        <button
                          type="button"
                          onClick={() => {
                            send({ type: 'queue-play-next', id: nextQueuedItem.id });
                            setLibOpen(false);
                          }}
                          className="text-xs font-medium text-[var(--link)] hover:underline cursor-pointer"
                        >
                          Play next now
                        </button>
                      )}
                      {syncedQueue.length > 0 && (
                        <button
                          type="button"
                          onClick={() => send({ type: 'queue-clear' })}
                          className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  {syncedQueue.length === 0 ? (
                    <p className="px-4 py-2 text-xs text-muted-foreground">
                      Nothing queued yet. Tap <b>+</b> on any library video or drop a link in chat to queue it next.
                    </p>
                  ) : (
                    syncedQueue.map((qItem, idx) => {
                      const isDragging = queueDrag?.tier === 'synced' && queueDrag.from === idx;
                      const isDropOver = queueDrag?.tier === 'synced' && queueDrag.over === idx && queueDrag.from !== idx;
                      return (
                        <div
                          key={qItem.id}
                          data-queue-row={`synced:${idx}`}
                          className={`flex items-center gap-2 px-3 py-2 transition-colors select-none ${
                            isDragging
                              ? 'bg-[var(--chip)] ring-1 ring-[var(--coral)] rounded-lg opacity-90'
                              : isDropOver
                                ? 'border-t-2 border-[var(--coral)] bg-[var(--hover)]'
                                : 'hover:bg-[var(--hover)]'
                          }`}
                        >
                          <button
                            type="button"
                            onPointerDown={(e) => startQueueDrag('synced', idx, e)}
                            onPointerMove={moveQueueDrag}
                            onPointerUp={endQueueDrag}
                            onPointerCancel={endQueueDrag}
                            aria-label={`Drag to reorder ${qItem.title}`}
                            title="Drag to reorder"
                            className="grid h-8 w-7 shrink-0 place-items-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing touch-none"
                          >
                            <GripVertical className="h-4 w-4" />
                          </button>
                          <Badge variant="info" className="shrink-0">{idx + 1}</Badge>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{qItem.title}</div>
                            {qItem.addedBy && <div className="text-[11px] text-muted-foreground">Added by {qItem.addedBy}</div>}
                          </div>
                          <button
                            type="button"
                            onClick={() => send({ type: 'queue-remove', id: qItem.id })}
                            aria-label="Remove from queue"
                            className="sang-icon-btn !w-8 !h-8 text-muted-foreground hover:text-[var(--bad)]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* TIER 2: Auto-Continuing Library / Series */}
                {queue.length > 0 && (
                  <div className="border-t border-border pt-3">
                    <div className="px-4 pb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {roomState?.movie
                        ? isPlayingLibraryItem
                          ? 'Continuing from library'
                          : 'Library videos'
                        : 'Ready to play from library'}
                    </div>
                    {queue.map((m, idx) => {
                      const isNow = m.path === roomState?.movie;
                      const isDragging = queueDrag?.tier === 'library' && queueDrag.from === idx;
                      const isDropOver = queueDrag?.tier === 'library' && queueDrag.over === idx && queueDrag.from !== idx;
                      return (
                        <div
                          key={m.path}
                          data-queue-row={`library:${idx}`}
                          className={`flex items-center gap-2 px-3 py-2 transition-colors select-none ${
                            isDragging
                              ? 'bg-[var(--chip)] ring-1 ring-[var(--coral)] rounded-lg opacity-90'
                              : isDropOver
                                ? 'border-t-2 border-[var(--coral)] bg-[var(--hover)]'
                                : isNow
                                  ? 'bg-[var(--coral)]/10 hover:bg-[var(--coral)]/15'
                                  : 'hover:bg-[var(--hover)]'
                          }`}
                        >
                          <button
                            type="button"
                            onPointerDown={(e) => startQueueDrag('library', idx, e)}
                            onPointerMove={moveQueueDrag}
                            onPointerUp={endQueueDrag}
                            onPointerCancel={endQueueDrag}
                            aria-label={`Drag to reorder ${tidyTitle(m.name)}`}
                            title="Drag to reorder"
                            className="grid h-8 w-7 shrink-0 place-items-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing touch-none"
                          >
                            <GripVertical className="h-4 w-4" />
                          </button>
                          <Film className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <button type="button" onClick={() => selectMovie(m)} className="min-w-0 flex-1 text-left cursor-pointer">
                            <div className="truncate text-sm font-medium">{tidyTitle(m.name)}</div>
                            {isNow && <div className="text-[11px] text-[var(--coral)]">Playing now</div>}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </Sheet>

      {/* SHEET 2: Play a Link */}
      <Sheet open={linkOpen} onClose={() => setLinkOpen(false)} title="YouTube or video link">
        <form onSubmit={submitLink} className="space-y-3 px-5 pb-4">
          <div className="flex gap-2">
            <Input
              type="text"
              inputMode="url"
              placeholder="https://… (Google Drive, YouTube, .mp4, .m3u8)"
              required
              autoFocus
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              className="h-10 shrink-0"
              onClick={async () => {
                try {
                  const t = await navigator.clipboard.readText();
                  if (t) setLinkUrl(t.trim());
                } catch {
                  toast.info('Paste the link into the box');
                }
              }}
            >
              Paste
            </Button>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Title (optional)</label>
            <Input maxLength={120} placeholder="Film title" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} />
          </div>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1 font-medium">Headers (only if the link needs them)</summary>
            <textarea
              rows={3}
              value={linkHeaders}
              onChange={(e) => setLinkHeaders(e.target.value)}
              placeholder={'Referer: https://example.com/\nUser-Agent: …'}
              className="mt-1.5 w-full rounded-lg border border-[var(--input-line)] bg-[var(--input)] p-2.5 font-mono text-xs text-foreground outline-none focus:border-[var(--link)]"
            />
          </details>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLinkOpen(false)}>Cancel</Button>
            <Button type="submit">Play</Button>
          </div>
        </form>
      </Sheet>

      {/* SHEET 3: Share Fallback Dialog (when clipboard permissions block automatic copy) */}
      <Sheet open={shareFallback} onClose={() => setShareFallback(false)} title="Share room link">
        <div className="space-y-3 px-5 pb-4">
          <p className="text-xs text-muted-foreground">Send this link to friends with an account so they can join this room in sync.</p>
          <div className="flex gap-2">
            <Input readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              className="h-10 shrink-0"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  toast.success('Copied');
                  setShareFallback(false);
                } catch {
                  toast.info('Copy the highlighted link');
                }
              }}
            >
              <Copy className="h-4 w-4" /> Copy
            </Button>
          </div>
        </div>
      </Sheet>

      {/* SHEET 4: Room Menu */}
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={roomName} subtitle={connState === 'open' ? 'Connected · in sync' : 'Connecting…'}>
        <div className="pb-2">
          <div className="flex items-center gap-2 px-5 pb-3 border-b border-border">
            <Link to="/" className="sang-chip-btn !h-8 !text-xs">
              <Home className="h-3.5 w-3.5" /> All rooms
            </Link>
            <button type="button" onClick={() => void shareRoom()} className="sang-chip-btn !h-8 !text-xs">
              {copiedShare ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Share2 className="h-3.5 w-3.5" />}
              {copiedShare ? 'Copied' : roomMeta?.visibility === 'private' ? 'Private: change to share' : 'Share link'}
            </button>
          </div>

          <button type="button" onClick={() => { setMenuOpen(false); setLibTab('library'); setLibOpen(true); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <Library className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Library &amp; Up Next</b>
              <small className="block text-xs text-muted-foreground">Pick something to watch or reorder the queue</small>
            </span>
          </button>

          <Link to="/saved" onClick={() => setMenuOpen(false)} className="flex w-full items-center gap-4 px-5 py-3 hover:bg-[var(--hover)]">
            <Download className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Downloads</b>
              <small className="block text-xs text-muted-foreground">On this device, to watch even offline</small>
            </span>
          </Link>

          {nowPlaying && canSaveToPlaylist && (
            <button type="button" onClick={() => { setMenuOpen(false); setSavingItem(nowPlaying); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
              <ListPlus className="h-5 w-5 shrink-0" />
              <span className="min-w-0">
                <b className="block text-[15px] font-medium">Save to playlist</b>
                <small className="block truncate text-xs text-muted-foreground">{nowPlaying.name}</small>
              </span>
            </button>
          )}

          <button type="button" onClick={() => { setMenuOpen(false); setLinkOpen(true); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <Link2 className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Play a link</b>
              <small className="block text-xs text-muted-foreground">Google Drive, YouTube, or direct video URL</small>
            </span>
          </button>

          <button type="button" onClick={() => { setMenuOpen(false); void openSavedPicker(); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <Radio className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Share a downloaded film (P2P)</b>
              <small className="block text-xs text-muted-foreground">Stream a film already downloaded on this device (works even if Drive is down)</small>
            </span>
          </button>

          <button type="button" onClick={() => { setMenuOpen(false); p2pFileInputRef.current?.click(); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <HardDriveUpload className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Share local file (P2P)</b>
              <small className="block text-xs text-muted-foreground">Stream straight from this device (best for 2–4 people, $0 server load)</small>
            </span>
          </button>

          {mediaSrc && !isYouTube && !isP2p && saveStatus?.state !== 'saved' && (
            <button type="button" onClick={() => { setMenuOpen(false); startExplicitDownload(); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
              <Download className="h-5 w-5 shrink-0" />
              <span>
                <b className="block text-[15px] font-medium">Download for offline</b>
                <small className="block text-xs text-muted-foreground">Save full video on this device for future watching</small>
              </span>
            </button>
          )}

          {me?.hosted && roomMeta?.mine && roomMeta.visibility && (
            <>
              <button type="button" onClick={() => { setMenuOpen(false); setLevelOpen(true); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
                <VisibilityIcon level={roomMeta.visibility} className="h-5 w-5 shrink-0" />
                <span>
                  <b className="block text-[15px] font-medium">Who can open this room: {LEVEL_LABEL[roomMeta.visibility]}</b>
                  <small className="block text-xs text-muted-foreground">{LEVEL_TEXT.room[roomMeta.visibility]}</small>
                </span>
              </button>
              <button type="button" onClick={() => { setMenuOpen(false); setRoomLibsOpen(true); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
                <LibraryFilled className="h-5 w-5 shrink-0" />
                <span>
                  <b className="block text-[15px] font-medium">Playlists shared here{roomMeta.libraries?.length ? `: ${roomMeta.libraries.length}` : ': none'}</b>
                  <small className="block text-xs text-muted-foreground">What people in this room can pick from</small>
                </span>
              </button>
            </>
          )}

          {me?.hosted && (
            <button type="button" onClick={() => void handleTogglePin()} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
              {roomMeta?.pinned === false ? <Pin className="h-5 w-5 shrink-0" /> : <PinOff className="h-5 w-5 shrink-0" />}
              <span>
                <b className="block text-[15px] font-medium">
                  {roomMeta?.pinned === false ? 'Pin permanent room' : 'Make temporary watch'}
                </b>
                <small className="block text-xs text-muted-foreground">
                  {roomMeta?.pinned === false
                    ? 'Currently auto-clears from Home when everyone leaves'
                    : 'Currently pinned on Home even when empty'}
                </small>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setVideoSettingsPage('app');
              setVideoSettingsOpen(true);
            }}
            className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">App settings</b>
              <small className="block text-xs text-muted-foreground">Theme, data saver, emoji bar &amp; audio</small>
            </span>
          </button>

          <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Watching ({peopleCount})
          </div>
          <ul className="m-0 list-none p-0">
            {(roomState?.users || []).map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-5 py-2">
                <Avatar name={u.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {u.name} {u.id === myId ? <span className="text-muted-foreground">(you)</span> : ''}
                  </div>
                  {u.loading && <div className="text-xs text-[var(--warn)]">Buffering…</div>}
                </div>
              </li>
            ))}
          </ul>

          <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Room
          </div>
          <InstallButton asRow />

          <button type="button" onClick={handleLeaveRoom} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <LogOut className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Leave room</b>
              <small className="block text-xs text-muted-foreground">Back to all rooms</small>
            </span>
          </button>

          <button type="button" onClick={() => void handleDeleteRoom()} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <Trash2 className="h-5 w-5 shrink-0 text-[var(--bad)]" />
            <span>
              <b className="block text-[15px] font-medium text-[var(--bad)]">
                {confirmDelete ? 'Tap again to confirm delete' : 'Delete this room'}
              </b>
              <small className="block text-xs text-muted-foreground">Everyone in it goes back to the room list</small>
            </span>
          </button>
        </div>
      </Sheet>

      {roomMeta?.visibility && (
        <VisibilitySheet
          open={levelOpen}
          onClose={() => setLevelOpen(false)}
          kind="room"
          name={roomName}
          value={roomMeta.visibility}
          link={roomLink(roomId)}
          note="Making it private sends anyone else in it out at once."
          onChange={async (level) => {
            await api.setRoomVisibility(roomId, level);
            await qc.invalidateQueries({ queryKey: ['room', roomId] });
            void qc.invalidateQueries({ queryKey: ['rooms'] });
          }}
        />
      )}
      {solo && (
        <WatchTogetherSheet
          open={togetherOpen}
          onClose={() => setTogetherOpen(false)}
          onSave={nowPlaying && canSaveToPlaylist ? () => { setTogetherOpen(false); setSavingItem(nowPlaying); } : undefined}
        />
      )}
      <SaveToPlaylistSheet item={savingItem} onClose={() => setSavingItem(null)} />
      <Sheet open={roomLibsOpen} onClose={() => setRoomLibsOpen(false)} title="Playlists shared here" subtitle="People in this room can pick from these, your private ones included. Nobody sees them anywhere else because of it.">
        <div className="px-5 pb-4">
          <RoomLibrariesPicker
            value={roomMeta?.libraries ?? null}
            disabled={savingLibs}
            onChange={(next) => {
              setSavingLibs(true);
              api.setRoomLibraries(roomId, next)
                .then(() => Promise.all([qc.invalidateQueries({ queryKey: ['room', roomId] }), qc.invalidateQueries({ queryKey: ['movies', roomId] })]))
                .catch((e: Error) => toast.error(e.message))
                .finally(() => setSavingLibs(false));
            }}
          />
        </div>
      </Sheet>

      {/* SHEET 5: VIDEO PLAYBACK SETTINGS (Gear on Player — Speed, Captions, Size, Audio, Fit/Fill, Lock, + App Settings subpage) */}
      <Sheet
        open={videoSettingsOpen}
        onClose={() => setVideoSettingsOpen(false)}
        title={
          videoSettingsPage === 'main'
            ? 'Video settings'
            : videoSettingsPage === 'speed'
              ? 'Playback speed'
              : videoSettingsPage === 'cc'
                ? 'Captions'
                : videoSettingsPage === 'ccSize'
                  ? 'Caption size'
                  : videoSettingsPage === 'audio'
                    ? 'Audio track'
                    : 'App settings'
        }
        subtitle={
          videoSettingsPage === 'speed'
            ? 'Changes speed for everyone watching.'
            : videoSettingsPage === 'app'
              ? 'Just for you, on this device.'
              : undefined
        }
      >
        {videoSettingsPage === 'main' && (
          <div className="pb-3">
            <button
              type="button"
              onClick={() => setVideoSettingsPage('speed')}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Gauge className="h-5 w-5 shrink-0" />
              <span className="flex-1 text-[15px] font-medium">Playback speed</span>
              <span className="text-sm text-muted-foreground">
                {!roomState?.rate || roomState.rate === 1 ? 'Normal' : `${roomState.rate}×`}
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => setVideoSettingsPage('cc')}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Captions className="h-5 w-5 shrink-0" />
              <span className="flex-1 text-[15px] font-medium">Captions</span>
              <span className="text-sm text-muted-foreground">
                {isYouTube
                  ? ytCaptionLang
                    ? ytCaptionTracks.find((t) => t.languageCode === ytCaptionLang)?.displayName || ytCaptionLang.toUpperCase()
                    : 'Off'
                  : activeCaption < 0 || !subtitleTracks[activeCaption]
                    ? 'Off'
                    : subtitleTracks[activeCaption]!.label}
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => setVideoSettingsPage('ccSize')}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <ALargeSmall className="h-5 w-5 shrink-0" />
              <span className="flex-1 text-[15px] font-medium">Caption size</span>
              <span className="text-sm text-muted-foreground">{CC_LABELS[prefs.ccSize]}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>

            {(filmAudio.choices.length > 0 || ['idle', 'checking', 'done'].includes(filmAudio.status)) && (
              <button
                type="button"
                disabled={filmAudio.choices.length === 0}
                onClick={() => setVideoSettingsPage('audio')}
                className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
              >
                <Headphones className="h-5 w-5 shrink-0" />
                <span className="flex-1 text-[15px] font-medium">Audio track</span>
                <span className="text-sm text-muted-foreground">
                  {filmAudio.choices.length === 0
                    ? filmAudio.status === 'done' ? 'Only one' : 'Checking…'
                    : filmAudio.active === 0 ? filmAudio.defaultLabel : filmAudio.choices[filmAudio.active - 1]!.label}
                </span>
                {filmAudio.choices.length > 0 && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setFillMode((v) => !v);
                setVideoScale(1);
                setVideoPan({ x: 0, y: 0 });
                setVideoSettingsOpen(false);
              }}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Maximize2 className="h-5 w-5 shrink-0" />
              <span className="flex-1 text-[15px] font-medium">Picture</span>
              <span className="text-sm text-muted-foreground">
                {videoScale > 1.05 ? `Zoomed ${videoScale.toFixed(1)}×` : fillMode ? 'Fill screen' : 'Fit'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScreenLocked(true);
                setUnlockHint(true);
                window.setTimeout(() => setUnlockHint(false), 1800);
                setVideoSettingsOpen(false);
              }}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Lock className="h-5 w-5 shrink-0" />
              <span className="flex-1">
                <b className="block text-[15px] font-medium">Lock screen</b>
                <small className="block text-xs text-muted-foreground">Prevents accidental taps while watching</small>
              </span>
            </button>

            <div className="px-5 py-2.5 space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium"><Moon className="h-3.5 w-3.5" /> Sleep timer</span>
                <span>{sleepAt ? `${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60_000))}m left` : 'Off'}</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {([0, 15, 30, 60] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setSleepAt(mins ? Date.now() + mins * 60_000 : null);
                      toast.info(mins ? `Sleep timer set for ${mins} min` : 'Sleep timer off');
                    }}
                    className="h-8 rounded-lg border border-border text-xs font-medium hover:bg-[var(--hover)] cursor-pointer"
                  >
                    {mins === 0 ? 'Off' : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-5 py-2 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-medium">Bluetooth audio sync offset</span>
                <span className="font-mono tabular-nums">{prefs.audioOffsetMs > 0 ? `+${prefs.audioOffsetMs}` : prefs.audioOffsetMs} ms</span>
              </div>
              <input
                type="range"
                min={-300}
                max={300}
                step={25}
                value={prefs.audioOffsetMs}
                onChange={(e) => setPref('audioOffsetMs', Number(e.target.value))}
                className="w-full accent-[var(--coral)] cursor-pointer"
              />
            </div>

            <hr className="my-2 border-border" />

            <button
              type="button"
              onClick={() => setVideoSettingsPage('app')}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Settings className="h-5 w-5 shrink-0" />
              <span className="flex-1">
                <b className="block text-[15px] font-medium">App &amp; emoji bar settings</b>
                <small className="block text-xs text-muted-foreground">Theme, data saver, audio &amp; emoji customization</small>
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
        )}

        {videoSettingsPage === 'speed' && (
          <div className="pb-3">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-3 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            {SPEEDS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  send({ type: 'rate', rate: r });
                  setVideoSettingsOpen(false);
                }}
                className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
              >
                <Check className={`h-5 w-5 text-[var(--coral)] ${(roomState?.rate || 1) === r ? 'opacity-100' : 'opacity-0'}`} />
                <span className="text-[15px]">{r === 1 ? 'Normal' : `${r}×`}</span>
              </button>
            ))}
          </div>
        )}

        {videoSettingsPage === 'cc' && (
          <div className="pb-3">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-3 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            {isYouTube ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setYtCaptionLang(null);
                    ytRef.current?.setCaptionLang(null);
                    setVideoSettingsOpen(false);
                  }}
                  className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
                >
                  <Check className={`h-5 w-5 text-[var(--coral)] ${ytCaptionLang === null ? 'opacity-100' : 'opacity-0'}`} />
                  <span className="text-[15px]">Off</span>
                </button>
                {(ytCaptionTracks.length > 0 ? ytCaptionTracks : [{ languageCode: 'en', displayName: 'English / Auto' }]).map((tr) => (
                  <button
                    key={tr.languageCode}
                    type="button"
                    onClick={() => {
                      setYtCaptionLang(tr.languageCode);
                      ytRef.current?.setCaptionLang(tr.languageCode);
                      setVideoSettingsOpen(false);
                    }}
                    className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
                  >
                    <Check className={`h-5 w-5 text-[var(--coral)] ${ytCaptionLang === tr.languageCode ? 'opacity-100' : 'opacity-0'}`} />
                    <span className="text-[15px]">{tr.displayName}</span>
                  </button>
                ))}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => { setActiveCaption(-1); setVideoSettingsOpen(false); }}
                  className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
                >
                  <Check className={`h-5 w-5 text-[var(--coral)] ${activeCaption < 0 ? 'opacity-100' : 'opacity-0'}`} />
                  <span className="text-[15px]">Off</span>
                </button>
                {subtitleTracks.length === 0 ? (
                  <p className="px-5 py-3 text-xs text-muted-foreground">No caption tracks found for this video.</p>
                ) : (
                  subtitleTracks.map((tr, i) => (
                    <button
                      key={tr.src}
                      type="button"
                      onClick={() => { setActiveCaption(i); setVideoSettingsOpen(false); }}
                      className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
                    >
                      <Check className={`h-5 w-5 text-[var(--coral)] ${activeCaption === i ? 'opacity-100' : 'opacity-0'}`} />
                      <span className="text-[15px]">{tr.label}</span>
                    </button>
                  ))
                )}
                <div className="px-5 pt-2">
                  <Button size="sm" variant="secondary" className="w-full" onClick={() => subFileInputRef.current?.click()}>
                    <Upload className="h-3.5 w-3.5" /> Load local .srt or .vtt file
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {videoSettingsPage === 'ccSize' && (
          <div className="pb-3">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-3 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            {(Object.entries(CC_LABELS) as Array<[CaptionSize, string]>).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => { setPref('ccSize', k); setVideoSettingsOpen(false); }}
                className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
              >
                <Check className={`h-5 w-5 text-[var(--coral)] ${prefs.ccSize === k ? 'opacity-100' : 'opacity-0'}`} />
                <span className="text-[15px]">{label}</span>
              </button>
            ))}
          </div>
        )}

        {videoSettingsPage === 'audio' && (
          <div className="pb-3">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-3 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <button
              type="button"
              onClick={() => { filmAudio.pick(0); setVideoSettingsOpen(false); }}
              className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Check className={`h-5 w-5 text-[var(--coral)] ${filmAudio.active === 0 ? 'opacity-100' : 'opacity-0'}`} />
              <span className="text-[15px]">{filmAudio.defaultLabel}</span>
            </button>
            {filmAudio.choices.map((tr, i) => (
              <button
                key={tr.src || tr.track!.number}
                type="button"
                onClick={() => { filmAudio.pick(i + 1); setVideoSettingsOpen(false); }}
                className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
              >
                <Check className={`h-5 w-5 text-[var(--coral)] ${filmAudio.active === i + 1 ? 'opacity-100' : 'opacity-0'}`} />
                <span className="text-[15px]">{tr.label}</span>
              </button>
            ))}
            <p className="px-5 pt-2 text-xs text-muted-foreground">
              Only you hear this. Another language can use more data, unless the film is saved on this device.
            </p>
          </div>
        )}

        {videoSettingsPage === 'app' && (
          <div className="pb-4">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-3 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-4 w-4" /> Back to video settings
            </button>

            <div className="px-5 pt-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Appearance</div>
            {([['system', 'Use device theme'], ['dark', 'Dark'], ['light', 'Light']] as Array<[ThemeChoice, string]>).map(([val, label]) => (
              <button key={val} type="button" onClick={() => setPref('theme', val)} className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer">
                <Check className={`h-5 w-5 text-[var(--coral)] ${prefs.theme === val ? 'opacity-100' : 'opacity-0'}`} />
                <span className="text-[15px]">{label}</span>
              </button>
            ))}

            <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">While watching</div>
            <div className="divide-y divide-border/50">
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Chat pop-ups</div>
                  <div className="text-xs text-muted-foreground">Show new messages over the film while chat is hidden</div>
                </div>
                <Switch checked={prefs.toasts} onCheckedChange={(v) => setPref('toasts', v)} aria-label="Chat pop-ups" />
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Floating reactions</div>
                  <div className="text-xs text-muted-foreground">Show animated emoji reactions over the video</div>
                </div>
                <Switch checked={prefs.reactions} onCheckedChange={(v) => setPref('reactions', v)} aria-label="Floating reactions" />
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Reaction edge effects</div>
                  <div className="text-xs text-muted-foreground">Subtle color glow around screen edges for ❤️ 💋 🔥 🎉</div>
                </div>
                <Switch checked={prefs.emojiEffects} onCheckedChange={(v) => setPref('emojiEffects', v)} aria-label="Reaction edge effects" />
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Cinema mode</div>
                  <div className="text-xs text-muted-foreground">Full-width film and dimmed surroundings on desktop (t)</div>
                </div>
                <Switch checked={prefs.cinema} onCheckedChange={(v) => setPref('cinema', v)} aria-label="Cinema mode" />
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Lower film while people talk</div>
                  <div className="text-xs text-muted-foreground">Gently lowers film volume during call speech</div>
                </div>
                <Switch checked={prefs.duck} onCheckedChange={(v) => setPref('duck', v)} aria-label="Lower film while people talk" />
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Wired headphones mode</div>
                  <div className="text-xs text-muted-foreground">Turns off echo-cancellation for crisp stereo on wired headphones (Bluetooth buds still drop to mono if using the buds’ mic)</div>
                </div>
                <Switch checked={prefs.headphones} onCheckedChange={(v) => setPref('headphones', v)} aria-label="Wired headphones mode" />
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <div className="text-[15px] font-medium">Keep Bluetooth stereo (use device mic)</div>
                  <div className="text-xs text-muted-foreground">Uses built-in phone/PC mic instead of Bluetooth headset mic so film audio stays stereo</div>
                </div>
                <Switch checked={prefs.avoidBluetoothMic} onCheckedChange={(v) => setPref('avoidBluetoothMic', v)} aria-label="Keep Bluetooth stereo" />
              </div>
            </div>

            <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">On-screen emoji bar</div>
            <div className="px-5 py-2 space-y-2.5">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Size</span>
                <SegmentedControl<EmojiBarSize>
                  value={prefs.emojiBarSize}
                  onChange={(v) => setPref('emojiBarSize', v)}
                  options={[
                    { value: 'sm', label: 'Compact' },
                    { value: 'md', label: 'Normal' },
                    { value: 'lg', label: 'Large' },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Opacity</span>
                <SegmentedControl<EmojiBarOpacity>
                  value={prefs.emojiBarOpacity}
                  onChange={(v) => setPref('emojiBarOpacity', v)}
                  options={[
                    { value: 'subtle', label: 'Subtle' },
                    { value: 'medium', label: 'Medium' },
                    { value: 'solid', label: 'Solid' },
                  ]}
                />
              </div>
            </div>

            <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Data usage</div>
            {DATA_MODE_OPTIONS.map((opt) => (
              <button key={opt.value} type="button" onClick={() => setPref('dataMode', opt.value)} className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer">
                <Check className={`h-5 w-5 text-[var(--coral)] shrink-0 ${prefs.dataMode === opt.value ? 'opacity-100' : 'opacity-0'}`} />
                <div className="min-w-0">
                  <div className="text-sm font-medium">{opt.label}</div>
                  <div className="text-xs text-muted-foreground">{opt.desc(deviceSaveData())}</div>
                </div>
              </button>
            ))}

            {(() => {
              // Every emoji slot can be changed: the reaction row and the rest of the on-screen bar.
              const slots = allEmojiSlots(prefs);
              const slotBtn = (em: string, i: number) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setEmojiSlot(emojiSlot === i ? null : i)}
                  aria-label={`Slot ${i + 1}: ${em}`}
                  aria-pressed={emojiSlot === i}
                  className={`grid h-10 w-10 place-items-center rounded-lg text-2xl bg-[var(--chip)] cursor-pointer ${
                    emojiSlot === i ? 'ring-2 ring-foreground' : ''
                  }`}
                >
                  {em}
                </button>
              );
              return (
                <>
                  <div className="px-5 pt-4 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Your reactions row</div>
                  <div className="flex flex-wrap justify-center gap-1.5 px-5 py-2">
                    {slots.slice(0, emojiRow.length).map((em, i) => slotBtn(em, i))}
                  </div>
                  <div className="px-5 pt-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">More on the on-screen bar</div>
                  <div className="flex flex-wrap justify-center gap-1.5 px-5 py-2">
                    {slots.slice(emojiRow.length).map((em, i) => slotBtn(em, emojiRow.length + i))}
                  </div>
                </>
              );
            })()}
            {emojiSlot !== null && (
              <div className="space-y-2 px-5 pt-1">
                <div className="grid grid-cols-8 gap-1 max-h-40 overflow-y-auto">
                  {EMOJI_CHOICES.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        saveEmojiSlot(emojiSlot, ch);
                        setEmojiSlot(null);
                      }}
                      className="grid h-9 place-items-center rounded-lg text-xl hover:bg-[var(--hover)] cursor-pointer"
                    >
                      {ch}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input
                    placeholder="Or paste any emoji"
                    value={customEmojiText}
                    onChange={(e) => setCustomEmojiText(e.target.value)}
                  />
                  <Button
                    className="h-10 shrink-0"
                    onClick={() => {
                      const valid = oneEmoji(customEmojiText);
                      if (!valid) return toast.error('Enter a single emoji');
                      saveEmojiSlot(emojiSlot, valid);
                      setCustomEmojiText('');
                      setEmojiSlot(null);
                    }}
                  >
                    Set
                  </Button>
                </div>
              </div>
            )}
            <div className="flex justify-end px-5 pt-2">
              <Button variant="secondary" size="sm" onClick={() => { setPref('emojis', null); setPref('extraEmojis', null); setEmojiSlot(null); }}>Reset emojis</Button>
            </div>
          </div>
        )}
      </Sheet>

      {/* SHEET 6: Saved Films P2P Picker (stream downloaded films even when Drive is down!) */}
      <Sheet open={savedPickerOpen} onClose={() => setSavedPickerOpen(false)} title="Share a downloaded film (P2P)" subtitle="Streams straight from this device to everyone in the room.">
        <div className="space-y-2 px-4 pb-4 max-h-[60vh] overflow-y-auto">
          {savedFilms.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground space-y-3">
              <p>No downloaded films on this device yet.</p>
              <Button size="sm" variant="secondary" onClick={() => { setSavedPickerOpen(false); p2pFileInputRef.current?.click(); }}>
                <HardDriveUpload className="h-4 w-4" /> Pick a file from device
              </Button>
            </div>
          ) : (
            savedFilms.map((sf) => (
              <div key={sf.name} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{sf.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {sf.pct >= 100 ? 'Ready offline' : `${sf.pct}% downloaded`}
                  </div>
                </div>
                <Button size="sm" disabled={sf.pct < 100} onClick={() => void startSavedP2p(sf)}>
                  <Radio className="h-3.5 w-3.5" /> Stream P2P
                </Button>
              </div>
            ))
          )}
        </div>
      </Sheet>

      {keyboardHelpFits && keyboardHelp === 'guide' && (
        <KeyboardGuide onClose={() => setKeyboardHelp(null)} onShowSpot={() => setKeyboardHelp('spot')} />
      )}

      {/* SHEET 7: Keyboard Shortcuts */}
      <Sheet open={keysOpen} onClose={() => setKeysOpen(false)} title="Keyboard shortcuts">
        <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-5 pb-4 text-sm">
          {[
            ['k / Space', 'Play or pause'],
            ['j / l', 'Back or forward 10 seconds'],
            ['← / →', 'Back or forward 5 seconds'],
            ['< / >', 'Slower or faster (for everyone)'],
            ['c', 'Captions on or off'],
            ['m', 'Mute this device'],
            ['f', 'Fullscreen'],
            ['t', 'Cinema mode'],
            ['i', 'Mini player inside Sang'],
            ['p', 'Picture-in-picture (floats over other apps)'],
            ['Shift C', 'Show or hide chat'],
            ['r', 'Reactions bar'],
            ['Shift 1–8', 'Send reaction 1–8'],
            ['/', 'Search library'],
            ['?', 'This list'],
          ].map(([k, desc]) => (
            <React.Fragment key={k}>
              <kbd className="justify-self-start rounded border border-border bg-[var(--chip)] px-2 py-0.5 font-mono text-xs">
                {k}
              </kbd>
              <span className="text-muted-foreground">{desc}</span>
            </React.Fragment>
          ))}
        </div>
      </Sheet>
      </>
      )}
      </main>
    </div>
  );
}
