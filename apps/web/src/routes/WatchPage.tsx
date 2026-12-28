import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Hls from 'hls.js';
import {
  ALargeSmall,
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  Bluetooth,
  Cast,
  Check,
  CircleCheck,
  ChevronDown,
  ChevronRight,
  Captions,
  Copy,
  Archive,
  Download,
  FileDown,
  EarOff,
  FastForward,
  Gauge,
  GripHorizontal,
  GripVertical,
  HardDriveUpload,
  Headphones,
  Home,
  Info,
  Keyboard,
  Link2,
  LoaderCircle,
  ListPlus,
  ListVideo,
  Lock,
  LogOut,
  Maximize,
  Maximize2,
  Menu,
  MessageSquare,
  MicOff,
  Minimize,
  Moon,
  Pause,
  Phone,
  PhoneOff,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Radio,
  RectangleHorizontal,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  Monitor,
  Share2,
  Shield,
  SmilePlus,
  Trash2,
  Unlock,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EMOJI_CHOICES,
  EMOJI_FX,
  formatBytes,
  formatClock,
  oneEmoji,
  tidyTitle,
  type ChatMessage,
  type LibrarySource,
  type MovieItem,
} from '@sang/core';
import { api } from '@/lib/api';
import {
  emojiBarLook,
  myBar,
  EFFECTS_NOTE,
  resetBar,
  usePrefs,
  type CaptionSize,
  type EmojiBarOpacity,
  type EmojiBarSize,
  type ThemeChoice,
} from '@/lib/prefs';
import { Ring, RingNumber } from '@/components/DownloadButton';
import { createUnifiedCall, detectAudioHardware, lastCall, rememberCall, type CallStatus } from '@/lib/call';
import { CATCH_UP_S, createStallReporter, jumpPast } from '@/lib/filmStall';
import { createStrainWatch } from '@/lib/filmStrain';
import { createEmojiFx } from '@/lib/emojiFx';
import { createEmojiStage } from '@/lib/emojiStage';
import { seekMarks, withReaction, type FilmMarks } from '@/lib/marks';
import { useUnlockHint } from '@/lib/useUnlockHint';
import { createFilmSaver, findSavedFilmForMedia, savedLayer, holdFilm, isDriveUrl, listSavedFilms, primeFilm, readSavedFilmBlob, watchFilm, type SavedFilmEntry, type SaveStatus } from '@/lib/saver';
import { createP2pVideo, type P2pVideoStatus } from '@/lib/p2pVideo';
import { checkDriveMedia, getPreparedFilm, prepareDriveFilm, PrepareError, preparedTracks } from '@/lib/prepare';
import { followClock, useFilmAudio, type AudioClock } from '@/lib/useFilmAudio';
import { itemFromKey, useLibrary, videoRouteId } from '@/lib/media';
import { queueMessage, takePlayAll } from '@/lib/playAll';
import { keyOfLink, nextInFolder } from '@/lib/queue';
import { pageBeforeWatch } from '@/lib/lastPage';
import { roomSocket } from '@/lib/roomSocket';
import { pickTv, setTvSound, tvSound } from '@/lib/cast';
import { useCast } from '@/lib/useCast';
import { copySaid, saveCopyAsFile } from '@/lib/copies';
import { SaveButton, SaveVideoSheet } from '@/components/SaveVideoSheet';
import { opensHere } from '@/lib/opensHere';
import { isSolo, takeCarried } from '@/lib/soloRoom';
import { WatchTogetherSheet } from '@/components/WatchTogetherSheet';
import { subtitleFileToVttUrl } from '@/lib/subtitles';
import { useBars } from '@/lib/bars';
import { YouTubeController, type YtCaptionTrack } from '@/lib/youtube';
import { LEVEL_LABEL, LEVEL_TEXT, roomLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { RoomLibrariesPicker } from '@/components/library/RoomLibraries';
import { linkKind } from '@/components/library/linkKind';
import { SaveToPlaylistSheet } from '@/components/library/SaveToPlaylistSheet';
import { ChatReacts } from '@/components/room/ChatReacts';
import { HoldEmoji } from '@/components/room/HoldEmoji';
import { AddVideosSheet } from '@/components/room/AddVideosSheet';
import { NextInQueue, QueuePanel } from '@/components/room/QueuePanel';
import { openLayer, useBackLayer } from '@/lib/backLayer';
import { EDGE, useSideSwipe } from '@/lib/sideSwipe';
import { MenuSheet } from '@/components/library/MenuSheet';
import { SaveQueueSheet } from '@/components/room/SaveQueueSheet';
import { Avatar } from '@/components/Avatar';
import { CallBubblesLayer } from '@/components/CallBubblesLayer';
import {
  LibraryFilled,
  ListVideoFilled,
  MessageSquareFilled,
  MicFilled,
  PictureInPictureFilled,
  RectangleHorizontalFilled,
  SmileFilled,
} from '@/components/icons';
import { InstallButton } from '@/components/InstallButton';
import { NoiseCancelSetting } from '@/components/NoiseCancelSetting';
import { ReactionsSetup } from '@/components/ReactionsSetup';
import { KeyboardGuide, KeyboardSpot } from '@/components/KeyboardGuide';
import { useShell } from '@/components/ShellContext';
import { Button } from '@/components/ui/button';
import { Input, SegmentedControl, Sheet, Switch } from '@/components/ui/primitives';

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
// After the film dropped frames, this device shows reactions the light way for this long.
const LIGHT_MS = 60_000;
// Typing is told to the others at most this often, and shown a little longer.
const TYPING_MS = 3000;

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

export interface WatchPageProps {
  roomId: string;
  play?: string;
  link?: string;
  title?: string;
  t?: number;
  launchNonce?: number;
  minimized?: boolean;
}

/** A line in the video settings: every icon, name, value and arrow in the same place, and what it sets under its name. */
function SettingRow({ icon: Icon, label, value, more, onClick, children }: { icon: LucideIcon; label: string; value: string; more?: boolean; onClick?: () => void; children?: ReactNode }) {
  const line = (
    <>
      <Icon className="h-5 w-5 shrink-0" />
      <span className="shrink-0 text-[15px] font-medium">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-sm tabular-nums text-muted-foreground">{value}</span>
      <ChevronRight className={`-ml-2 -mr-1 h-4 w-4 shrink-0 text-muted-foreground ${more ? '' : 'invisible'}`} />
    </>
  );
  const cls = 'flex h-[44px] w-full items-center gap-4 px-5 text-left';
  if (onClick) return <button type="button" onClick={onClick} className={`${cls} cursor-pointer hover:bg-[var(--hover)]`}>{line}</button>;
  return (
    <div>
      <div className={cls}>{line}</div>
      {children && <div className="pb-2.5 pl-14 pr-5">{children}</div>}
    </div>
  );
}

const COMPANION_SRC = 'companion';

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
  const router = useRouter();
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
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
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
  // Paused on this device only while the room plays: said on screen, so nobody wonders.
  const [localPaused, setLocalPausedState] = useState(false);
  const setLocalPause = useCallback((on: boolean) => {
    localPauseRef.current = on;
    setLocalPausedState(on);
  }, []);
  const prepBlobUrlRef = useRef<string | null>(null);
  // A saved film playing from its own file: the 7-day cleanup leaves it meanwhile.
  const heldFilmRef = useRef<(() => void) | null>(null);
  const holdSaved = useCallback((hold: (() => void) | null) => {
    heldFilmRef.current?.();
    heldFilmRef.current = hold;
  }, []);
  const prepTracksRef = useRef<number[] | null>(null);
  const autoRetrySrcRef = useRef<{ src: string; count: number }>({ src: '', count: 0 });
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
  const mouseClickTimerRef = useRef(0);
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
  // The queue opens over the chat. Closing it puts the chat back as it was.
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueMenu, setQueueMenu] = useState(false);
  const chatBeforeQueueRef = useRef(true);
  const toggleChatRef = useRef<() => void>(() => {});
  const toChatRef = useRef(false); // Add videos closes to show the chat
  const [savingQueue, setSavingQueue] = useState(false);
  // Upright fullscreen: the chat on its way down.
  const [chatLeaving, setChatLeaving] = useState(false);

  // Player state
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const loudRef = useRef(1); // the last volume that could be heard
  if (volume > 0) loudRef.current = volume;
  // Volume at nothing is muted too, and unmuting brings back what it was.
  const silent = muted || volume === 0;
  const toggleSound = useCallback(() => {
    setMuted(!silent);
    if (silent) setVolume(loudRef.current);
  }, [silent]);
  const [controlsShown, setControlsShown] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [holding2x, setHolding2x] = useState(false);
  const [screenLocked, setScreenLocked] = useState(false);
  const unlockHint = useUnlockHint();
  const [fillMode, setFillMode] = useState(false);
  const [videoScale, setVideoScale] = useState(1);
  const [videoPan, setVideoPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pullY, setPullY] = useState(0);
  const [gesturePill, setGesturePill] = useState('');
  // Holding the sound button: the call isn't heard on this device. Nobody is told.
  const [deaf, setDeaf] = useState(false);
  const soundHoldRef = useRef({ timer: 0, held: false });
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
  const [saveOpen, setSaveOpen] = useState(false); // the ways to save what's playing
  const askedCopyRef = useRef(''); // the film this person asked Sang to save
  const { canManage: canSaveToPlaylist, hosted: hostedSang, add: addToLibrary, videos: libVideos, shared: libShared } = useLibrary();
  // A link pasted to play is kept in the Library: by the server on the hosted
  // Sang, and on the PC's (which has no accounts) in this device's own list.
  const keepPastedRef = useRef<(link: string, title?: string) => void>(() => {});
  keepPastedRef.current = (link, title) => {
    // The hosted Sang keeps what's played by itself; only a name typed here has to be told.
    if (canSaveToPlaylist && (!hostedSang || (title && ['youtube', 'drive_file', 'link'].includes(linkKind(link) || '')))) void addToLibrary(link, title).catch(() => { /* there already, or not a video link: the room says so */ });
  };
  const [roomLibsOpen, setRoomLibsOpen] = useState(false); // which playlists it shares
  const [savingLibs, setSavingLibs] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [topSearch, setTopSearch] = useState('');

  // The reactions row in the chat outside fullscreen. In fullscreen one setting
  // (prefs.emojiRow) covers both places: the bar over the video and the chat's row.
  const [chatEmojiOpen, setChatEmojiOpen] = useState(false);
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
  const lightUntilRef = useRef(0);
  // Where in this film people reacted (lib/marks.ts).
  const [marks, setMarks] = useState<FilmMarks | null>(null);
  // Who is writing in the chat now, by id.
  const [typing, setTyping] = useState<Record<number, string>>({});
  const typingTimersRef = useRef<Record<number, number>>({});
  const typedAtRef = useRef(0);
  const nextIdRef = useRef(1);

  // Unified Call state (independent Voice & Video toggles; both off = call off)
  const [callState, setCallState] = useState<CallStatus>({
    joined: false,
    joining: false,
    cam: false,
    hasCam: false,
    mic: false,
    hushed: false,
    talking: false,
    error: '',
    speaking: new Set(),
    othersTalking: false,
    local: null,
    remote: new Map(),
  });

  const myIdRef = useRef<number | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const chatBeforeFsRef = useRef(true);
  const queueOpenRef = useRef(false);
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
  useEffect(() => { chatOpenRef.current = chatOpen; if (!chatOpen) { setQueueOpen(false); if (!isDesktop) setLibOpen(false); } }, [chatOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { queueOpenRef.current = queueOpen; if (!queueOpen) setUnread(0); }, [queueOpen]);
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

  const reactions = myBar(prefs);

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
  // The film on this device has nothing to play yet: said on screen, so it doesn't look paused.
  const [loadingHere, setLoadingHere] = useState(false);
  const [stall] = useState(() =>
    createStallReporter((loading) => {
      setLoadingHere(loading);
      send({ type: 'loading', loading, movie: roomStateRef.current?.movie });
    }),
  );
  useEffect(() => () => stall.reset(), [stall]);
  const [strain] = useState(createStrainWatch);

  // These are about the mic, so an open one takes them on at once.
  useEffect(() => { void callRef.current?.resetMic(); }, [prefs.headphones, prefs.avoidBluetoothMic, prefs.noiseCancel]);

  // Init Unified Call, Film Saver & Direct P2P Video once for the entire lifetime of this Watch session
  // (NEVER torn down on minimize/PiP — only when truly leaving the room!)
  useEffect(() => {
    const c = createUnifiedCall({
      send,
      onChange: (st) => setCallState(st),
      getHeadphones: () => prefsRef.current.headphones,
      getAvoidBluetoothMic: () => prefsRef.current.avoidBluetoothMic,
      getNoiseCancel: () => prefsRef.current.noiseCancel,
      onLeft: rememberCall,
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
      holdSaved(null);
      if (prepBlobUrlRef.current) {
        URL.revokeObjectURL(prepBlobUrlRef.current);
        prepBlobUrlRef.current = null;
      }
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      Object.values(typingTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, [send]);

  // Spawn INDIVIDUAL playful floating emojis (NO x5 batching!) + cooldown-throttled edge-only FX
  const fxCooldownRef = useRef<Record<string, number>>({});
  // Special effects for reactions sent fast, or by everyone at once.
  const emojiFxRef = useRef(createEmojiFx());
  const emojiStageRef = useRef<ReturnType<typeof createEmojiStage> | null>(null);
  const emojiLayer = useCallback((el: HTMLDivElement | null) => {
    emojiStageRef.current?.stop();
    emojiStageRef.current = el && createEmojiStage(el);
  }, []);
  const pushReaction = useCallback((emoji: string, who: string, from: number, size: number) => {
    if (!prefsRef.current.reactions) return;
    const light = Date.now() < lightUntilRef.current;
    if (!light && prefsRef.current.emojiEffects && !minimizedRef.current && emojiStageRef.current) {
      const people = (roomStateRef.current?.users || []).map((u) => u.id);
      const effects = emojiFxRef.current(emoji, from, people, Date.now(), size);
      for (const fx of effects) emojiStageRef.current.play(fx);
      if (size === 1 && effects.some((fx) => fx.kind === 'collect')) return; // in the bubble instead
    }
    if (!light && prefsRef.current.emojiEffects) {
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
      // Big ones keep to the sides, off the middle of the film.
      leftPct: size === 1 ? 10 + Math.random() * 80 : Math.random() < 0.5 ? 3 + Math.random() * 12 : 64 + Math.random() * 8,
      swayPx: (Math.random() > 0.5 ? 1 : -1) * (12 + Math.random() * 22),
      tiltDeg: (Math.random() > 0.5 ? 1 : -1) * (6 + Math.random() * 12),
      animCls,
      sizeScale: size === 3 ? 3.4 : size === 2 ? 2 : 0.9 + Math.random() * 0.32,
    };
    setFloats((prev) => [...prev.slice(light ? -5 : -23), item]);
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
      const rest = takePlayAll(launch.play);     // the rest of a playlist, as the queue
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
      const typed = (id: number) => {
        window.clearTimeout(typingTimersRef.current[id]);
        delete typingTimersRef.current[id];
        setTyping((cur) => (id in cur ? Object.fromEntries(Object.entries(cur).filter(([k]) => Number(k) !== id)) : cur));
      };
      if (t === 'welcome') {
        setMarks((msg.marks as FilmMarks | null) ?? null);
        flushPendingLaunch();
      } else if (t === 'chat') {
        const cm = msg as unknown as ChatMessage;
        if (cm.fromId) typed(cm.fromId);
        if (!solo && (!chatOpenRef.current || queueOpenRef.current) && cm.fromId !== myIdRef.current) {
          setUnread((u) => u + 1);
          if (prefsRef.current.toasts && !cm.system && cm.from && !minimizedRef.current) {
            const tid = nextIdRef.current++;
            setChatToasts((prev) => [...prev.slice(-2), { id: tid, from: cm.from!, text: cm.text }]);
            window.setTimeout(() => setChatToasts((cur) => cur.filter((x) => x.id !== tid)), 4500);
          }
        }
      } else if (t === 'react') {
        const emoji = String(msg.emoji || '');
        pushReaction(emoji, String(msg.from || ''), Number(msg.fromId) || 0, Number(msg.size) || 1);
        setMarks((cur) => withReaction(cur, msg.movie, msg.at, emoji));
      } else if (t === 'typing') {
        const id = Number(msg.fromId);
        setTyping((cur) => ({ ...cur, [id]: String(msg.from || '') }));
        window.clearTimeout(typingTimersRef.current[id]);
        typingTimersRef.current[id] = window.setTimeout(() => typed(id), TYPING_MS + 1500);
      } else if (t === 'library') {
        // Its playlists changed, or who may see them.
        void qc.invalidateQueries({ queryKey: ['movies', roomId] });
        void qc.invalidateQueries({ queryKey: ['room', roomId] });
      } else if (t === 'link-status') {
        const txt = String(msg.text || '');
        const maybe = msg.ok === false ? (msg.maybe as { url: string } | undefined) : undefined;
        if (maybe) {
          // The site turned Sang away, but it may let this browser in.
          void opensHere(maybe.url).then((yes) => {
            if (yes) send({ ...maybe, type: 'link', seen: true });
            else toast.error(txt);
          });
        } else if (msg.ok === false) {
          toast.error(txt);
          void qc.invalidateQueries({ queryKey: ['libraries'] });     // it may have a note now
        } else if (!msg.pending) {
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
      } else if (t === 'call-muted') {
        callRef.current?.hush();
        toast.info(`${String(msg.by || 'Someone')} muted you. Tap your circle and press the mic to talk again.`);
      } else if (t === 'call-cam-off') {
        callRef.current?.hushCam();
        toast.info(`${String(msg.by || 'Someone')} turned off your camera. Tap your circle to turn it back on.`);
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
  }, [roomId, Boolean(myName), pushReaction, flushPendingLaunch, send]);

  useEffect(() => {
    if (connState === 'missing') {
      toast.error(me?.hosted ? 'This room was deleted, or it’s private now' : 'This room no longer exists');
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      leaveWatch();
      void navigate({ to: '/' });
    } else if (connState === 'full') {
      // The server's message says so: show who's in it instead of an empty player.
      leaveWatch();
      void navigate({ to: '/rooms/$roomId', params: { roomId } });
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

  // Calls turned off here, by the admin or in the room's own rules: this device's
  // camera and mic go off too, also while they were still being asked for.
  const callsOff = roomState?.features?.calls === false;
  const chatOff = roomState?.features?.chat === false;
  useEffect(() => { if (callsOff && (callState.joined || callState.joining)) callRef.current?.leave(true); }, [callsOff, callState.joined, callState.joining]);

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
    if (p2pViewerRef.current || companionRef.current) return roomClockPos();
    const t = isYouTubeRef.current ? ytRef.current?.currentTime : videoRef.current?.currentTime;
    if (t === undefined || t === null) return roomStateRef.current?.pos ?? 0;
    return Math.max(0, t - audioOffsetSec());
  }, [roomClockPos, audioOffsetSec]);

  const getActiveDuration = useCallback(() => {
    if (companionRef.current) return tvLengthRef.current || roomStateRef.current?.length || roomStateRef.current?.p2p?.duration || 0;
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
  // A companion plays no film here: it keeps chat, reactions and the call, and
  // asks the room for nothing to load. The choice is this tab's, for this room.
  const companionKey = `sang-companion:${roomId}`;
  const readPick = () => (solo ? null : (sessionStorage.getItem(companionKey) as 'here' | 'companion' | null));
  const [companionPick, setCompanionPick] = useState(readPick);
  useEffect(() => { setCompanionPick(readPick()); }, [companionKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const companion = companionPick === 'companion';
  // On a TV: this device loads no film, but it's the one in the room for the TV.
  const tv = useCast({
    enabled: hostedSang && !companion && Boolean(me?.user),
    state: roomState,
    title: tidyTitle(roomState?.media?.title || roomState?.movie || '') || 'Film',
    clock: roomClockPos,
    onLoading: (loading, movie) => send({ type: 'loading', loading, movie }),
    onPress: (what, pos) => send({ type: what, pos }),
    onEnded: () => filmEndedRef.current(),
    onLength: (secs) => { tvLengthRef.current = secs; reportLength(secs); },
    onFailed: (why) => toast.error(why),
  });
  const onTv = tv.on;
  const tvLengthRef = useRef(0);
  const filmEndedRef = useRef<() => void>(() => {});
  useEffect(() => { tvLengthRef.current = 0; if (onTv) { setVideoError(''); setNeedsTap(false); } }, [onTv, roomState?.movie]);
  useEffect(() => {
    if (tv.tv && tv.why && roomState?.movie) toast.info(tv.why);
  }, [tv.tv, tv.why, roomState?.movie]);
  const playHere = !companion && !onTv;
  const companionRef = useRef(false);
  companionRef.current = !playHere;
  const pickCompanion = (pick: 'here' | 'companion') => {
    sessionStorage.setItem(companionKey, pick);
    setCompanionPick(pick);
  };
  useEffect(() => { roomSocket.setCompanion(companion); }, [companion, roomId]);
  // No video here to read the time from: the bar follows the room's clock.
  useEffect(() => {
    if (playHere) return;
    const tick = () => {
      if (!seekingRef.current) setCurrentTime(roomClockPos());
      setDuration(tvLengthRef.current || roomStateRef.current?.length || roomStateRef.current?.p2p?.duration || 0);
    };
    tick();
    const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
  }, [playHere, roomClockPos]);
  // Another device of mine got here first: ask once whether this one plays too.
  const askCompanion = !solo && companionPick === null && Boolean(me?.user) && myId !== null
    && Boolean(roomState?.users.some((u) => u.id < myId && u.name === me?.user?.name && !u.companion));
  const isP2p = playHere && Boolean(roomState?.p2p || roomState?.media?.kind === 'p2p');
  const isP2pHost = Boolean(isP2p && roomState?.p2p && myId !== null && roomState.p2p.hostId === myId);
  p2pViewerRef.current = isP2p && !isP2pHost;
  const mediaSrc = useMemo(() => {
    // A companion plays nothing, but its page still shows the player and its buttons.
    if (!playHere) return roomState?.movie || roomState?.media ? COMPANION_SRC : null;
    if (isP2p) return isP2pHost ? p2pLocalSrc : 'p2p-remote';
    if (!roomState?.movie && !roomState?.media) return null;
    const m = roomState.media;
    if (m?.src) return m.src;
    if (m?.url) return m.url;
    if (roomState.movie?.startsWith('yt:')) return `https://www.youtube.com/watch?v=${roomState.movie.slice(3)}`;
    if (roomState.movie) return `/media/${roomState.movie.split('/').map(encodeURIComponent).join('/')}`;
    return null;
  }, [playHere, isP2p, isP2pHost, p2pLocalSrc, roomState?.movie, roomState?.media]);

  // The player gave up. Whether it was the link, only the server can tell for
  // sure; if so it counts, and the Library says so once it keeps happening.
  const gaveUpOn = videoError && hostedSang && !isP2p ? roomState?.movie || '' : '';
  const isHls = !isP2p && Boolean(mediaSrc) && (roomState?.media?.kind === 'hls' || /\.m3u8(\?|$)/i.test(mediaSrc || ''));

  // Sang then makes a copy that plays, from its own connection to the link. The
  // room waits for whoever needs it, as for anyone still loading.
  const copy = roomState?.media?.copy;
  const canCopy = Boolean(roomState?.copies && !isP2p && !isHls && /^(link|url):/.test(roomState.movie || ''));
  // Anyone may ask for one, of a Drive video or a stream in pieces too. Those are never copied by themselves.
  const canSaveInSang = Boolean(roomState?.copies && !isP2p && /^(link|url|drive):/.test(roomState.movie || ''));
  const saveInSang = () => {
    askedCopyRef.current = roomState?.movie || '';
    send({ type: 'save-copy', movie: roomState?.movie });
    toast.success('Sang is saving it. You can keep watching');
  };
  useEffect(() => {
    if (!askedCopyRef.current || askedCopyRef.current !== roomState?.movie) return;
    if (copy?.state === 'ready') toast.success('Saved in Sang');
    else if (copy?.state === 'failed') toast.error(copy.error || 'Sang couldn’t save it');
    else return;
    askedCopyRef.current = '';
  }, [copy?.state, copy?.error, roomState?.movie]);
  const copyWanted = canCopy && navigator.onLine && copy?.state !== 'ready' ? gaveUpOn : '';
  const makingCopy = Boolean(copyWanted && copy?.state !== 'failed' && copy?.state !== 'part');
  useEffect(() => {
    if (copyWanted) send({ type: 'cant-play', movie: copyWanted });
  }, [copyWanted, send]);
  useEffect(() => {
    if (!makingCopy) return;
    send({ type: 'loading', loading: true, movie: gaveUpOn, prep: copy?.pct || 0 });
  }, [makingCopy, gaveUpOn, copy?.pct, send]);
  useEffect(() => {
    if (!makingCopy) return undefined;
    return () => send({ type: 'loading', loading: false, movie: gaveUpOn });
  }, [makingCopy, gaveUpOn, send]);

  const linkGone = gaveUpOn && !makingCopy ? gaveUpOn : '';
  useEffect(() => {
    if (!linkGone || !navigator.onLine) return;
    const link = roomStateRef.current?.media?.url;
    void api.checkVideo(linkGone.startsWith('link:') ? { link } : { movie: linkGone })
      .catch(() => { void qc.invalidateQueries({ queryKey: ['libraries'] }); });
  }, [linkGone, qc]);

  const ytId = useMemo(() => {
    if (!playHere) return null;
    const m = roomState?.media;
    if (m?.kind === 'youtube' || m?.kind === 'yt') {
      return m.videoId || m.id || ytIdFromUrl(m.url || mediaSrc);
    }
    if (roomState?.movie?.startsWith('yt:')) return roomState.movie.slice(3);
    return ytIdFromUrl(mediaSrc);
  }, [playHere, roomState?.media, roomState?.movie, mediaSrc]);
  const isYouTube = Boolean(ytId);

  // In the dark theme, soft light in the blank bars beside the video, or around it when it has none.
  const bars = useBars(videoRef);
  const lit = Boolean(mediaSrc) && !minimized && !onTv && !companion;
  const barLight = lit && !isYouTube && !fillMode && videoScale <= 1.01 && (bars.side > 0 || bars.top > 0);
  useEffect(() => { isYouTubeRef.current = isYouTube; }, [isYouTube]);

  // Tell the room how long the film is, for devices that don't play it.
  const reportLength = useCallback((secs: number) => {
    const st = roomStateRef.current;
    if (!st?.movie || st.length != null || !(secs > 0) || !Number.isFinite(secs) || isSolo(roomId)) return;
    send({ type: 'length', movie: st.movie, secs });
  }, [send, roomId]);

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
      roomName: solo ? 'Solo' : roomState?.room?.name || roomMeta?.name || roomId,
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
    roomState?.room?.name,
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

  const filmKey = !playHere
    ? null
    : isP2p
      ? (isP2pHost ? p2pLocalSrc : roomState?.movie || 'p2p-remote')
      : (ytId ? `yt:${ytId}` : roomState?.movie || mediaSrc || null);
  const getAudioClock = useCallback((): AudioClock | null => {
    if (isYouTubeRef.current) {
      const yt = ytRef.current;
      return yt?.isReady
        ? {
            currentTime: yt.currentTime,
            playbackRate: yt.playbackRate,
            paused: yt.paused,
            buffering: yt.buffering,
            seeking: seekingRef.current,
          }
        : null;
    }
    const vid = videoRef.current;
    if (!vid || p2pViewerRef.current) return null;
    return {
      currentTime: vid.currentTime,
      playbackRate: vid.playbackRate,
      paused: vid.paused,
      buffering: vid.readyState < 3,
      seeking: vid.seeking || seekingRef.current,
    };
  }, []);
  const sidecarAudio = useMemo(() => roomState?.media?.audioTracks || [], [roomState?.media]);
  const filmAudio = useFilmAudio({
    videoRef,
    audioRef: altAudioRef,
    src: isYouTube || !playHere || (isP2p && !isP2pHost) || roomState?.media?.kind === 'hls' || /\.m3u8(\?|$)/i.test(mediaSrc || '') ? null : mediaSrc,
    filmKey,
    sidecars: sidecarAudio,
    preparedUrlRef: prepBlobUrlRef,
    preparedTracksRef: prepTracksRef,
    getClock: getAudioClock,
    externalClock: isYouTube,
  });
  const filmAudioOffsetRef = useRef(0);
  const filmAudioSeparateRef = useRef(false);
  filmAudioOffsetRef.current = filmAudio.offsetMs;
  filmAudioSeparateRef.current = filmAudio.separate;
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
        if (dur > 0) { setDuration(dur); reportLength(dur); }
        setBufferedPct(buf);
        if (altAudioRef.current && filmAudioSeparateRef.current && ytRef.current) {
          followClock(
            altAudioRef.current,
            {
              currentTime: ct,
              playbackRate: ytRef.current.playbackRate,
              paused: ytRef.current.paused,
              buffering: ytRef.current.buffering,
              seeking: seekingRef.current,
            },
            filmAudioOffsetRef.current,
          );
        }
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
          holdSaved(holdFilm(key));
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
        holdSaved(holdFilm(key));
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
    if (!vid || isYouTube || !mediaSrc || !playHere || (isP2p && !isP2pHost)) {
      prepAbortRef.current?.abort();
      setPrepStatus(null);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (!isP2p) loadedSrcRef.current = null;
      if (!isP2p) saverRef.current?.stop();
      // Turned into a companion with a film already loaded: let it go.
      if (vid && !playHere && (vid.getAttribute('src') || vid.srcObject)) {
        vid.pause();
        vid.srcObject = null;
        vid.removeAttribute('src');
        vid.load();
        send({ type: 'loading', loading: false, movie: roomStateRef.current?.movie });
      }
      return;
    }
    if (loadedSrcRef.current === mediaSrc) return;
    loadedSrcRef.current = mediaSrc;
    if (!isP2p) holdSaved(null);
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
    if (!isP2p && roomState?.media?.prepare && (roomState.media.kind === 'drive' || (roomState.media.kind === 'direct' && !roomState.media.copy))) {
      const prepKey = roomState.media.version || roomState.movie || mediaSrc;
      void runDrivePrepare(mediaSrc, prepKey, title, roomState.media.size);
      return;
    }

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
      // A copy that stopped partway isn't the film: nothing of it is kept here.
      if (!isHls && !isP2p && roomState?.movie && (roomState.media?.copy?.until ?? null) === null) {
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
    playHere,
    roomState?.media?.kind,
    roomState?.media?.prepare,
    roomState?.media?.version,
    roomState?.media?.size,
    roomState?.media?.title,
    roomState?.movie,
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
      if (altAudioRef.current && filmAudioSeparateRef.current) {
        followClock(
          altAudioRef.current,
          {
            currentTime: yt.currentTime,
            playbackRate: yt.playbackRate,
            paused: !st.running || yt.paused,
            buffering: yt.buffering,
            seeking: userSeeking,
          },
          filmAudioOffsetRef.current,
        );
      }
      return;
    }

    const vid = videoRef.current;
    if (!vid) return;
    const dur = vid.duration;
    const hasDur = Number.isFinite(dur) && dur > 0;
    const atEnd = hasDur && target >= dur - 0.5;
    if (vid.readyState >= 1 && !userSeeking && !vid.seeking) {
      // Up to 2 s off while playing (after a short stall, say), or while the room
      // waits for someone: speed up or slow down a little until caught up. Further
      // off (or paused): jump.
      const drift = vid.currentTime - (hasDur ? Math.min(dur, target) : target);
      if (Math.abs(drift) > jumpPast(st)) {
        if (Math.abs(drift) <= CATCH_UP_S) stall.smallJump();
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
    if (altAudioRef.current && filmAudioSeparateRef.current) {
      followClock(
        altAudioRef.current,
        {
          currentTime: vid.currentTime,
          playbackRate: vid.playbackRate,
          paused: vid.paused,
          buffering: vid.readyState < 3,
          seeking: vid.seeking || userSeeking,
        },
        filmAudioOffsetRef.current,
      );
    }
  }, [roomClockPos, audioOffsetSec, stall]);

  useEffect(() => {
    // A new room state is the room speaking: it outranks a pause made on this device.
    setLocalPause(false);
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
      // This film isn't ready to play but never said so (a stall with no `waiting`): tell the room, so it waits.
      if (v && v.currentSrc && !v.error && !seekingRef.current && v.readyState < 3 && !v.ended) stall.notReady(v);
      // Too busy to show the film: the call's pictures come slower, so the film doesn't.
      if (v && !v.paused && document.visibilityState === 'visible') {
        const q = v.getVideoPlaybackQuality?.();
        if (q && strain.sample(q.droppedVideoFrames, q.totalVideoFrames)) {
          callRef.current?.easeVideo();
          lightUntilRef.current = Date.now() + LIGHT_MS;
        }
      } else strain.reset();
      if (v && v.currentSrc && !Number.isFinite(v.duration)) return;
      syncPlayer();
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setLocalPause(false);
        syncPlayer();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [syncPlayer, stall, strain]);

  // The <video> paused or played on its own (system picture-in-picture, Android's
  // media notification, a headset button): bring it back in line with the room.
  const onNativePlayPause = useCallback(() => {
    const st = roomStateRef.current;
    const vid = videoRef.current;
    if (!st || !vid || isYouTubeRef.current || p2pViewerRef.current) return;
    if (vid.paused === !st.running) {
      if (!vid.paused) setLocalPause(false);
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
      setLocalPause(true);
      return;
    }
    setLocalPause(false);
    syncPlayer();
  }, [syncPlayer, send, getActiveDuration, roomClockPos]);

  // Apply volume & film ducking (drives both <video>, YouTube, and separate audio!)
  useEffect(() => {
    const duckMult = prefs.duck && callState.othersTalking && !deaf ? 0.5 : 1;
    const effVol = Math.max(0, Math.min(1, volume * duckMult));
    const alt = altAudioRef.current;
    if (alt) {
      alt.muted = muted || (isYouTube && osPip);
      alt.volume = effVol;
    }
    if (isYouTube) {
      // While it plays in its own small window or with separate audio, YouTube stays quiet.
      ytRef.current?.setVolume(effVol, muted || osPip || filmAudio.separate);
      return;
    }
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = muted || filmAudio.separate;
    vid.volume = effVol;
  }, [isYouTube, ytReadyTick, osPip, muted, volume, prefs.duck, callState.othersTalking, deaf, filmAudio.separate]);

  // The sound buttons are the TV's while it plays there, starting from how loud it is.
  const soundBeforeTvRef = useRef<{ volume: number; muted: boolean } | null>(null);
  useEffect(() => {
    if (onTv && !soundBeforeTvRef.current) {
      soundBeforeTvRef.current = { volume, muted };
      const s = tvSound();
      setVolume(s.volume);
      setMuted(s.muted);
    } else if (onTv) setTvSound(volume, muted);
    else if (soundBeforeTvRef.current) {
      setVolume(soundBeforeTvRef.current.volume);
      setMuted(soundBeforeTvRef.current.muted);
      soundBeforeTvRef.current = null;
    }
  }, [onTv, volume, muted]);

  const pressTv = () => {
    if (tv.tv) tv.stop();
    else if (tv.why && roomState?.movie) toast.info(tv.why);
    else if (!tv.found) toast.info('No TV found. It needs Google Cast (a Chromecast, or a TV with it built in) and the same Wi-Fi as this device.', { duration: 8_000 });
    else void pickTv();
  };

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

  // Back leaves upright fullscreen for the room, not the room itself.
  const vfsLayerRef = useRef<(() => void) | null>(null);
  const exitFsRef = useRef<(() => Promise<void>) | null>(null);

  const enterVerticalFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!verticalFsRef.current) {
      vfsLayerRef.current = openLayer(() => { vfsLayerRef.current = null; void exitFsRef.current?.(); });
    }
    setVerticalFs(true);
    verticalFsRef.current = true;
    // Just the video to begin with: no controls until a tap, and the chat closed.
    setControlsShown(false);
    setChatLeaving(false);
    setChatOpen(false);
    if (el && !document.fullscreenElement) {
      try {
        await el.requestFullscreen();
        if (window.matchMedia('(pointer: coarse)').matches) await lockOrientation('portrait');
      } catch {
        /* CSS .is-vertical-fs fallback handles full-viewport vertical fullscreen cleanly */
      }
    }
  }, [lockOrientation]);

  const exitAnyFullscreen = useCallback(async () => {
    lastFsExitAtRef.current = Date.now();
    setVerticalFs(false);
    verticalFsRef.current = false;
    if (!window.matchMedia('(min-width: 1000px) and (min-height: 560px)').matches) {
      setChatOpen(true);
    }
    vfsLayerRef.current?.();
    vfsLayerRef.current = null;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      try { screen.orientation?.unlock?.(); } catch {}
      setFillMode(false);
      setVideoScale(1);
      setVideoPan({ x: 0, y: 0 });
    }
  }, []);

  exitFsRef.current = exitAnyFullscreen;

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
      setLocalPause(false);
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

  // The film is over, here or on the TV.
  filmEndedRef.current = () => {
    // That's as far as the copy goes, not the end of the film.
    if ((roomStateRef.current?.media?.copy?.until ?? null) !== null) {
      send({ type: 'pause', pos: (onTv ? tvLengthRef.current : videoRef.current?.duration) || duration });
      toast.info('That’s as far as the copy goes. Paste a new link to the same film to carry on.', { duration: 10_000 });
      return;
    }
    if (syncedQueue.length > 0 && !isP2p) {
      // id: the server ignores it if someone else already moved the queue on.
      send({ type: 'queue-play-next', after: roomStateRef.current?.movie, id: syncedQueue[0]!.id });
      return;
    }
    send({ type: 'pause', pos: (onTv ? tvLengthRef.current : videoRef.current?.duration) || duration });
    if (upNext) setEndedPrompt(true);
  };

  // Smooth Minimize to Floating PiP (NEVER unmounts <video>, YT.Player, or WebRTC call!)
  const enterMiniPlayer = useCallback(() => {
    if (document.fullscreenElement || verticalFsRef.current) {
      void exitAnyFullscreen();
    }
    if (!mediaSrc && !callState.joined) {
      leaveWatch();
      router.history.push(pageBeforeWatch());
      return;
    }
    router.history.push(pageBeforeWatch());
  }, [mediaSrc, callState.joined, exitAnyFullscreen, leaveWatch, navigate, router]);

  const handleLeaveRoom = useCallback(() => {
    setMenuOpen(false);
    if (document.fullscreenElement || verticalFsRef.current) {
      void exitAnyFullscreen();
    }
    leaveWatch();
    void navigate({ to: '/' });
  }, [exitAnyFullscreen, leaveWatch, navigate]);

  // A download asked for by hand. Where Sang can't keep the film on this device
  // (the site doesn't let a page read it, say), the browser downloads it instead.
  const canDownload = playHere && Boolean(mediaSrc) && !isYouTube && !isP2p && !isHls && (roomState?.media?.copy?.until ?? null) === null;
  const askedRef = useRef<{ src: string; title: string; timer: number; told?: boolean } | null>(null);
  const unsavableRef = useRef<string | null>(null);
  const browserDownload = (src: string, title: string) => {
    const go = () => {
      const u = new URL(src, location.href);
      const drive = isDriveUrl(src) ? u.pathname.split('/').pop() : null;
      const a = document.createElement('a');
      a.href = drive ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(drive)}` : u.href;
      a.rel = 'noopener';
      if (u.origin === location.origin) a.download = title;
      else a.target = '_blank';
      a.click();
      toast.success(`Your browser is downloading "${title}"`, u.origin === location.origin || drive ? undefined : { description: 'If it plays instead, choose Download in its ⋮ menu.' });
    };
    // A page may open a download only right after a tap.
    if (navigator.userActivation?.isActive === false) toast.info('Sang can’t save this one itself', { action: { label: 'Download it', onClick: go }, duration: 12_000 });
    else go();
  };
  const downloadElsewhere = (src: string, title: string) => {
    window.clearTimeout(askedRef.current?.timer);
    askedRef.current = null;
    unsavableRef.current = src;
    saverRef.current?.stop();
    browserDownload(src, title);
  };
  const startExplicitDownload = () => {
    if (!mediaSrc || !canDownload) return toast.info('This one can’t be downloaded');
    const mNow = roomStateRef.current?.media;
    const title = tidyTitle(mNow?.title || roomStateRef.current?.movie || '') || 'Film';
    if (unsavableRef.current === mediaSrc) return browserDownload(mediaSrc, title);
    window.clearTimeout(askedRef.current?.timer);
    askedRef.current = { src: mediaSrc, title, timer: window.setTimeout(() => downloadElsewhere(mediaSrc, title), 6000) };
    void saverRef.current?.start(
      mediaSrc,
      { movie: roomStateRef.current?.movie || mediaSrc, title, duration },
      { forceFull: true, size: mNow?.size, etag: mNow?.version, type: mNow?.type },
    );
  };
  const saveAsFile = () => {
    if (copy) void saveCopyAsFile(copy).then(() => toast.success('Saving it to your device'), (e: Error) => toast.error(e.message));
  };
  // Already saved while watching: a download by hand is one the cleanup leaves.
  const keepDownload = () => {
    if (saveStatus?.kept) return toast.info('Downloaded. It stays here until you delete it');
    void saverRef.current?.keep().then(() => toast.success('It stays on this device until you delete it')).catch(() => toast.error('That didn’t work. Try again'));
  };
  // What became of it.
  useEffect(() => {
    const asked = askedRef.current;
    if (!asked || !saveStatus) return;
    if (asked.src !== mediaSrc) { window.clearTimeout(asked.timer); askedRef.current = null; return; }
    const { state, reason, pct } = saveStatus;
    if (state === 'saving' || state === 'saved') {
      window.clearTimeout(asked.timer);
      if (!asked.told) toast.success(state === 'saved' ? `"${asked.title}" is already on this device` : `Downloading "${asked.title}" for offline watching`);
      asked.told = true;
      if (state === 'saved') askedRef.current = null;
    } else if (state === 'error' && reason === 'quota') {
      window.clearTimeout(asked.timer);
      askedRef.current = null;
      toast.error('This device is out of space for it. Delete some downloads and try again.');
    } else if (state === 'off' || (state === 'error' && (reason !== 'failed' || pct === 0))) {
      downloadElsewhere(asked.src, asked.title);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveStatus, mediaSrc]);
  useEffect(() => () => window.clearTimeout(askedRef.current?.timer), []);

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
    holdSaved(entry.source === 'opfs' ? holdFilm(entry.path) : watchFilm(entry.path));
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

  // An earlier video of the playlist: it plays, and the ones after it are the queue again.
  const playEarlier = (i: number) => {
    const list = roomStateRef.current?.list;
    const pick = list?.[i];
    if (!list || !pick) return;
    const path = pick.movie || (pick.url ? keyOfLink(pick.url) : '');
    if (!path) return;
    setEndedPrompt(false);
    if (path.startsWith('drive:')) send({ type: 'link', url: `https://drive.google.com/file/d/${path.slice(6)}/view` });
    else if (path.startsWith('yt:')) send({ type: 'link', url: `https://www.youtube.com/watch?v=${path.slice(3)}` });
    else if (pick.url) send({ type: 'link', url: pick.url, title: pick.title });
    else send({ type: 'select', movie: path, play: true });
    const items = list.map((x) => ({ path: x.movie || (x.url ? keyOfLink(x.url) : ''), title: x.title }));
    send({ ...queueMessage('the playlist', items.slice(i + 1), items), replace: true });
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
    typedAtRef.current = 0;
    if (chatInputRef.current) chatInputRef.current.style.height = '36px';
  };

  const sendReact = useCallback((emoji: string, size: 1 | 2 | 3 = 1) => {
    if (!solo) send({ type: 'react', emoji, size });
  }, [send, solo]);
  const customizeReactions = () => {
    setVideoSettingsPage('app');
    setVideoSettingsOpen(true);
  };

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

          setOsPip(true);

          pipWin.addEventListener('pagehide', () => {
            docPipWinRef.current = null;
            setOsPip(false);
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
  }, [getActiveTime]);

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
        toggleSound();
      } else if (e.key === 'f') {
        void toggleFullscreen();
      } else if (e.key === 't') {
        setPref('cinema', !prefs.cinema);
      } else if (e.key === 'i') {
        enterMiniPlayer();
      } else if (e.key === 'p') {
        void toggleOsPip();
      } else if (e.key === 'C' && e.shiftKey) {
        toggleChatRef.current();
      } else if (e.key === 'r') {
        if (chatOpen && !document.fullscreenElement && !verticalFsRef.current && !isLandscapePhone) setChatEmojiOpen((v) => !v);
        else setPref('emojiRow', !prefs.emojiRow);
      } else if (e.shiftKey && e.code.startsWith('Digit')) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx < Math.min(8, reactions.length)) sendReact(reactions[idx]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [minimized, exitAnyFullscreen, togglePlay, seekTo, currentTime, prefs.cinema, setPref, enterMiniPlayer, toggleOsPip, toggleFullscreen, chatOpen, isLandscapePhone, prefs.emojiRow, reactions, sendReact, send, subtitleTracks.length, toggleSound]);

  // What's playing, as something to save to a playlist (not the PC's own files or a P2P film).
  const nowPlaying = (() => {
    const key = roomState?.movie || '';
    const src = roomState?.media?.url || roomState?.media?.src;
    return itemFromKey(key.startsWith('link:') && src && /^https?:/.test(src) ? `url:${src}` : key, tidyTitle(roomState?.media?.title || '') || undefined);
  })();
  const videoDetailsId = nowPlaying && !isP2p
    ? videoRouteId(nowPlaying, { hosted: hostedSang, videos: libVideos, shared: libShared })
    : null;
  // The next episode in the folder this one came from, offered when it ends and nothing is queued.
  const upNext = useMemo(() => nextInFolder(moviesData?.movies || [], roomState?.movie), [moviesData, roomState?.movie]);
  useEffect(() => { hasUpNextRef.current = Boolean(upNext); }, [upNext]);

  // Fullscreen on its side: the chat, the queue and Add videos share the one window
  // beside the video, and closing it leaves just the video.
  const beside = (isFullscreen || isLandscapePhone) && !verticalFs;
  const besideRef = useRef(beside);
  besideRef.current = beside;
  const showQueue = () => {
    chatBeforeQueueRef.current = chatOpen;
    setChatOpen(true);
    setQueueOpen(true);
  };
  // Upright fullscreen: the chat slides down before it goes.
  const closeVerticalChat = () => {
    setChatLeaving(true);
    setChatOpen(false);
    window.setTimeout(() => setChatLeaving(false), 240);
  };
  const hideQueue = () => {
    setLibOpen(false);
    setQueueOpen(false);
    if (chatBeforeQueueRef.current && !solo && !beside) return;
    if (verticalFsRef.current) closeVerticalChat();
    else setChatOpen(false);
  };
  // On a phone, Add videos takes the chat's place, like the queue.
  const addPanel = libOpen && !isDesktop;
  // The chat button beside the video: the chat, whether it was closed or under the queue.
  const toggleChat = () => {
    setUnread(0);
    if (chatOpen && (queueOpen || addPanel)) {
      toChatRef.current = addPanel;
      setLibOpen(false);
      setQueueOpen(false);
    }
    else if (chatOpen && verticalFs) closeVerticalChat();
    else setChatOpen(!chatOpen);
  };
  toggleChatRef.current = toggleChat;
  useEffect(() => {
    if (!addPanel) return;
    const before = chatOpenRef.current;
    setChatOpen(true);
    return () => {
      if (toChatRef.current) { toChatRef.current = false; return; }
      if (queueOpenRef.current || (before && !besideRef.current)) return;
      if (verticalFsRef.current) closeVerticalChat();
      else setChatOpen(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addPanel]);
  useEffect(() => { if (minimized) setLibOpen(false); }, [minimized]);
  useBackLayer(!minimized && !isDesktop && chatOpen && queueOpen, hideQueue);
  useBackLayer(!minimized && addPanel, () => setLibOpen(false));
  useBackLayer(!minimized && accountOpen, () => setAccountOpen(false));
  useBackLayer(!minimized && guideOpen, () => setGuideOpen(false));
  const queueLength = roomState?.queue?.length ?? 0;
  useEffect(() => { if (!queueLength) setQueueOpen(false); }, [queueLength]);
  // Solo has no chat, so beside the video its queue takes that place by itself.
  // On a phone it would cover the room icon: there it opens from its own line.
  const hasQueue = queueLength > 0;
  useEffect(() => {
    if (!solo || !hasQueue || !isDesktop || document.fullscreenElement) return;
    setChatOpen(true);
    setQueueOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solo, hasQueue, isDesktop]);

  const chatRef = useRef<HTMLElement | null>(null);
  const canSwipe = () => beside && window.matchMedia('(orientation: landscape)').matches;
  const chatSwipe = useSideSwipe(canSwipe, () => setChatOpen(false), EDGE);
  const queueSwipe = useSideSwipe(canSwipe, hideQueue);
  const addSwipe = useSideSwipe(canSwipe, () => setLibOpen(false));

  // Upright fullscreen: pull the chat's top edge down to close it.
  const chatPullRef = useRef<{ id: number; y0: number } | null>(null);
  const onChatGripMove = (e: React.PointerEvent) => {
    if (chatPullRef.current?.id !== e.pointerId) return;
    chatRef.current?.style.setProperty('--drag', `${Math.max(0, e.clientY - chatPullRef.current.y0)}px`);
  };
  const onChatGripUp = (e: React.PointerEvent) => {
    const g = chatPullRef.current;
    if (g?.id !== e.pointerId) return;
    chatPullRef.current = null;
    const el = chatRef.current;
    if (e.type === 'pointerup' && e.clientY - g.y0 > 60) {
      closeVerticalChat();
      window.setTimeout(() => el?.style.removeProperty('--drag'), 260);
    } else {
      el?.style.removeProperty('--drag');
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

  // Swipe down on the strip below the video (title, room, its buttons) for upright
  // fullscreen. It starts when the finger lifts: a page may only go fullscreen then.
  const [infoPull, setInfoPull] = useState(0);
  const onInfoPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || isFullscreen || verticalFs || isDesktop || !mediaSrc) return;
    infoSwipeRef.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
  };
  const onInfoPointerMove = (e: React.PointerEvent) => {
    const sw = infoSwipeRef.current;
    if (!sw || sw.id !== e.pointerId) return;
    const dy = e.clientY - sw.y0;
    setInfoPull(dy > 12 && dy > Math.abs(e.clientX - sw.x0) ? Math.min(28, (dy - 12) * 0.4) : 0);
  };
  const onInfoPointerUp = (e: React.PointerEvent) => {
    const sw = infoSwipeRef.current;
    if (sw?.id !== e.pointerId) return;
    infoSwipeRef.current = null;
    setInfoPull(0);
    const dy = e.clientY - sw.y0;
    if (e.type === 'pointerup' && dy > 48 && dy > Math.abs(e.clientX - sw.x0) * 1.3) void enterVerticalFullscreen();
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
      if (!(e.target as HTMLElement).closest('[data-unlock-btn], [data-chat-pop], .sang-emoji-rail')) {
        unlockHint.show();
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
      // A double click is fullscreen only: the first click waits to see if a second comes.
      if (mouseClickTimerRef.current) {
        clearTimeout(mouseClickTimerRef.current);
        mouseClickTimerRef.current = 0;
        return;
      }
      mouseClickTimerRef.current = window.setTimeout(() => {
        mouseClickTimerRef.current = 0;
        togglePlay();
        wakeControls();
      }, 220);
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
      else if (dy > 55 && verticalFsRef.current && chatOpen) {
        closeVerticalChat();
      } else if (Math.abs(dy) > 55 && verticalFsRef.current) {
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
        setControlsShown(wantShow);
        if (wantShow) scheduleHide();
      }, 220);
      return;
    }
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

  useEffect(() => { if (!callState.joined) setDeaf(false); }, [callState.joined]);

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

  const roomName = solo ? 'Solo' : roomState?.room?.name || roomMeta?.name || roomId;
  const watchTitle = tidyTitle(roomState?.media?.title || roomState?.movie || '') || 'Nothing playing';
  // Two devices of one account are one person: shown once (accounts only; guests can share a name).
  const peopleShown = (roomState?.users || []).filter((u, i, all) => !((u.companion || Boolean(me?.user)) && all.some((o, j) => o.name === u.name && (j < i || (!o.companion && u.companion)))));
  const peopleCount = peopleShown.length;
  const emptyLibraryText = roomMeta?.mine === false && !(moviesData?.movies || []).length
    ? 'Nothing to pick from here. Whoever made the room can share a playlist with it.'
    : 'No videos here yet.';
  const myChatName = (roomState?.users || []).find((u) => u.id === myId)?.name || myName || '';
  const chatChoices = [...new Set(['❤️', '😂', '👍', ...reactions])].slice(0, 6);
  const typers = [...new Set(Object.entries(typing).filter(([id]) => (roomState?.users || []).some((u) => u.id === Number(id))).map(([, name]) => name))].filter((n) => n !== myChatName);
  // The reactions this film got, over the seek bar.
  const onSeekBar = prefs.reactions && !solo && marks && marks.movie === roomState?.movie ? seekMarks(marks.list, duration) : [];
  const seekMarksRow = onSeekBar.length > 0 && (
    <div className="sang-seek-marks" aria-hidden="true">
      {onSeekBar.map((m) => <span key={m.pct} style={{ left: `${m.pct}%` }}>{m.emoji}</span>)}
    </div>
  );
  const isMe = (u: { id: number; name: string }) => u.id === myId || (Boolean(me?.user) && u.name === me?.user?.name);
  const peopleNames = peopleShown.map((u) => (isMe(u) ? 'You' : u.name)).join(', ');
  const activeCallPeers = (roomState?.users || []).filter((u) => u.call).length;
  const callTitle = callState.joined ? 'Leave the call' : activeCallPeers > 0 ? `Join the call (${activeCallPeers} in it)` : 'Start a call';
  const pressCall = () => {
    if (callState.joined) callRef.current?.leave();
    else void callRef.current?.join(lastCall());
  };
  // The whole video being saved, by hand or by the data mode; not a bit kept ready ahead.
  const downloading = saveStatus?.state === 'paused' || (saveStatus?.state === 'saving' && saveStatus.mode === 'full');
  const downloadLabel = saveStatus?.state === 'paused' ? `Download paused at ${Math.round(saveStatus.pct)}%. Tap to carry on` : `Downloading ${Math.round(saveStatus?.pct || 0)}%. Tap to pause`;
  const soundHoldEnd = () => window.clearTimeout(soundHoldRef.current.timer);
  const soundTitle = `${silent ? 'Unmute' : 'Mute'}${callState.joined ? (deaf ? ' · Hold to hear the call again' : ' · Hold to stop hearing the call') : ''}`;
  // The player's own buttons. Its controls show them, and so does a bar of their
  // own while there's no video to have controls.
  const soundButton = (
    <button
      type="button"
      onPointerDown={() => {
        soundHoldRef.current.held = false;
        soundHoldEnd();
        if (!callState.joined) return;
        soundHoldRef.current.timer = window.setTimeout(() => {
          soundHoldRef.current.held = true;
          setDeaf(!deaf);
          toast.info(deaf ? 'You can hear the call again' : 'You can’t hear the call now. Hold the sound button again to hear it.');
        }, 500);
      }}
      onPointerUp={soundHoldEnd}
      onPointerLeave={soundHoldEnd}
      onPointerCancel={soundHoldEnd}
      onClick={() => {
        // Letting go of a hold isn't a tap.
        if (soundHoldRef.current.held) soundHoldRef.current.held = false;
        else toggleSound();
      }}
      aria-label={silent ? 'Unmute' : 'Mute'}
      title={soundTitle}
      className="relative grid h-10 w-10 shrink-0 select-none place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
    >
      {silent ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      {deaf && (
        <span className="absolute bottom-0.5 right-0 grid h-4 w-4 place-items-center rounded-full bg-black/80">
          <EarOff className="h-3 w-3" />
          <span className="sr-only">Not hearing the call</span>
        </span>
      )}
    </button>
  );
  const callButton = !solo && !callsOff && (
    <button
      type="button"
      onClick={pressCall}
      disabled={callState.joining && !callState.joined}
      title={callTitle}
      aria-label={callTitle}
      className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 transition-colors hover:bg-white/10 cursor-pointer"
    >
      {callState.joined ? <PhoneOff className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
      {!callState.joined && activeCallPeers > 0 && (
        <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-white px-1 text-[10px] font-bold text-black">{activeCallPeers}</span>
      )}
    </button>
  );
  const sideChatVisible = chatOpen && (!solo || queueLength > 0 || addPanel);
  // The queue; while it's empty, straight to what can go in it. A soft round behind
  // the queue's or the chat's icon says that's the one open.
  const queueShown = chatOpen && (queueOpen || addPanel);
  const chatShown = sideChatVisible && !queueOpen && !addPanel;
  const openMark = (on: boolean) => `relative grid h-[36px] w-[36px] place-items-center rounded-full transition-colors ${on ? 'bg-white/25' : ''}`;
  const queueButton = (
    <button
      type="button"
      onClick={() => {
        if (addPanel && !queueOpen) setLibOpen(false);
        else if (queueShown) hideQueue();
        else if (queueLength > 0) showQueue();
        else setLibOpen(true);
      }}
      title={queueLength > 0 ? `Queue (${queueLength})` : 'Add videos'}
      aria-label={queueLength > 0 ? 'Queue' : 'Add videos'}
      aria-pressed={queueShown}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 transition-colors hover:bg-white/10 cursor-pointer"
    >
      <span className={openMark(queueShown)}>
        {queueLength > 0 ? <ListVideo className="h-5 w-5" /> : <ListPlus className="h-5 w-5" />}
      </span>
    </button>
  );
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isAtEnd = duration > 0 && currentTime >= duration - 0.2;
  const stuckHere = loadingHere && playHere && !isYouTube && !isP2p && !prepStatus && Boolean(roomState?.playing);
  const showCenterPlay = Boolean(mediaSrc && !roomState?.playing && !needsTap && controlsShown);
  const inAnyFullscreen = isFullscreen || verticalFs || isLandscapePhone;
  const isVerticalSmall = !inAnyFullscreen && !isDesktop;

  // Beside the video on a touch screen, a keyboard that isn't floating covers half of both.
  const guideFits = sideChatVisible && !solo && !minimized && !verticalFs && inAnyFullscreen
    && window.matchMedia('(pointer: coarse) and (orientation: landscape)').matches;
  const keyboardHelpFits = guideFits && !queueOpen;
  const openGuide = () => {
    // Put the keyboard away first: the pop-up needs the height.
    chatInputRef.current?.blur();
    setKeyboardHelp('guide');
  };

  // On-screen movable/attachable emoji bar NEVER shows in vertical portrait mode OR when side chat is open!
  // Turned on, the bar stays when the controls go, playing or paused. The emoji button turns it off.
  const showOnScreenEmojiBar = Boolean(!solo && prefs.emojiRow && !isVerticalSmall && !sideChatVisible);
  const chatEmojiShown = inAnyFullscreen ? prefs.emojiRow : chatEmojiOpen;
  const showVideoEmojiBtn = Boolean(!solo && !isVerticalSmall && !sideChatVisible);
  const { back: railOpacityCls, size: railBtnSizeCls } = emojiBarLook(prefs);
  const syncedQueue = roomState?.queue || [];
  const queuedKeys = new Set(syncedQueue.map((q) => q.movie || (q.url ? keyOfLink(q.url) : '')));
  // The playlist the playing video came from: the ones before it are shown above it.
  const listPlace = (() => {
    const list = roomState?.list;
    const key = roomState?.movie;
    if (!list || !key) return { before: [] as NonNullable<typeof list>, at: -1 };
    const at = list.findIndex((x) => (x.movie || (x.url ? keyOfLink(x.url) : '')) === key);
    return { before: at > 0 ? list.slice(0, at) : [], at };
  })();
  syncedQueueLenRef.current = syncedQueue.length;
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
            <button type="button" onClick={() => { setGuideOpen(false); setLibOpen(true); }} className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer">
              <ListPlus className="h-5 w-5" /> Add videos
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

      {askCompanion && (
        <div role="dialog" aria-label="Use this device as a companion" className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[60] mx-auto max-w-sm rounded-2xl border border-[var(--line)] bg-[var(--menu)] p-4 shadow-[var(--shadow)]">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="min-w-0">
              <b className="block text-[15px] font-medium">You’re here on another device</b>
              <span className="block text-[13px] text-muted-foreground">Use this one as a companion? It keeps chat, reactions and the call, and the film plays only on the other.</span>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button className="flex-1" onClick={() => pickCompanion('companion')}>Companion</Button>
            <Button variant="secondary" className="flex-1" onClick={() => pickCompanion('here')}>Play here too</Button>
          </div>
        </div>
      )}

      {/* Main 3-Layout Watch Stage (stays mounted during minimize -> zero cut, zero call drop!) */}
      <main
        ref={stageRef}
        className={`sang-watch-stage ${!sideChatVisible ? 'chat-off' : ''} ${verticalFs ? 'is-vertical-fs' : ''} ${verticalFs && sideChatVisible ? 'has-chat' : ''} ${verticalFs && chatLeaving ? 'chat-leaving' : ''}`}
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
              : `sang-watch-player relative flex items-center justify-center overflow-hidden bg-black text-white select-none touch-none transition-transform duration-150 ${lit && !barLight ? 'is-lit' : ''}`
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
          onPointerLeave={(e) => {
            // The mouse gone from a paused video leaves a clean frame.
            if (e.pointerType === 'mouse' && !minimized && !roomStateRef.current?.playing) setControlsShown(false);
          }}
          onDoubleClick={(e) => {
            if (minimized) return;
            clearTimeout(mouseClickTimerRef.current);
            mouseClickTimerRef.current = 0;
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
          {barLight && (bars.side > 0 ? (
            <>
              <div className="sang-bar-light left-0 inset-y-0" data-fades="left" style={{ width: Math.ceil(bars.side) }} aria-hidden />
              <div className="sang-bar-light right-0 inset-y-0" data-fades="right" style={{ width: Math.ceil(bars.side) }} aria-hidden />
            </>
          ) : (
            <>
              <div className="sang-bar-light top-0 inset-x-0" data-fades="top" style={{ height: Math.ceil(bars.top) }} aria-hidden />
              <div className="sang-bar-light bottom-0 inset-x-0" data-fades="bottom" style={{ height: Math.ceil(bars.top) }} aria-hidden />
            </>
          ))}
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
            ref={audioFileInputRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const label = filmAudio.loadLocal(f);
              toast.success(`Loaded audio: ${label}`);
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

          {onTv && (
            <>
            <div className="pointer-events-none absolute inset-0 bg-neutral-900" aria-hidden />
            <div data-tv-note className="pointer-events-none absolute inset-x-0 bottom-14 z-21 md:bottom-20 flex items-center justify-center gap-2 px-4 text-center text-[13px] text-white/80">
              <Cast className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{minimized ? `On ${tv.tv}` : `Playing on ${tv.tv}`}</span>
              {!minimized && (
                <button type="button" onClick={tv.stop} className="pointer-events-auto shrink-0 cursor-pointer rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25">
                  Play here
                </button>
              )}
            </div>
            </>
          )}
          {companion && roomState?.movie && (
            <>
            <div data-companion-note className="pointer-events-none absolute inset-0 bg-neutral-900" aria-hidden />
            <div data-companion-note className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex items-center justify-center gap-2 px-4 text-center text-[13px] text-white/80">
              <Monitor className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{minimized ? 'On your other device' : 'Playing on your other device'}</span>
              {!minimized && (
                <button type="button" onClick={() => pickCompanion('here')} className="pointer-events-auto shrink-0 cursor-pointer rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25">
                  Play here
                </button>
              )}
            </div>
            </>
          )}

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
              reportLength(dur);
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
            onEmptied={() => { stall.reset(); setLoadingHere(false); }}
            onWaiting={(e) => {
              if (!isYouTubeRef.current && !videoError && !isP2p) stall.notReady(e.currentTarget);
            }}
            onPlaying={() => {
              if (isYouTubeRef.current || isP2p) return;
              stall.ready();
            }}
            onCanPlay={() => {
              if (isYouTubeRef.current) return;
              setVideoError('');
              if (!isP2p) stall.ready();
            }}
            onError={(e) => {
              if (isYouTubeRef.current) return;
              const vid = e.currentTarget;
              const code = vid.error?.code;
              const srcNow = vid.currentSrc || mediaSrc || '';
              stall.reset();
              setLoadingHere(false);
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
            onEnded={() => { if (!isYouTubeRef.current) filmEndedRef.current(); }}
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

              {!solo && !callsOff && (
                <button
                  type="button"
                  data-pip-btn
                  disabled={callState.joining && !callState.joined}
                  onClick={(e) => {
                    e.stopPropagation();
                    pressCall();
                  }}
                  className={`absolute ${mediaSrc ? 'left-11' : 'left-2'} top-2 z-20 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85 cursor-pointer`}
                  aria-label={callTitle}
                  title={callTitle}
                >
                  {callState.joined ? <PhoneOff className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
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
          {/* The link doesn't play here, so Sang is copying the film: nothing to do but wait */}
          {makingCopy && mediaSrc && (
            <div data-theme="dark" className="absolute inset-0 z-25 flex flex-col items-center justify-center gap-3 bg-black/85 p-5 text-center text-white">
              <div className="text-sm font-medium">{copy?.pct ? `Getting it ready to play here · ${copy.pct}%` : 'Getting it ready to play here…'}</div>
              <div className="h-1.5 w-52 overflow-hidden rounded-full bg-white/20">
                <div className="h-full bg-[var(--coral)] transition-[width] duration-500" style={{ width: `${Math.max(4, copy?.pct || 0)}%` }} />
              </div>
              <p className="max-w-xs text-xs text-white/70">{`The link doesn’t play on this device as it is. It starts ${solo ? '' : 'for everyone '}once it’s ready.`}</p>
            </div>
          )}

          {videoError && !makingCopy && mediaSrc && (
            <div data-theme="dark" className="absolute inset-0 z-25 flex flex-col items-center justify-center gap-3 bg-black/85 p-5 text-center text-white">
              <AlertTriangle className="h-7 w-7 text-[var(--warn)]" />
              <p className="max-w-md text-sm leading-snug">{videoError}</p>
              {canCopy && copy?.state === 'failed' && copy.error && <p className="max-w-md text-xs text-white/70">{`Sang couldn’t copy it either: ${copy.error}`}</p>}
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
                    setLibOpen(true);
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
                    setLibOpen(true);
                  }}
                  className="sang-chip-btn !bg-[#f1f1f1] !text-[#0f0f0f]"
                >
                  <ListPlus className="h-4 w-4" />
                  <span>Add videos</span>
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

          {/* Special effects (lib/emojiStage.ts) draw in here */}
          <div ref={emojiLayer} className="opacity-65 pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true" />

          {/* Individual Playful Floating Emoji Reactions (NO x5 batching!) */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-10" aria-hidden="true">
            {floats.map((f) => (
              <div
                key={f.id}
                className={`sang-float ${f.animCls} flex flex-col items-center`}
                style={{
                  left: `${f.leftPct}%`,
                  // A big one stays in the picture, however small the player.
                  ...(f.sizeScale >= 2 ? { ['--seen' as string]: 0.7, ['--rise' as string]: '70px', bottom: '6%' } : {}),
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

          {/* Words over the video sit just above its controls (z-20), so they stay bright and tappable. */}
          {/* Gesture feedback (scrub time / pinch zoom) */}
          {gesturePill && (
            <div className="sang-over pointer-events-none absolute left-1/2 top-[14%] z-21 -translate-x-1/2 text-lg tabular-nums">
              {gesturePill}
            </div>
          )}

          {/* Screen Lock Unlock Button */}
          {screenLocked && unlockHint.shown && (
            <button
              type="button"
              data-unlock-btn
              onClick={(e) => {
                e.stopPropagation();
                setScreenLocked(false);
                unlockHint.hide();
                wakeControls();
              }}
              // Clear of the progress bar that comes back: a second tap must not skip.
              className={`absolute ${inAnyFullscreen ? 'bottom-28' : 'bottom-12'} left-1/2 z-30 -translate-x-1/2 sang-over sang-over-btn sang-over-pill`}
            >
              <Unlock className="h-5 w-5" /> Tap to unlock
            </button>
          )}

          {/* Buffering / Waiting Banner (positioned top-left away from call avatars; hidden when solo!) */}
          {((peopleCount > 1 && (roomState?.waiting?.length ?? 0) > 0) || stuckHere) && !videoError && (
            <div className="sang-over absolute left-3 top-14 z-21 flex max-w-[calc(100%-24px)] items-center gap-2.5">
              {stuckHere && <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" />}
              <span className="min-w-0 truncate">{stuckHere ? 'The film is loading on this device…' : `Waiting for ${roomState!.waiting.join(', ')}…`}</span>
              {peopleCount > 1 && (roomState?.waiting?.length ?? 0) > 0 && <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  send({ type: 'force' });
                }}
                className="sang-over-chip"
              >
                Play anyway
              </button>}
            </div>
          )}

          {/* This device is paused while the room plays: say so, and offer the way back */}
          {localPaused && playHere && roomState?.running && !needsTap && !videoError && !screenLocked && (
            <div className="sang-over absolute left-3 top-[6.5rem] z-21 flex max-w-[calc(100%-24px)] items-center gap-2.5">
              <span className="min-w-0 truncate">Paused on this device. The room is playing</span>
              <button type="button" onClick={(e) => { e.stopPropagation(); setLocalPause(false); syncPlayer(); }} className="sang-over-chip">Catch up</button>
            </div>
          )}

          {/* 2x Hold Boost Badge */}
          {(holding2x || roomState?.boost) && (
            <div className="sang-over absolute left-1/2 top-3 z-21 -translate-x-1/2 flex h-7 items-center gap-1.5">
              <FastForward className="h-5 w-5" fill="currentColor" /> 2×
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
              className="sang-over absolute inset-0 z-25 m-auto flex h-fit w-fit flex-col items-center gap-2 cursor-pointer"
            >
              <span className="grid h-16 w-16 place-items-center rounded-full bg-black/45"><Play className="ml-1 h-8 w-8" fill="currentColor" /></span>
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

          {/* The folder's next episode, when one ends and nothing is queued */}
          {endedPrompt && upNext && (
            <div className="sang-over absolute bottom-16 right-4 z-25 flex items-center gap-3 text-right">
              <div className="min-w-0">
                <div className="text-xs">Next episode</div>
                <div className="max-w-[200px] truncate text-sm font-medium">{tidyTitle(upNext.name)}</div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectMovie(upNext);
                }}
                className="sang-chip-btn !bg-[#f1f1f1] !text-[#0f0f0f]"
              >
                Play now
              </button>
            </div>
          )}

          {/* Chat Toasts over film when chat is closed */}
          {chatToasts.length > 0 && (
            <div
              className={`pointer-events-none absolute left-3 z-21 flex max-w-[min(360px,calc(100%-24px))] flex-col gap-1.5 transition-transform duration-200 ${
                controlsShown ? 'bottom-16' : 'bottom-4'
              }`}
            >
              {chatToasts.map((ct) => (
                <button
                  key={ct.id}
                  type="button"
                  data-chat-pop
                  title="Open the chat"
                  onClick={(e) => {
                    e.stopPropagation();
                    setQueueOpen(false);
                    setChatOpen(true);
                    setUnread(0);
                    setChatToasts([]);
                  }}
                  className="sang-over pointer-events-auto flex max-w-full items-center gap-2 self-start py-1 text-left cursor-pointer"
                >
                  <Avatar name={ct.from} size="xs" />
                  <span className="truncate">
                    <b className="mr-1.5 font-semibold">{ct.from}</b>
                    {ct.text}
                  </span>
                </button>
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
          <Presence show={showOnScreenEmojiBar}>
            {(leaving) => (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={() => { if (verticalFs) wakeControls(); }}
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
                {reactions.map((em) => (
                  <HoldEmoji
                    key={em}
                    emoji={em}
                    data-emoji-item
                    onSend={sendReact}
                    onCustomize={customizeReactions}
                    className={`grid shrink-0 place-items-center rounded-full hover:bg-white/15 active:scale-90 transition-transform cursor-pointer ${railBtnSizeCls}`}
                  />
                ))}
              </div>
            </div>
            )}
          </Presence>

          {/* No video, so no controls: the call and queue buttons are still here */}
          {(!mediaSrc || videoError || prepStatus) && !screenLocked && (
            <div className="sang-idle-bar absolute inset-x-0 bottom-0 z-26 flex h-11 items-center gap-0.5 px-3 pb-1" onClick={(e) => e.stopPropagation()}>
              {callState.joined && soundButton}
              <span className="flex-1" />
              {callButton}
              {(mediaSrc || queueLength > 0) && queueButton}
            </div>
          )}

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
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <ChevronDown className="h-6 w-6" />
                </button>
                <span className={`min-w-0 flex-1 truncate text-base font-normal drop-shadow ${inAnyFullscreen && !verticalFs ? 'visible' : 'invisible'}`}>
                  {watchTitle}
                </span>
                {videoScale > 1.05 && (
                  <button
                    type="button"
                    onClick={() => { setVideoScale(1); setVideoPan({ x: 0, y: 0 }); }}
                    className="h-10 shrink-0 rounded-full px-2.5 text-[13px] font-medium text-white/95 tabular-nums hover:bg-white/15 cursor-pointer"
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
                    className="inline-flex shrink-0 items-center text-white/95"
                  >
                    <span className="grid h-10 w-10 place-items-center"><Radio className="h-5 w-5" /></span>
                    <span className="sr-only">Peer-to-peer</span>
                    {isP2pHost && (
                      <button
                        type="button"
                        onClick={() => {
                          p2pRef.current?.stopHosting(true);
                          setP2pLocalSrc(null);
                        }}
                        title="Stop P2P share"
                        aria-label="Stop P2P share"
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    )}
                  </span>
                )}
                {canDownload && saveStatus?.state !== 'saved' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (downloading && saveStatus?.state === 'saving') saverRef.current?.pause();
                      else if (saveStatus?.state === 'paused') saverRef.current?.resume();
                      else startExplicitDownload();
                    }}
                    title={
                      downloading
                        ? downloadLabel
                        : saveStatus?.state === 'buffered'
                          ? `Buffered ~${saveStatus.aheadMin || 3}m · Tap to save full video`
                          : 'Download video for offline watching'
                    }
                    aria-label={downloading ? downloadLabel : 'Download for offline'}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {downloading && saveStatus ? (
                      <span className="relative grid h-[24px] w-[24px] place-items-center">
                        <Ring pct={saveStatus.pct} size={24} stroke={1.75} />
                        {saveStatus.state === 'paused' ? (
                          <Pause className="relative h-2.5 w-2.5" fill="currentColor" />
                        ) : (
                          <RingNumber pct={saveStatus.pct} />
                        )}
                      </span>
                    ) : (
                      <Download className="h-5 w-5" />
                    )}
                  </button>
                )}
                {!isYouTube && saveStatus?.state === 'saved' && (
                  <button
                    type="button"
                    onClick={keepDownload}
                    title={saveStatus.kept ? 'Downloaded: stays until you delete it' : 'On this device: plays offline. Tap to keep it until you delete it'}
                    aria-label={saveStatus.kept ? 'Downloaded' : 'On this device. Keep it until you delete it'}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <CircleCheck className="h-5 w-5" />
                  </button>
                )}
                {tv.ready && (tv.found || tv.tv) && (
                  <button
                    type="button"
                    onClick={pressTv}
                    title={tv.tv ? `Stop playing on ${tv.tv}` : 'Play on a TV'}
                    aria-label={tv.tv ? `Stop playing on ${tv.tv}` : 'Play on a TV'}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <Cast className="h-5 w-5" fill={tv.tv ? 'currentColor' : 'none'} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setScreenLocked(true);
                    unlockHint.show();
                  }}
                  title="Lock the screen, so a stray touch does nothing"
                  aria-label="Lock the screen"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Lock className="h-5 w-5" />
                </button>
                {/* Top-right Video Settings gear (always visible in vertical, desktop & fullscreen — Captions inside!) */}
                <button
                  type="button"
                  onClick={() => { setVideoSettingsPage('main'); setVideoSettingsOpen(true); }}
                  title="Video settings (speed, captions, picture)"
                  aria-label="Video settings"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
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
                  {seekMarksRow}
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
                      ['--saved' as string]: savedLayer(saveStatus?.parts),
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

                <div className="@container flex h-11 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={roomState?.playing && !isAtEnd ? 'Pause' : 'Play'}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer [@media(pointer:coarse)]:hidden"
                  >
                    {roomState?.playing && !isAtEnd ? (
                      <Pause className="h-5 w-5" fill="currentColor" />
                    ) : (
                      <Play className="h-5 w-5" fill="currentColor" />
                    )}
                  </button>

                  <div className="group/vol flex shrink-0 items-center">
                    {soundButton}
                    {/* Only for a mouse: under a finger it opened where the button was, and set the sound to nothing. */}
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
                      className="hidden sm:[@media(hover:hover)_and_(pointer:fine)]:block w-0 opacity-0 group-hover/vol:w-16 group-hover/vol:opacity-100 group-hover/vol:mx-1.5 transition-all accent-white cursor-pointer"
                    />
                  </div>

                  <span className="px-1.5 sm:px-2 text-[12px] sm:text-[13px] whitespace-nowrap shrink-0 tabular-nums text-[#eee]">
                    {formatClock(currentTime)}
                    {/* A narrow screen keeps its room for the buttons. */}
                    <span className={inAnyFullscreen ? '@max-[350px]:hidden' : '@max-[320px]:hidden'}> / {formatClock(duration)}</span>
                  </span>
                  {roomState?.rate && roomState.rate !== 1 && (
                    <button
                      type="button"
                      onClick={() => send({ type: 'rate', rate: 1 })}
                      title="Back to normal speed"
                      aria-label={`Speed ${roomState.rate}×: back to normal`}
                      className="group/rate grid h-10 shrink-0 place-items-center px-0.5 cursor-pointer"
                    >
                      <span className="rounded bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold text-white group-hover/rate:bg-white/25">{roomState.rate}×</span>
                    </button>
                  )}

                  <span className="flex-1" />

                  {/* The call (its mic and camera are on your own circle) */}
                  {callButton}

                  {/* Emoji button: ONLY when NOT vertical small screen AND side chat is OFF! */}
                  {showVideoEmojiBtn && (
                    <button
                      type="button"
                      onClick={() => setPref('emojiRow', !prefs.emojiRow)}
                      title="Toggle emoji bar (r)"
                      aria-label="Emoji bar"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {prefs.emojiRow ? <SmileFilled className="h-5 w-5" /> : <SmilePlus className="h-5 w-5" />}
                    </button>
                  )}

                  {queueButton}

                  {/* Chat toggle (fullscreen and desktop) */}
                  {(inAnyFullscreen || isDesktop) && !solo && (
                    <button
                      type="button"
                      onClick={toggleChat}
                      title="Toggle chat (Shift+C)"
                      aria-label="Toggle chat"
                      aria-pressed={chatShown}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <span className={openMark(chatShown)}>
                        <MessageSquare className="h-5 w-5" />
                        {unread > 0 && !chatShown && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--bar)]" />}
                      </span>
                    </button>
                  )}

                  {!inAnyFullscreen && isDesktop && (
                    <button
                      type="button"
                      onClick={() => setPref('cinema', !prefs.cinema)}
                      title="Cinema mode (t)"
                      aria-label="Cinema mode"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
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
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {osPip ? <PictureInPictureFilled className="h-5 w-5" /> : <PictureInPicture2 className="h-5 w-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    title="Fullscreen (f)"
                    aria-label="Fullscreen"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/95 hover:bg-white/10 transition-colors cursor-pointer"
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
            {(controlsShown || seeking) && seekMarksRow}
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
                ['--saved' as string]: savedLayer(saveStatus?.parts),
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

        {/* 2. BELOW-PLAYER INFO BAR — the title, then one row: the room's picture, and its name over who is watching */}
        {!minimized && (
        <section
          className={`sang-watch-info min-w-0 px-3 py-2 lg:px-0 lg:pt-3 lg:pb-0 border-b border-border lg:border-b-0 ${isDesktop ? '' : 'touch-none'} transition-transform duration-150`}
          style={infoPull ? { transform: `translateY(${infoPull}px)` } : undefined}
          onPointerDown={onInfoPointerDown}
          onPointerMove={onInfoPointerMove}
          onPointerUp={onInfoPointerUp}
          onPointerCancel={onInfoPointerUp}
        >
          {/* Row 1: Clean Video Title (NO ← back button — pressing Back minimizes like ⌄!) */}
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="m-0 min-w-0 flex-1 text-[16px] lg:text-[20px] font-bold leading-[22px] lg:leading-[28px] line-clamp-1 lg:line-clamp-2">
              {watchTitle}
            </h1>
            {mediaSrc && !isP2p && (canSaveInSang || canDownload || (nowPlaying && canSaveToPlaylist)) && <SaveButton copy={canSaveInSang ? copy : undefined} onClick={() => setSaveOpen(true)} />}
            {videoDetailsId && (
              <Link
                to="/video/$id"
                params={{ id: videoDetailsId }}
                aria-label="Video details"
                title="Video details"
                className="sang-icon-btn -mr-2 !h-8 !w-8 shrink-0 text-muted-foreground"
              >
                <ChevronRight className="h-5 w-5" />
              </Link>
            )}
          </div>

          <div className="mt-2 flex min-w-0 items-center gap-2.5">
            {solo ? (
              <>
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
              <button
                type="button"
                onClick={() => setTogetherOpen(true)}
                disabled={!mediaSrc}
                tabIndex={-1}
                aria-hidden="true"
                className="min-w-0 flex-1 cursor-pointer text-left disabled:cursor-default"
              >
                <span className="block truncate text-[14px] font-medium leading-[18px]">Watching solo</span>
                <span className="block truncate text-[12px] leading-4 text-muted-foreground">Tap to watch in a room</span>
              </button>
              </>
            ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                setMenuOpen(true);
              }}
              title={`${roomName} · Room menu`}
              aria-label={`${roomName} room menu`}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left hover:opacity-90"
            >
              <span className="relative shrink-0">
                <Avatar kind="room" name={roomName} size="md" className="h-9 w-9 rounded-xl" />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-background ${
                    connState === 'open' ? 'bg-[var(--ok)]' : connState === 'connecting' ? 'bg-[var(--warn)]' : 'bg-[var(--coral)]'
                  }`}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium leading-[18px]">{roomName}</span>
                <span className="block truncate text-[12px] leading-4 text-muted-foreground">{peopleCount} watching{peopleNames ? ` · ${peopleNames}` : ''}</span>
              </span>
            </button>
            )}

          </div>

          {callState.joined && audioHw.hasBluetoothMic && !prefs.avoidBluetoothMic && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[var(--chip)] px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <span>Bluetooth mic lowers film audio to mono.</span>
              <button
                type="button"
                onClick={() => {
                  setPref('avoidBluetoothMic', true);
                  toast.info('Using this device’s own mic, so the film stays in stereo');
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
                      : saveStatus.state === 'paused'
                        ? `Download paused at ${Math.round(saveStatus.pct)}%`
                        : saveStatus.state === 'buffered'
                          ? 'Buffering ahead'
                          : 'Streaming only'}
                  </span>
                )}
              </div>
            </div>

            {!solo && peopleShown.length > 0 && (
              <div className="flex flex-wrap gap-3 pt-0.5">
                {peopleShown.map((u) => (
                  <span key={u.id} className="inline-flex items-center gap-1.5 text-[13px]">
                    <Avatar name={u.name} size="xs" />
                    <span>
                      {u.name}
                      {isMe(u) ? ' (you)' : ''}
                    </span>
                    {(roomState?.users || []).filter((o) => o.name === u.name).length > 1 && (
                      <Smartphone className="h-3 w-3 text-muted-foreground" aria-label="On two devices" />
                    )}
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

        {/* 3. The chat. The queue opens over it (below). */}
        {!minimized && (
        <aside
          ref={chatRef}
          data-panel={solo ? 'next' : 'chat'}
          className={`sang-watch-chat ${beside && (queueOpen || addPanel) ? 'invisible' : ''} relative flex flex-col min-h-0 min-w-0 overflow-hidden bg-background ${inAnyFullscreen && !verticalFs ? 'touch-pan-y' : ''}`}
          {...chatSwipe}
        >
              {verticalFs && (
                <div
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    chatPullRef.current = { id: e.pointerId, y0: e.clientY };
                  }}
                  onPointerMove={onChatGripMove}
                  onPointerUp={onChatGripUp}
                  onPointerCancel={onChatGripUp}
                  aria-hidden
                  className="grid h-7 shrink-0 touch-none place-items-center"
                >
                  <span className="h-1 w-9 rounded-full bg-[var(--chip-hover)]" />
                </div>
              )}
              <NextInQueue items={syncedQueue} onOpen={showQueue} />
              {keyboardHelpFits && keyboardHelp !== 'spot' && (
                <button
                  type="button"
                  onClick={openGuide}
                  title="Keep the keyboard off the video"
                  aria-label="Keep the keyboard off the video"
                  className={`absolute right-1 ${syncedQueue.length ? 'top-12' : 'top-1'} z-10 grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground cursor-pointer`}
                >
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-background/80">
                    <Info className="h-5 w-5" />
                  </span>
                </button>
              )}
              {keyboardHelpFits && keyboardHelp === 'spot' && <KeyboardSpot onDone={() => setKeyboardHelp(null)} />}
              {!solo && (<>
              <ol ref={messagesListRef} data-hold-menu className="m-0 flex-1 touch-pan-y list-none overflow-y-auto overscroll-contain py-2">
                {messages.map((m, idx) =>
                  m.system ? (
                    <li key={idx} className="px-4 py-1 pl-[52px] text-xs text-muted-foreground">
                      {m.text}
                    </li>
                  ) : (() => {
                    const sharedUrl = extractVideoUrl(m.text);
                    const tokens = m.text.split(/(\b\d{1,2}:\d{2}(?::\d{2})?\b)/g);
                    return (
                      <li key={idx} className="group/msg relative flex items-start gap-3 px-4 py-1 text-[13px] leading-5 hover:bg-[var(--hover)]">
                        <Avatar name={m.from || '?'} size="xs" className="mt-0.5 h-6 w-6" />
                        <div className="min-w-0 flex-1 break-words space-y-1">
                          <div className="pr-7">
                            <b className={`mr-2 font-medium ${m.fromId === myId ? 'text-[var(--link)]' : 'text-muted-foreground'}`}>
                              {m.from}
                            </b>
                            <span className="whitespace-pre-wrap">
                              {tokens.map((tok, ti) => {
                                if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(tok)) {
                                  const sec = parseTimestampToSec(tok);
                                  // A time from a film that isn't on any more goes nowhere.
                                  if (sec !== null && (!m.movie || m.movie === roomState?.movie)) {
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
                                    toast.success('Added to the queue');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--chip)] px-2 py-0.5 font-medium hover:bg-[var(--chip-hover)] cursor-pointer"
                                >
                                  <ListPlus className="h-3 w-3" /> Queue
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
                          {m.id && <ChatReacts reacts={m.reacts} mine={myChatName} choices={chatChoices} onReact={(emoji) => send({ type: 'chat-react', id: m.id, emoji })} />}
                        </div>
                      </li>
                    );
                  })(),
                )}
              </ol>

              {/^\.(\s|$)/.test(chatText) && mediaSrc ? (
                <div className="relative h-0 shrink-0">
                  <span className="absolute inset-x-0 bottom-0 truncate bg-background px-4 py-1 text-xs text-muted-foreground">
                    “.” sends this moment, <b className="font-mono font-medium text-[var(--link)]">{formatClock(currentTime)}</b>, for everyone to tap
                  </span>
                </div>
              ) : typers.length > 0 && (
                <div className="relative h-0 shrink-0" role="status">
                  <span className="absolute inset-x-0 bottom-0 truncate bg-background px-4 py-1 text-xs text-muted-foreground">
                    {typers.length > 2 ? 'Several people are' : `${typers.join(' and ')} ${typers.length > 1 ? 'are' : 'is'}`} typing…
                  </span>
                </div>
              )}

              {/* Horizontally scrolling Emoji Bar (NO "React on video" header, NO "More emojis" button!) */}
              {chatEmojiShown && (
                <div data-emoji-row className="border-t border-border px-2 py-1.5 shrink-0">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar touch-pan-x">
                    {reactions.map((em) => (
                      <HoldEmoji
                        key={em}
                        emoji={em}
                        onSend={sendReact}
                        onCustomize={customizeReactions}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[21px] hover:bg-[var(--hover)] active:scale-110 transition-transform cursor-pointer"
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Chat Composer: Emoji toggle on left, auto-growing textarea, ArrowUp send button */}
              <form
                onSubmit={sendChat}
                className="flex shrink-0 items-end gap-[6px] border-t border-border px-[10px] py-2"
                style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
              >
                <button
                  type="button"
                  onClick={() => (inAnyFullscreen ? setPref('emojiRow', !prefs.emojiRow) : setChatEmojiOpen((v) => !v))}
                  title="Reactions (r)"
                  aria-label="Reactions"
                  className="sang-icon-btn !h-[36px] !w-[36px]"
                >
                  {chatEmojiShown ? <SmileFilled className="h-5 w-5" /> : <SmilePlus className="h-5 w-5" />}
                </button>
                {chatOff ? (
                  <p className="m-0 flex min-h-[36px] flex-1 items-center text-[13px] text-muted-foreground">Chat is off in this room</p>
                ) : (<>
                <textarea
                  ref={chatInputRef}
                  rows={1}
                  maxLength={1000}
                  value={chatText}
                  onChange={(e) => {
                    setChatText(e.target.value);
                    if (e.target.value.trim() && Date.now() - typedAtRef.current > TYPING_MS) {
                      typedAtRef.current = Date.now();
                      send({ type: 'typing' });
                    }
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
                  className="min-h-[36px] max-h-[104px] flex-1 resize-none rounded-[18px] bg-[var(--chip)] px-3.5 pb-[7px] pt-[9px] text-sm leading-5 text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-[var(--link)]"
                />
                <button
                  type="submit"
                  disabled={!chatText.trim()}
                  title="Send"
                  aria-label="Send"
                  className={`grid h-[36px] w-[36px] shrink-0 place-items-center rounded-full transition-colors cursor-pointer disabled:cursor-default ${
                    chatText.trim()
                      ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)] hover:opacity-90'
                      : 'bg-[var(--chip)] text-muted-foreground'
                  }`}
                >
                  <ArrowUp className="h-5 w-5" />
                </button>
                </>)}
              </form>
              </>)}
        </aside>
        )}

        {!minimized && (
          <Presence show={chatOpen && queueOpen && (syncedQueue.length > 0 || listPlace.before.length > 0)} ms={beside ? 0 : 200}>
            {(leaving) => (
              <QueuePanel
                items={syncedQueue}
                before={listPlace.before}
                onPlayBefore={playEarlier}
                now={mediaSrc || roomState?.movie ? { title: watchTitle, source: nowPlaying, thumb: roomState?.media?.thumb } : null}
                leaving={leaving}
                side={beside ? queueSwipe : null}
                canSave={canSaveToPlaylist}
                onClose={hideQueue}
                onPlay={(q, i) => {
                  if (i > 0) send({ type: 'queue-move', from: i, to: 0 });
                  send({ type: 'queue-play-next', id: q.id });
                }}
                onRemove={(id) => send({ type: 'queue-remove', id })}
                onMove={(from, to) => send({ type: 'queue-move', from, to })}
                me={myName}
                onMore={() => setQueueMenu(true)}
                onSave={() => setSavingQueue(true)}
                onAdd={() => setLibOpen(true)}
              />
            )}
          </Presence>
        )}

        {/* What this room can play: under the video on a phone, over the queue if that's open. */}
        {!minimized && (
          <Presence show={libOpen} ms={isDesktop || beside ? 0 : 200}>
            {(leaving) => (
            <AddVideosSheet
              panel={!isDesktop}
              leaving={leaving}
              side={beside ? addSwipe : null}
              noX={beside && !isDesktop && !queueOpen}
              onClose={() => setLibOpen(false)}
              movies={moviesData?.movies || []}
              libraries={moviesData?.libraries || []}
              playing={roomState?.movie}
              queued={queuedKeys}
              query={libQuery}
              setQuery={setLibQuery}
              emptyText={emptyLibraryText}
              onPlay={selectMovie}
              onQueue={(m) => {
                send({ type: 'queue-add', ...(m.path.startsWith('url:') ? { url: m.link || m.path.slice(4) } : { movie: m.path }), title: tidyTitle(m.name) });
                toast.success(`Added ${tidyTitle(m.name)} to the queue`);
              }}
              onPlayAll={(name, films) => {
                const [first, ...rest] = films.filter((m) => m.playable || m.drive || m.yt || m.link);
                if (!first) return;
                selectMovie(first);
                if (rest.length) send({ ...queueMessage(name, rest.map((m) => ({ path: m.path, title: tidyTitle(m.name) }))), replace: true });
              }}
              onLink={() => { setLibOpen(false); setLinkOpen(true); }}
              onFile={() => { setLibOpen(false); p2pFileInputRef.current?.click(); }}
              onRefresh={() => void refetchMovies()}
            />
            )}
          </Presence>
        )}

        {/* 4. FLOATING MOVABLE, RESIZABLE CALL BUBBLES (tap one for its buttons) */}
        <CallBubblesLayer
          callState={callState}
          users={roomState?.users || []}
          myId={myId}
          myName={myName}
          playerRef={playerRef}
          minimized={minimized}
          onMute={(uid) => callRef.current?.muteOther(uid)}
          onOwnMic={() => void callRef.current?.toggleMic()}
          onCamOff={(uid) => callRef.current?.camOffOther(uid)}
          onOwnCam={() => void callRef.current?.toggleCam()}
          onTalk={(on) => void callRef.current?.talk(on)}
          deaf={deaf}
        />

      {/* SHEETS LIVE INSIDE <main ref={stageRef}> SO SETTINGS & MENUS WORK IN NATIVE FULLSCREEN! */}
      {!minimized && (
      <>
      <MenuSheet
        menu={queueMenu ? { title: 'Queue', actions: [{ label: 'Clear the queue', icon: Trash2, sub: 'What’s playing carries on', danger: true, onClick: () => { hideQueue(); send({ type: 'queue-clear' }); } }] } : null}
        onClose={() => setQueueMenu(false)}
      />
      <SaveQueueSheet
        open={savingQueue}
        onClose={() => setSavingQueue(false)}
        suggested={solo ? watchTitle : roomName}
        playing={Boolean(roomState?.movie)}
        now={nowPlaying}
        queue={syncedQueue}
      />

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
            <label className="text-xs font-medium text-muted-foreground">Name (optional)</label>
            <Input maxLength={120} placeholder="Empty: the name it comes with" aria-label="Name" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} />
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
            <Link to="/rooms" className="sang-chip-btn !h-8 !text-xs">
              <Home className="h-3.5 w-3.5" /> All rooms
            </Link>
            <button type="button" onClick={() => void shareRoom()} className="sang-chip-btn !h-8 !text-xs">
              {copiedShare ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Share2 className="h-3.5 w-3.5" />}
              {copiedShare ? 'Copied' : roomMeta?.visibility === 'private' ? 'Private: change to share' : 'Share link'}
            </button>
          </div>

          <button type="button" onClick={() => { setMenuOpen(false); setLibOpen(true); }} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <ListPlus className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Add videos</b>
              <small className="block text-xs text-muted-foreground">Play something else, or put it in the queue</small>
            </span>
          </button>

          <Link to="/rooms/$roomId" params={{ roomId }} onClick={() => setMenuOpen(false)} className="flex w-full items-center gap-4 px-5 py-3 hover:bg-[var(--hover)]">
            <Users className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Room details{roomState?.room?.maxPeople ? `: ${roomState.room.maxPeople} people at most` : ''}</b>
              <small className="block text-xs text-muted-foreground">Its name, what it can do, who’s inside</small>
            </span>
          </Link>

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

          {canDownload && saveStatus?.state !== 'saved' && (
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
            {peopleShown.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-5 py-2">
                <Avatar name={u.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                    {u.name} {isMe(u) ? <span className="text-muted-foreground">(you)</span> : ''}
                    {(roomState?.users || []).filter((o) => o.name === u.name).length > 1 && (
                      <Smartphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="On two devices" />
                    )}
                  </div>
                  {u.loading && <div className="text-xs text-[var(--warn)]">Buffering…</div>}
                </div>
              </li>
            ))}
          </ul>

          {!solo && (
            <button
              type="button"
              role="switch"
              aria-checked={companion}
              onClick={() => pickCompanion(companion ? 'here' : 'companion')}
              className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Smartphone className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">
                <b className="block text-[15px] font-medium">Companion device</b>
                <small className="block text-xs text-muted-foreground">{companion ? 'The film plays on your other device' : 'Play the film here'}</small>
              </span>
              <span className={`rounded-full px-2.5 py-1 text-xs ${companion ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)]'}`}>{companion ? 'On' : 'Off'}</span>
            </button>
          )}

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
          note={roomMeta.added?.length ? `Making it private sends out everyone but you and the people you added: ${roomMeta.added.join(', ')}.` : 'Making it private sends anyone else in it out at once.'}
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
      <SaveVideoSheet
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title={watchTitle}
        storage={Boolean(roomState?.copies)}
        copy={copy}
        youtube={isYouTube}
        stream={isHls}
        saved={!isYouTube && saveStatus?.state === 'saved'}
        onSaveInSang={canSaveInSang ? saveInSang : undefined}
        onDownload={canDownload && !downloading ? startExplicitDownload : undefined}
        onSaveFile={canSaveInSang && copy?.state === 'ready' && copy.src ? saveAsFile : undefined}
        onPlaylist={nowPlaying && canSaveToPlaylist ? () => setSavingItem(nowPlaying) : undefined}
      />
      <SaveToPlaylistSheet items={savingItem && [savingItem]} onClose={() => setSavingItem(null)} />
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
            <SettingRow icon={Gauge} label="Playback speed" value={!roomState?.rate || roomState.rate === 1 ? 'Normal' : `${roomState.rate}×`} onClick={() => setVideoSettingsPage('speed')} more />
            <SettingRow
              icon={Captions}
              label="Captions"
              value={isYouTube
                ? ytCaptionLang
                  ? ytCaptionTracks.find((t) => t.languageCode === ytCaptionLang)?.displayName || ytCaptionLang.toUpperCase()
                  : 'Off'
                : activeCaption < 0 || !subtitleTracks[activeCaption]
                  ? 'Off'
                  : subtitleTracks[activeCaption]!.label}
              onClick={() => setVideoSettingsPage('cc')}
              more
            />
            <SettingRow icon={ALargeSmall} label="Caption size" value={CC_LABELS[prefs.ccSize]} onClick={() => setVideoSettingsPage('ccSize')} more />
            <SettingRow
              icon={Headphones}
              label="Audio track"
              value={filmAudio.active === 0
                ? filmAudio.choices.length === 0 && filmAudio.status === 'checking' ? 'Checking…' : filmAudio.defaultLabel
                : filmAudio.choices[filmAudio.active - 1]!.label}
              onClick={() => setVideoSettingsPage('audio')}
              more
            />
            <SettingRow
              icon={Maximize2}
              label="Picture"
              value={videoScale > 1.05 ? `Zoomed ${videoScale.toFixed(1)}×` : fillMode ? 'Fill screen' : 'Fit'}
              onClick={() => {
                setFillMode((v) => !v);
                setVideoScale(1);
                setVideoPan({ x: 0, y: 0 });
                setVideoSettingsOpen(false);
              }}
            />
            {tv.ready && (
              <SettingRow icon={Cast} label="Play on a TV" value={tv.tv || (tv.found ? 'Off' : 'No TV found')} onClick={() => { setVideoSettingsOpen(false); pressTv(); }} />
            )}
            {canSaveInSang && (
              <SettingRow
                icon={Archive}
                label="Save in Sang"
                value={copySaid(copy)}
                onClick={!copy || copy.state === 'failed' ? saveInSang : undefined}
              />
            )}
            {canSaveInSang && copy?.state === 'ready' && copy.src && (
              <SettingRow icon={FileDown} label="Save to device as a file" value={copy.size ? formatBytes(copy.size) : ''} onClick={saveAsFile} />
            )}
            {videoDetailsId && (
              <Link
                to="/video/$id"
                params={{ id: videoDetailsId }}
                onClick={() => setVideoSettingsOpen(false)}
                className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)]"
              >
                <Info className="h-5 w-5 shrink-0" />
                <span className="flex-1">
                  <b className="block text-[15px] font-medium">Video details</b>
                  <small className="block text-xs text-muted-foreground">Title, playlists, visibility, and audio tracks</small>
                </span>
                <ChevronRight className="-mr-1 h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            )}
            <SettingRow icon={Moon} label="Sleep timer" value={sleepAt ? `${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60_000))} min left` : 'Off'}>
              <div className="grid grid-cols-4 gap-1.5">
                {([0, 15, 30, 60] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setSleepAt(mins ? Date.now() + mins * 60_000 : null);
                      toast.info(mins ? `Sleep timer set for ${mins} min` : 'Sleep timer off');
                    }}
                    className={`h-9 rounded-full text-[13px] font-medium cursor-pointer ${!mins && !sleepAt ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)] hover:bg-[var(--chip-hover)]'}`}
                  >
                    {mins === 0 ? 'Off' : `${mins} min`}
                  </button>
                ))}
              </div>
            </SettingRow>
            <SettingRow icon={Bluetooth} label="Bluetooth sound sync" value={`${prefs.audioOffsetMs > 0 ? '+' : ''}${prefs.audioOffsetMs} ms`}>
              <input
                type="range"
                aria-label="Bluetooth sound sync"
                min={-300}
                max={300}
                step={25}
                value={prefs.audioOffsetMs}
                onChange={(e) => setPref('audioOffsetMs', Number(e.target.value))}
                className="block w-full accent-[var(--coral)] cursor-pointer"
              />
            </SettingRow>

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
              <ChevronRight className="-mr-1 h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </div>
        )}

        {videoSettingsPage === 'speed' && (
          <div className="pb-3">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-4 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-5 w-5" /> Back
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
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-4 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-5 w-5" /> Back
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
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-4 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-5 w-5" /> Back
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
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-4 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-5 w-5" /> Back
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
                key={tr.local ? 'local' : tr.src || tr.track!.number}
                type="button"
                onClick={() => { filmAudio.pick(i + 1); setVideoSettingsOpen(false); }}
                className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
              >
                <Check className={`h-5 w-5 text-[var(--coral)] ${filmAudio.active === i + 1 ? 'opacity-100' : 'opacity-0'}`} />
                <span className="min-w-0 flex-1 truncate text-[15px]">{tr.label}</span>
                {tr.local && <span className="shrink-0 text-xs text-muted-foreground">Local</span>}
              </button>
            ))}
            {filmAudio.status === 'checking' && (
              <p className="px-5 py-1.5 text-xs text-muted-foreground">Checking embedded tracks…</p>
            )}
            <div className="flex items-center gap-2 px-5 pt-2">
              <Button size="sm" variant="secondary" className="flex-1" onClick={() => audioFileInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Load local audio file
              </Button>
              {filmAudio.localTrack && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    filmAudio.removeLocal();
                    toast.info('Removed local audio');
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </Button>
              )}
            </div>
            {videoDetailsId && (
              <div className="px-5 pt-2">
                <Link
                  to="/video/$id"
                  params={{ id: videoDetailsId }}
                  onClick={() => setVideoSettingsOpen(false)}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--chip)] px-3 text-xs font-medium hover:bg-[var(--chip-hover)]"
                >
                  <Headphones className="h-3.5 w-3.5" /> Manage uploaded tracks
                </Link>
              </div>
            )}
            {filmAudio.separate && (
              <div className="px-5 pt-3">
                <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                  <span>Audio sync offset</span>
                  <span className="tabular-nums">
                    {filmAudio.offsetMs > 0 ? '+' : ''}{(filmAudio.offsetMs / 1000).toFixed(1)}s
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {([
                    { label: '-0.5s', delta: -500 },
                    { label: '-0.1s', delta: -100 },
                    { label: 'Reset', delta: null },
                    { label: '+0.1s', delta: 100 },
                    { label: '+0.5s', delta: 500 },
                  ] as const).map(({ label, delta }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => filmAudio.setOffsetMs(delta === null ? 0 : filmAudio.offsetMs + delta)}
                      className="h-9 rounded-full bg-[var(--chip)] text-[12px] font-medium hover:bg-[var(--chip-hover)] cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="px-5 pt-2 text-xs text-muted-foreground">
              Only you hear this. Local audio stays on this device and is never uploaded. Another embedded language can use more data unless the film is saved here.
            </p>
          </div>
        )}

        {videoSettingsPage === 'app' && (
          <div className="pb-4">
            <button type="button" onClick={() => setVideoSettingsPage('main')} className="flex w-full items-center gap-4 px-5 py-2 text-sm text-muted-foreground hover:bg-[var(--hover)] cursor-pointer">
              <ArrowLeft className="h-5 w-5" /> Back to video settings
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
                  <div className="text-[15px] font-medium">Special effects</div>
                  <div className="text-xs text-muted-foreground">{EFFECTS_NOTE}</div>
                </div>
                <Switch checked={prefs.emojiEffects} onCheckedChange={(v) => setPref('emojiEffects', v)} aria-label="Special effects" />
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
                  <div className="text-xs text-muted-foreground">The film drops to half its volume while someone in the call speaks</div>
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
              <div className="px-5 py-3"><NoiseCancelSetting /></div>
            </div>

            <div className="flex items-center justify-between gap-2 px-5 pt-3 pb-1">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Your reactions</span>
              <button type="button" className="sang-chip-btn" onClick={resetBar}>Reset</button>
            </div>
            <div className="px-5 pt-1 pb-2"><ReactionsSetup /></div>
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

      {guideFits && keyboardHelp === 'guide' && (
        <KeyboardGuide onClose={() => setKeyboardHelp(null)} onShowSpot={() => { setQueueOpen(false); setKeyboardHelp('spot'); }} />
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
            ['.', 'In the chat: send this moment as a time to tap'],
            ['/', 'Add videos'],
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
