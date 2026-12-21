import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Hls from 'hls.js';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Download,
  EarOff,
  FastForward,
  Film,
  Home,
  Keyboard,
  Library,
  Link2,
  ListVideo,
  LogOut,
  Maximize,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  MoreHorizontal,
  Pause,
  PhoneOff,
  PictureInPicture2,
  Play,
  Plus,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Settings,
  Share2,
  Smile,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_EMOJIS,
  EMOJI_FX,
  EXTRA_EMOJIS,
  formatClock,
  nameHue,
  oneEmoji,
  tidyTitle,
  type ChatMessage,
  type MovieItem,
  type RoomState,
} from '@sang/core';
import { api } from '@/lib/api';
import {
  deviceSaveData,
  myEmojis,
  usePrefs,
  type DataMode,
  type ThemeChoice,
} from '@/lib/prefs';
import { createUnifiedCall, type CallStatus } from '@/lib/call';
import { createFilmSaver, type SaveStatus } from '@/lib/saver';
import { Avatar } from '@/components/Avatar';
import { InstallButton } from '@/components/InstallButton';
import { useShell } from '@/components/ShellContext';
import { Button } from '@/components/ui/button';
import { Input, Sheet, Switch } from '@/components/ui/primitives';

interface FloatingReaction {
  id: number;
  emoji: string;
  who: string;
  leftPct: number;
  swayPx: number;
  tiltDeg: number;
  count: number;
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

function ytIdFromUrl(u?: string | null): string | null {
  if (!u) return null;
  const m = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1]! : null;
}

function CallBubble({
  name,
  stream,
  muted,
  speaking,
  camOff,
  micOff,
  isMe,
}: {
  name: string;
  stream: MediaStream | null;
  muted: boolean;
  speaking: boolean;
  camOff?: boolean;
  micOff?: boolean;
  isMe?: boolean;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().catch(() => {});
  }, [stream]);

  return (
    <div
      className={`relative h-14 w-14 md:h-16 md:w-16 overflow-hidden rounded-full bg-zinc-900 shadow-lg transition-all ${
        speaking ? 'ring-2 ring-[#2ba640]' : 'ring-2 ring-white/20'
      }`}
      title={name}
    >
      {stream && (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={muted}
          className={`h-full w-full object-cover ${isMe ? '-scale-x-100' : ''} ${camOff ? 'opacity-0' : ''}`}
        />
      )}
      {(!stream || camOff) && (
        <div className="absolute inset-0 grid place-items-center">
          <Avatar name={name} size="lg" className="h-full w-full" />
        </div>
      )}
      {micOff && (
        <span className="absolute bottom-1 left-1/2 -translate-x-1/2 grid h-4 w-4 place-items-center rounded-full bg-[#c62828] text-white">
          <MicOff className="h-2.5 w-2.5" />
        </span>
      )}
    </div>
  );
}

export function WatchPage() {
  const { roomId } = useParams({ from: '/r/$roomId' });
  const search = useSearch({ from: '/r/$roomId' });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [prefs, setPref] = usePrefs();
  const { setMini } = useShell();

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const callRef = useRef<ReturnType<typeof createUnifiedCall> | null>(null);
  const saverRef = useRef<ReturnType<typeof createFilmSaver> | null>(null);
  const messagesListRef = useRef<HTMLOListElement | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbVidRef = useRef<HTMLVideoElement | null>(null);
  const lastThumbAtRef = useRef<number>(-1);
  const holdTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const { data: roomMeta } = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => api.room(roomId),
  });
  const { data: allRooms = [] } = useQuery({
    queryKey: ['rooms'],
    queryFn: () => api.rooms(),
    staleTime: 20_000,
  });
  const { data: moviesData, refetch: refetchMovies } = useQuery({
    queryKey: ['movies', roomId],
    queryFn: () => api.movies({ room: roomId }),
    staleTime: 20_000,
  });

  // Identity (account username on hosted, local name prompt on PC mode)
  const [localName, setLocalName] = useState(() => localStorage.getItem('wp-name') || '');
  const [nameInput, setNameInput] = useState(() => localStorage.getItem('wp-name') || '');
  const myName = me?.user?.name || localName;
  const needsName = Boolean(me && !me.hosted && !myName);

  // Room state & WS
  const [connState, setConnState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [myId, setMyId] = useState<number | null>(null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [unread, setUnread] = useState(0);
  const [chatOpen, setChatOpen] = useState(true);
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
  const [holding2x, setHolding2x] = useState(false);
  const [ripple, setRipple] = useState<{ side: 'left' | 'right'; sec: number } | null>(null);
  const [seekTip, setSeekTip] = useState<{ x: number; sec: number; hasFrame: boolean } | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null);
  const [endedPrompt, setEndedPrompt] = useState(false);

  // Sheets & Drawers (exact pre-prototype sheets)
  const [guideOpen, setGuideOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
  const [libTab, setLibTab] = useState<'library' | 'queue'>('library');
  const [libQuery, setLibQuery] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkHeaders, setLinkHeaders] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [emojiSlot, setEmojiSlot] = useState<number | null>(null);
  const [customEmojiText, setCustomEmojiText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [topSearch, setTopSearch] = useState('');

  // Emoji bar (single portrait strip + draggable side-docked fullscreen rail)
  const [chatEmojiOpen, setChatEmojiOpen] = useState(false);
  const [fsRailOpen, setFsRailOpen] = useState(false);
  const [reactMore, setReactMore] = useState(false);
  const [railPos, setRailPos] = useState<{ side: 'right' | 'left' | 'float'; x: number; y: number }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('sang-rail-pos') || 'null');
      if (saved && (saved.side === 'right' || saved.side === 'left' || saved.side === 'float')) return saved;
    } catch {}
    return { side: 'right', x: 16, y: 120 };
  });
  const railDragRef = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  // Fullscreen draggable floating chat
  const [chatFloat, setChatFloat] = useState<{ floating: boolean; x: number; y: number }>({
    floating: false,
    x: 24,
    y: 56,
  });
  const chatDragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);

  // Floating reactions & edge FX
  const [floats, setFloats] = useState<FloatingReaction[]>([]);
  const [fxPulses, setFxPulses] = useState<FxPulse[]>([]);
  const nextIdRef = useRef(1);

  // Up Next reorderable folder queue
  const [queue, setQueue] = useState<MovieItem[]>([]);
  useEffect(() => {
    if (moviesData?.movies) setQueue(moviesData.movies);
  }, [moviesData]);

  // Unified Call state
  const [callState, setCallState] = useState<CallStatus>({
    joined: false,
    joining: false,
    cam: false,
    hasCam: false,
    mic: true,
    focus: false,
    error: '',
    speaking: new Set(),
    othersTalking: false,
    local: null,
    remote: new Map(),
  });

  const myIdRef = useRef<number | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const prefsRef = useRef(prefs);
  useEffect(() => { chatOpenRef.current = chatOpen; }, [chatOpen]);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);

  const emojiRow = myEmojis(prefs);

  // Remember last room for Home quick-launch
  useEffect(() => {
    localStorage.setItem('wp-last-room', roomId);
  }, [roomId]);

  // Visual Viewport (--app-h) fix from 9b8017d: keeps phone chat composer above bottom edge after keyboard closes!
  useEffect(() => {
    const syncViewport = () => {
      const h = window.visualViewport?.height || window.innerHeight;
      if (rootRef.current) rootRef.current.style.setProperty('--app-h', `${Math.round(h)}px`);
      if (window.innerWidth < 1000 && window.scrollY !== 0) window.scrollTo(0, 0);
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

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  // Init Unified Call & Film Saver once
  useEffect(() => {
    const c = createUnifiedCall({
      send,
      onChange: (st) => setCallState(st),
      getHeadphones: () => prefsRef.current.headphones,
    });
    callRef.current = c;
    const s = createFilmSaver((st) => setSaveStatus(st));
    saverRef.current = s;
    return () => {
      c.leave();
      s.stop();
    };
  }, [send]);

  const pushReaction = useCallback((emoji: string, who: string) => {
    if (!prefsRef.current.reactions) return;
    const fx = EMOJI_FX[emoji];
    if (fx) {
      const fxId = nextIdRef.current++;
      setFxPulses((prev) => [...prev.slice(-2), { id: fxId, cls: `fx-${fx}` }]);
      window.setTimeout(() => setFxPulses((prev) => prev.filter((x) => x.id !== fxId)), 1400);
    }
    setFloats((prev) => {
      const existing = prev.find((f) => f.emoji === emoji);
      if (existing) {
        return prev.map((f) => (f.id === existing.id ? { ...f, count: f.count + 1, who } : f));
      }
      const id = nextIdRef.current++;
      const next: FloatingReaction = {
        id,
        emoji,
        who,
        leftPct: 12 + Math.random() * 76,
        swayPx: (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 18),
        tiltDeg: (Math.random() > 0.5 ? 1 : -1) * (4 + Math.random() * 8),
        count: 1,
      };
      window.setTimeout(() => setFloats((cur) => cur.filter((x) => x.id !== id)), 2800);
      return [...prev.slice(-13), next];
    });
  }, []);

  // Connect Room WebSocket (keep stable — do NOT depend on myId or chatOpen!)
  const pendingLaunchRef = useRef<{ play?: string; link?: string; t?: string } | null>(
    search.play || search.link ? { play: search.play, link: search.link, t: search.t } : null,
  );

  useEffect(() => {
    if (!myName) return;
    let closed = false;
    let retryTimer = 0;

    const connect = () => {
      if (closed) return;
      setConnState('connecting');
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${location.host}/ws?room=${encodeURIComponent(roomId)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnState('open');
        ws.send(JSON.stringify({ type: 'hello', name: myName }));
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const t = msg.type;
        if (t === 'welcome') {
          const id = Number(msg.id);
          myIdRef.current = id;
          setMyId(id);
          if (Array.isArray(msg.chat)) setMessages(msg.chat as ChatMessage[]);
          const launch = pendingLaunchRef.current;
          if (launch) {
            pendingLaunchRef.current = null;
            if (launch.link) {
              ws.send(JSON.stringify({ type: 'link', url: launch.link }));
            } else if (launch.play) {
              if (launch.play.startsWith('drive:')) {
                ws.send(JSON.stringify({ type: 'link', url: `https://drive.google.com/file/d/${launch.play.slice(6)}/view` }));
              } else {
                ws.send(JSON.stringify({ type: 'select', movie: launch.play }));
              }
              if (launch.t && Number(launch.t) > 0) {
                window.setTimeout(() => ws.send(JSON.stringify({ type: 'seek', pos: Number(launch.t) })), 400);
              }
            }
          }
        } else if (t === 'state') {
          setRoomState(msg as unknown as RoomState);
        } else if (t === 'chat') {
          const cm = msg as unknown as ChatMessage;
          setMessages((prev) => [...prev.slice(-199), cm]);
          if (!chatOpenRef.current && cm.fromId !== myIdRef.current) {
            setUnread((u) => u + 1);
            if (prefsRef.current.toasts && !cm.system && cm.from) {
              const tid = nextIdRef.current++;
              setChatToasts((prev) => [...prev.slice(-2), { id: tid, from: cm.from!, text: cm.text }]);
              window.setTimeout(() => setChatToasts((cur) => cur.filter((x) => x.id !== tid)), 4500);
            }
          }
        } else if (t === 'react') {
          pushReaction(String(msg.emoji || ''), String(msg.from || ''));
        } else if (t === 'link-status') {
          const txt = String(msg.text || '');
          if (msg.ok === false) toast.error(txt);
          else if (!msg.pending && txt) toast.success(txt);
        } else if (t === 'error') {
          toast.error(String(msg.text || 'Error'));
        } else if (t === 'call-rtc') {
          void callRef.current?.signal(
            Number(msg.from),
            msg.data as { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
          );
        } else if (t === 'call-full') {
          callRef.current?.full(Number(msg.max || 4));
        }
      };

      ws.onclose = (e) => {
        setConnState('closed');
        if (e.code === 4404) {
          toast.error('This room no longer exists');
          void navigate({ to: '/' });
          return;
        }
        if (e.code === 4003) {
          toast.error('You were removed from this room');
          return;
        }
        if (!closed) retryTimer = window.setTimeout(connect, 2000);
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, [roomId, myName, navigate, pushReaction]);

  // Keep call roster synced
  useEffect(() => {
    if (roomState?.users && myId !== null) {
      callRef.current?.setRoom(myId, roomState.users);
    }
  }, [roomState?.users, myId]);

  // Auto-scroll ONLY the chat list (never scroll the window!)
  useEffect(() => {
    const el = messagesListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Resolve active media source
  const mediaSrc = useMemo(() => {
    if (!roomState?.movie && !roomState?.media) return null;
    const m = roomState.media;
    if (m?.src) return m.src;
    if (m?.url) return m.url;
    if (roomState.movie) return `/media/${roomState.movie.split('/').map(encodeURIComponent).join('/')}`;
    return null;
  }, [roomState?.movie, roomState?.media]);

  const ytId = useMemo(
    () => (roomState?.media?.kind === 'yt' ? roomState.media.id || ytIdFromUrl(mediaSrc) : ytIdFromUrl(mediaSrc)),
    [roomState?.media, mediaSrc],
  );
  const isYouTube = Boolean(ytId);

  // Load media into <video> (HLS or native MP4/Drive) + respect Data Mode saver
  const loadedSrcRef = useRef<string | null>(null);
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || isYouTube || !mediaSrc) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      loadedSrcRef.current = null;
      saverRef.current?.stop();
      return;
    }
    if (loadedSrcRef.current === mediaSrc) return;
    loadedSrcRef.current = mediaSrc;
    setEndedPrompt(false);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls = roomState?.media?.kind === 'hls' || /\.m3u8(\?|$)/i.test(mediaSrc);
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(mediaSrc);
      hls.attachMedia(vid);
    } else {
      vid.src = mediaSrc;
      vid.load();
    }

    const title = roomState?.media?.title || tidyTitle(roomState?.movie || '') || 'Film';
    if (!isHls && roomState?.movie) {
      void saverRef.current?.start(mediaSrc, { path: roomState.movie, title });
    }
  }, [mediaSrc, isYouTube, roomState?.media?.kind, roomState?.media?.title, roomState?.media?.size, roomState?.movie, prefs.dataMode]);

  // Server-authoritative playback clock sync
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !roomState || isYouTube) return;
    const elapsed = roomState.running ? Math.max(0, (Date.now() - roomState.at) / 1000) * (roomState.rate || 1) : 0;
    const target = (roomState.pos || 0) + elapsed;
    if (vid.readyState >= 1 && !seeking && Math.abs(vid.currentTime - target) > 0.75) {
      vid.currentTime = target;
    }
    if (vid.playbackRate !== (roomState.rate || 1)) vid.playbackRate = roomState.rate || 1;
    if (roomState.running) {
      if (vid.paused) {
        void vid
          .play()
          .then(() => setNeedsTap(false))
          .catch(() => setNeedsTap(true));
      }
    } else if (!vid.paused) {
      vid.pause();
    }
  }, [roomState, isYouTube, seeking]);

  // Apply volume & optional film ducking (never touched by WebRTC call!)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const duckMult = prefs.duck && !callState.focus && callState.othersTalking ? 0.28 : 1;
    vid.muted = muted;
    vid.volume = Math.max(0, Math.min(1, volume * duckMult));
  }, [muted, volume, prefs.duck, callState.focus, callState.othersTalking]);

  // Shorter smooth controls auto-hide (1.8s touch / 2.2s mouse)
  const scheduleHide = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    const ms = window.matchMedia('(pointer: coarse)').matches ? 1800 : 2200;
    idleTimerRef.current = window.setTimeout(() => {
      if (roomState?.running && !seeking) setControlsShown(false);
    }, ms);
  }, [roomState?.running, seeking]);

  const wakeControls = useCallback(() => {
    setControlsShown(true);
    scheduleHide();
  }, [scheduleHide]);

  // Fullscreen tracking — default attach emoji rail on side when entering fullscreen!
  useEffect(() => {
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      setFsRailOpen(fs);
      if (!fs) setChatFloat((c) => ({ ...c, floating: false }));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    else await el.requestFullscreen().catch(() => {});
  };

  // Playback actions
  const togglePlay = useCallback(() => {
    const pos = videoRef.current?.currentTime ?? roomState?.pos ?? 0;
    send({ type: roomState?.playing ? 'pause' : 'play', pos });
  }, [roomState?.playing, roomState?.pos, send]);

  const seekTo = useCallback(
    (pos: number) => {
      const clamped = Math.max(0, Math.min(duration || 1e9, pos));
      setCurrentTime(clamped);
      if (videoRef.current) videoRef.current.currentTime = clamped;
      send({ type: 'seek', pos: clamped });
    },
    [duration, send],
  );

  // Enter Movable PiP Mini Player (navigates Home while keeping film playing in draggable PiP box!)
  const enterMiniPlayer = useCallback(() => {
    if (!mediaSrc || isYouTube) {
      void navigate({ to: '/' });
      return;
    }
    setMini({
      roomId,
      roomName: roomMeta?.name || roomId,
      title: roomState?.media?.title || tidyTitle(roomState?.movie || '') || 'Playing',
      src: mediaSrc,
      currentTime: videoRef.current?.currentTime ?? currentTime,
      playing: Boolean(roomState?.running),
    });
    void navigate({ to: '/' });
  }, [mediaSrc, isYouTube, navigate, setMini, roomId, roomMeta?.name, roomState, currentTime]);

  const selectMovie = (m: MovieItem) => {
    setLibOpen(false);
    setEndedPrompt(false);
    if (m.path.startsWith('drive:')) {
      send({ type: 'link', url: `https://drive.google.com/file/d/${m.path.slice(6)}/view` });
    } else {
      send({ type: 'select', movie: m.path });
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
    send({ type: 'react', emoji });
  }, [send]);

  // Keyboard shortcuts (exact 9b8017d parity)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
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
      } else if (e.key === 'm') {
        setMuted((v) => !v);
      } else if (e.key === 'f') {
        void toggleFullscreen();
      } else if (e.key === 't') {
        setPref('cinema', !prefs.cinema);
      } else if (e.key === 'i') {
        enterMiniPlayer();
      } else if (e.key === 'C' && e.shiftKey) {
        setChatOpen((v) => !v);
      } else if (e.key === 'r') {
        if (isFullscreen) setFsRailOpen((v) => !v);
        else setChatEmojiOpen((v) => !v);
      } else if (e.shiftKey && e.code.startsWith('Digit')) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx < emojiRow.length) sendReact(emojiRow[idx]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, seekTo, currentTime, prefs.cinema, setPref, enterMiniPlayer, isFullscreen, emojiRow, sendReact]);

  // Up Next reorderable queue helpers
  const currentIdx = useMemo(() => queue.findIndex((m) => m.path === roomState?.movie), [queue, roomState?.movie]);
  const upNext = currentIdx >= 0 && currentIdx + 1 < queue.length ? queue[currentIdx + 1]! : null;

  const moveQueue = (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= queue.length) return;
    setQueue((prev) => {
      const next = [...prev];
      const tmp = next[idx]!;
      next[idx] = next[j]!;
      next[j] = tmp;
      return next;
    });
  };

  // Local-only hover scrub preview (timestamp + canvas frame ONLY when buffered/saved locally -> $0 server cost)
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
      try {
        tv.currentTime = sec;
      } catch {}
    }
  };

  // Drag fullscreen emoji rail (snaps left/right OR floats freely)
  const dragRailStart = (e: React.PointerEvent) => {
    if (!isFullscreen) return;
    if ((e.target as HTMLElement).closest('button')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    railDragRef.current = { sx: e.clientX, sy: e.clientY, ox: rect.left, oy: rect.top, moved: false };
  };
  const dragRailMove = (e: React.PointerEvent) => {
    const d = railDragRef.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.sx) > 5 || Math.abs(e.clientY - d.sy) > 5) d.moved = true;
    const stageRect = stageRef.current?.getBoundingClientRect();
    if (!stageRect) return;
    const nx = Math.max(8, Math.min(stageRect.width - 60, d.ox - stageRect.left + (e.clientX - d.sx)));
    const ny = Math.max(12, Math.min(stageRect.height - 80, d.oy - stageRect.top + (e.clientY - d.sy)));
    setRailPos({ side: 'float', x: nx, y: ny });
  };
  const dragRailEnd = () => {
    const d = railDragRef.current;
    railDragRef.current = null;
    if (!d || !d.moved) return;
    const stageRect = stageRef.current?.getBoundingClientRect();
    if (!stageRect) return;
    let next = railPos;
    if (railPos.x < 48) next = { side: 'left', x: 12, y: railPos.y };
    else if (railPos.x > stageRect.width - 96) next = { side: 'right', x: 12, y: railPos.y };
    setRailPos(next);
    localStorage.setItem('sang-rail-pos', JSON.stringify(next));
  };

  // Drag fullscreen chat header to float over the film
  const dragChatStart = (e: React.PointerEvent) => {
    if (!isFullscreen) return;
    if ((e.target as HTMLElement).closest('button')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    const stRect = stageRef.current?.getBoundingClientRect();
    chatDragRef.current = {
      sx: e.clientX,
      sy: e.clientY,
      ox: rect.left - (stRect?.left || 0),
      oy: rect.top - (stRect?.top || 0),
    };
  };
  const dragChatMove = (e: React.PointerEvent) => {
    const d = chatDragRef.current;
    if (!d) return;
    const stRect = stageRef.current?.getBoundingClientRect();
    if (!stRect) return;
    const nx = Math.max(8, Math.min(stRect.width - 260, d.ox + (e.clientX - d.sx)));
    const ny = Math.max(8, Math.min(stRect.height - 200, d.oy + (e.clientY - d.sy)));
    setChatFloat({ floating: true, x: nx, y: ny });
  };
  const dragChatEnd = () => {
    const d = chatDragRef.current;
    chatDragRef.current = null;
    if (!d) return;
    const stRect = stageRef.current?.getBoundingClientRect();
    if (stRect && chatFloat.x > stRect.width - 320) {
      setChatFloat((c) => ({ ...c, floating: false }));
    }
  };

  // Player tap / double-tap ±10s / hold-for-2×
  const onStagePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, a, .sang-emoji-rail')) return;
    if (e.button !== 0) return;
    holdTimerRef.current = window.setTimeout(() => {
      setHolding2x(true);
      send({ type: 'hold', on: true });
    }, 360);
  };
  const onStagePointerUp = (e: React.PointerEvent) => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holding2x) {
      setHolding2x(false);
      send({ type: 'hold', on: false });
      return;
    }
    if ((e.target as HTMLElement).closest('button, input, a, .sang-emoji-rail')) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const now = Date.now();
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;

    if (isCoarse && (relX < 0.35 || relX > 0.65)) {
      const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right';
      if (lastTapRef.current && lastTapRef.current.side === side && now - lastTapRef.current.time < 320) {
        if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
        lastTapRef.current = null;
        const delta = side === 'left' ? -10 : 10;
        seekTo(currentTime + delta);
        setRipple({ side, sec: Math.abs(delta) });
        window.setTimeout(() => setRipple(null), 650);
        return;
      }
      lastTapRef.current = { time: now, side };
      tapTimerRef.current = window.setTimeout(() => {
        setControlsShown((v) => !v);
        scheduleHide();
      }, 250);
      return;
    }

    if (isCoarse) {
      setControlsShown((v) => !v);
      scheduleHide();
    } else {
      togglePlay();
      wakeControls();
    }
  };

  const shareRoom = async () => {
    const url = location.href.split('?')[0]!;
    try {
      if (navigator.share) await navigator.share({ title: roomMeta?.name || 'Sang room', url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success('Room link copied');
      }
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        toast.success('Room link copied');
      } catch {}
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
      void navigate({ to: '/' });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // PC mode name prompt (never appears on hosted account-only Sang)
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

  const roomName = roomMeta?.name || roomId;
  const watchTitle = tidyTitle(roomState?.media?.title || roomState?.movie || '') || 'Nothing playing';
  const peopleCount = roomState?.users.length ?? 0;
  const peopleNames = (roomState?.users || [])
    .map((u) => (u.id === myId ? 'You' : u.name))
    .join(', ');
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
  const connRing =
    connState === 'open'
      ? 'ring-transparent'
      : connState === 'connecting'
        ? 'ring-[var(--warn)]'
        : 'ring-[var(--coral)]';

  return (
    <div
      ref={rootRef}
      className={`sang-watch-root ${prefs.cinema ? 'cinema' : ''} ${!controlsShown ? 'is-idle' : ''}`}
    >
      {/* Desktop Watch Topbar — matches docs/watch.png (hidden on mobile <600px, NO duplicate Library button) */}
      <header className="sang-watch-topbar sticky top-0 z-30 flex h-14 items-center justify-between gap-4 bg-background px-4 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            className="sang-icon-btn"
            aria-label="Menu"
          >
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setConfirmDelete(false);
              setMenuOpen(true);
            }}
            title="Room, people and settings"
            aria-label="Room, people and settings"
            className="sang-icon-btn"
          >
            <span className={`rounded-full ring-2 ring-offset-2 ring-offset-background ${connRing}`}>
              <Avatar name={myName || 'S'} size="sm" />
            </span>
          </button>
        </div>
      </header>

      {/* Slide-over Watch Guide Drawer */}
      {guideOpen && (
        <>
          <div className="fixed inset-0 z-35 bg-black/50" onClick={() => setGuideOpen(false)} />
          <nav className="fixed left-0 top-0 bottom-0 z-40 w-60 overflow-y-auto bg-popover p-3 shadow-2xl">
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
            <button
              type="button"
              onClick={() => { setGuideOpen(false); setLibOpen(true); }}
              className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer"
            >
              <Library className="h-5 w-5" /> Library
            </button>
            <Link to="/saved" className="flex h-10 items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)]">
              <Download className="h-5 w-5" /> Saved films
            </Link>
            <button
              type="button"
              onClick={() => { setGuideOpen(false); setLinkOpen(true); }}
              className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer"
            >
              <Link2 className="h-5 w-5" /> Play a link
            </button>
            <hr className="my-3 border-border" />
            <div className="px-3 py-1 text-sm font-semibold">Rooms</div>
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
                <span
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold uppercase text-white"
                  style={{ background: `hsl(${nameHue(r.name)} 45% 42%)` }}
                >
                  {[...(r.name || '?').trim()][0] || '?'}
                </span>
                <span className="truncate flex-1">{r.name}</span>
                {r.people > 0 && <span className="h-2 w-2 rounded-full bg-[var(--live)]" />}
              </Link>
            ))}
            <hr className="my-3 border-border" />
            <button
              type="button"
              onClick={() => { setGuideOpen(false); setSettingsOpen(true); }}
              className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer"
            >
              <Settings className="h-5 w-5" /> Settings
            </button>
            <button
              type="button"
              onClick={() => { setGuideOpen(false); setKeysOpen(true); }}
              className="flex h-10 w-full items-center gap-5 rounded-[10px] px-3 text-sm hover:bg-[var(--hover)] cursor-pointer"
            >
              <Keyboard className="h-5 w-5" /> Keyboard shortcuts
            </button>
          </nav>
        </>
      )}

      {/* Main 3-Layout Watch Stage */}
      <main
        ref={stageRef}
        className={`sang-watch-stage ${!chatOpen ? 'chat-off' : ''} ${chatFloat.floating ? 'chat-float' : ''}`}
      >
        {/* 1. VIDEO PLAYER */}
        <section
          className="sang-watch-player relative flex items-center justify-center overflow-hidden bg-black text-white select-none"
          onMouseMove={wakeControls}
          onPointerDown={onStagePointerDown}
          onPointerUp={onStagePointerUp}
        >
          {isYouTube && ytId ? (
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0&playsinline=1`}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
              title={watchTitle}
            />
          ) : (
            <video
              ref={videoRef}
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (!seeking) setCurrentTime(v.currentTime || 0);
                if (v.duration && v.buffered.length) {
                  setBufferedPct(Math.min(100, (v.buffered.end(v.buffered.length - 1) / v.duration) * 100));
                }
              }}
              onWaiting={() => send({ type: 'ready', ready: false })}
              onCanPlay={() => send({ type: 'ready', ready: true })}
              onEnded={() => {
                if (upNext) setEndedPrompt(true);
              }}
              className="h-full w-full object-contain"
            />
          )}

          {/* Empty state */}
          {!mediaSrc && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-[#aaa]">
              <p className="text-[15px]">Nothing playing yet</p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLibOpen(true);
                }}
                className="sang-chip-btn !bg-[#f1f1f1] !text-[#0f0f0f]"
              >
                <Library className="h-4 w-4" />
                <span>Open the library</span>
              </button>
            </div>
          )}

          {/* Edge-only Special Emoji FX (never obscures center of movie) */}
          {fxPulses.map((p) => (
            <div key={p.id} className={`sang-fx ${p.cls}`} aria-hidden="true" />
          ))}

          {/* Smooth Rising Floating Emoji Reactions */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-10" aria-hidden="true">
            {floats.map((f) => (
              <div
                key={f.id}
                className="sang-float flex flex-col items-center"
                style={{
                  left: `${f.leftPct}%`,
                  ['--sway' as string]: `${f.swayPx}px`,
                  ['--tilt' as string]: `${f.tiltDeg}deg`,
                }}
              >
                <span className="text-3xl md:text-4xl drop-shadow-[0_2px_6px_rgba(0,0,0,.55)]">
                  {f.emoji}
                  {f.count > 1 && (
                    <span className="ml-0.5 rounded-full bg-black/75 px-1.5 py-0.5 text-xs font-bold text-white align-middle">
                      ×{f.count}
                    </span>
                  )}
                </span>
                {f.who && (
                  <span className="text-[11px] font-medium text-white drop-shadow-[0_1px_3px_#000]">{f.who}</span>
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

          {/* Buffering / Waiting Banner */}
          {(roomState?.waiting?.length ?? 0) > 0 && (
            <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 flex items-center gap-2 rounded-xl bg-black/80 px-3 py-1.5 text-xs text-white backdrop-blur-md">
              <span>Waiting for {roomState!.waiting.join(', ')}…</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  send({ type: 'play', force: true, pos: currentTime });
                }}
                className="rounded-lg bg-white/15 px-2.5 py-1 font-semibold text-[#ffb39e] hover:bg-white/25 cursor-pointer"
              >
                Play anyway
              </button>
            </div>
          )}

          {/* 2x Hold Boost Badge */}
          {(holding2x || roomState?.holding) && (
            <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white">
              <FastForward className="h-3.5 w-3.5" /> 2× {roomState?.holding ? `· ${roomState.holding}` : ''}
            </div>
          )}

          {/* Film-only Focus Speaking Warning */}
          {talkingNames && (
            <div className="absolute left-3 top-3 z-20 rounded-full bg-black/80 px-3 py-1 text-xs font-medium text-emerald-300 border border-emerald-400/35">
              🎙 {talkingNames} talking (Film-only on)
            </div>
          )}

          {/* Autoplay Tap Button */}
          {needsTap && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void videoRef.current?.play().then(() => setNeedsTap(false));
              }}
              className="absolute inset-0 z-20 m-auto h-fit w-fit rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#0f0f0f] shadow-xl cursor-pointer"
            >
              Tap to join playback
            </button>
          )}

          {/* Up Next End-of-Episode Prompt */}
          {endedPrompt && upNext && (
            <div className="absolute bottom-16 right-4 z-20 flex items-center gap-3 rounded-xl bg-black/85 p-3 text-white shadow-xl backdrop-blur-md border border-white/15">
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

          {/* Chat Toasts over film while chat is hidden */}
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
                  className="pointer-events-auto flex items-center gap-2 rounded-full bg-[#0f0f0f]/80 px-2.5 py-1.5 text-xs text-white backdrop-blur-md cursor-pointer"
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

          {/* Floating Call Video Bubbles over the film */}
          {callState.joined && (
            <div className="absolute right-3 top-3 z-20 flex gap-2">
              {[...callState.remote.entries()].map(([uid, peer]) => {
                const u = roomState?.users.find((x) => x.id === uid);
                return (
                  <CallBubble
                    key={uid}
                    name={u?.name || 'Friend'}
                    stream={peer.stream}
                    muted={callState.focus}
                    speaking={peer.speaking}
                    camOff={!u?.call?.cam}
                    micOff={!u?.call?.mic}
                  />
                );
              })}
              <CallBubble
                name={myName || 'You'}
                stream={callState.cam ? callState.local : null}
                muted
                speaking={false}
                camOff={!callState.cam}
                micOff={!callState.mic || callState.focus}
                isMe
              />
            </div>
          )}

          {/* Fullscreen Side-Docked / Draggable Translucent Emoji Rail (NO X or Edit buttons!) */}
          {isFullscreen && fsRailOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={dragRailStart}
              onPointerMove={dragRailMove}
              onPointerUp={dragRailEnd}
              style={railPos.side === 'float' ? { left: railPos.x, top: railPos.y } : undefined}
              className={`sang-emoji-rail absolute z-30 flex items-center gap-0.5 rounded-full bg-[#0f0f0f]/75 p-1 backdrop-blur-md shadow-xl border border-white/10 touch-none cursor-grab active:cursor-grabbing ${
                railPos.side === 'right'
                  ? 'right-3 top-1/2 -translate-y-1/2 flex-col max-h-[85%] overflow-y-auto no-scrollbar'
                  : railPos.side === 'left'
                    ? 'left-3 top-1/2 -translate-y-1/2 flex-col max-h-[85%] overflow-y-auto no-scrollbar'
                    : 'flex-row flex-wrap max-w-[280px]'
              }`}
            >
              {[...emojiRow, ...(reactMore ? EXTRA_EMOJIS.filter((x) => !emojiRow.includes(x)) : [])].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => sendReact(em)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSettingsOpen(true);
                  }}
                  title="Tap to react · Right-click to customize"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xl hover:bg-white/15 active:scale-90 cursor-pointer"
                >
                  {em}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setReactMore((v) => !v)}
                title={reactMore ? 'Fewer emojis' : 'More emojis'}
                aria-label={reactMore ? 'Fewer emojis' : 'More emojis'}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/15 cursor-pointer"
              >
                <Plus className={`h-4 w-4 transition-transform ${reactMore ? 'rotate-45' : ''}`} />
              </button>
            </div>
          )}

          {/* Smooth GPU Controls Overlay — matches docs/watch.png */}
          {mediaSrc && !isYouTube && (
            <div
              className={`sang-controls absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-t from-black/75 via-transparent to-black/45 ${
                controlsShown ? '' : 'is-hidden'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top row: Mini player (i), fullscreen title, saved status */}
              <div className="flex items-center gap-2 px-3 pt-2">
                <button
                  type="button"
                  onClick={enterMiniPlayer}
                  title="Mini player: movable box while browsing (i)"
                  aria-label="Mini player"
                  className="grid h-10 w-10 place-items-center rounded-full text-white/90 hover:bg-white/15 cursor-pointer"
                >
                  <PictureInPicture2 className="h-5 w-5" />
                </button>
                <span className={`min-w-0 flex-1 truncate text-base font-normal drop-shadow ${isFullscreen ? 'visible' : 'invisible'}`}>
                  {watchTitle}
                </span>
                {saveStatus && saveStatus.state !== 'off' && (
                  <span
                    className={`rounded-full bg-black/55 px-2.5 py-0.5 text-xs tabular-nums ${
                      saveStatus.state === 'saved' ? 'text-[#8f8]' : 'text-white/90'
                    }`}
                  >
                    {saveStatus.state === 'saved'
                      ? 'Saved'
                      : saveStatus.state === 'saving'
                        ? `Saving ${Math.round(saveStatus.pct)}%`
                        : saveStatus.state === 'buffered'
                          ? 'Buffered'
                          : 'Streaming'}
                  </span>
                )}
              </div>

              {/* Touch-only center skip & play controls */}
              <div className="hidden [@media(pointer:coarse)]:flex items-center justify-center gap-10">
                <button
                  type="button"
                  onClick={() => seekTo(currentTime - 10)}
                  aria-label="Back 10 seconds"
                  className="grid h-12 w-12 place-items-center rounded-full bg-black/30 text-white active:scale-90 cursor-pointer"
                >
                  <RotateCcw className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={roomState?.playing ? 'Pause' : 'Play'}
                  className="grid h-16 w-16 place-items-center rounded-full bg-black/40 text-white active:scale-90 cursor-pointer"
                >
                  {roomState?.playing ? <Pause className="h-9 w-9" /> : <Play className="h-9 w-9 ml-1" />}
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(currentTime + 10)}
                  aria-label="Forward 10 seconds"
                  className="grid h-12 w-12 place-items-center rounded-full bg-black/30 text-white active:scale-90 cursor-pointer"
                >
                  <RotateCw className="h-6 w-6" />
                </button>
              </div>

              {/* Bottom bar: Red Seek Bar (with buffer + local hover preview) + Control Icons */}
              <div className="px-3 pb-1">
                <div
                  className="relative"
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
                      setSeeking(true);
                      setCurrentTime(Number(e.target.value));
                    }}
                    onMouseUp={(e) => {
                      setSeeking(false);
                      seekTo(Number(e.currentTarget.value));
                    }}
                    onTouchEnd={(e) => {
                      setSeeking(false);
                      seekTo(Number(e.currentTarget.value));
                    }}
                    className="sang-seek"
                  />
                </div>

                <div className="flex h-11 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={roomState?.playing ? 'Pause' : 'Play'}
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer [@media(pointer:coarse)]:hidden"
                  >
                    {roomState?.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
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

                  <span className="px-2 text-[13px] tabular-nums text-[#eee]">
                    {formatClock(currentTime)} / {formatClock(duration)}
                  </span>

                  <span className="flex-1" />

                  {/* Reactions button ONLY in fullscreen (portrait uses single emoji button in chat bar!) */}
                  {isFullscreen && (
                    <button
                      type="button"
                      onClick={() => setFsRailOpen((v) => !v)}
                      title="Reactions rail (r)"
                      aria-label="Reactions rail"
                      className={`grid h-10 w-10 place-items-center rounded-full hover:bg-white/10 cursor-pointer ${
                        fsRailOpen ? 'text-[var(--coral)]' : 'text-white/95'
                      }`}
                    >
                      <Smile className="h-5 w-5" />
                    </button>
                  )}

                  {/* Chat toggle (desktop, landscape, or fullscreen) */}
                  <button
                    type="button"
                    onClick={() => {
                      setChatOpen((v) => !v);
                      setUnread(0);
                    }}
                    title="Chat (Shift+C)"
                    aria-label="Toggle chat"
                    className={`relative grid h-10 w-10 place-items-center rounded-full hover:bg-white/10 cursor-pointer ${
                      !isFullscreen ? 'hidden lg:grid' : 'grid'
                    }`}
                  >
                    <MessageSquare className="h-5 w-5" />
                    {unread > 0 && !chatOpen && (
                      <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--bar)]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    title="Settings"
                    aria-label="Settings"
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                  >
                    <Settings className="h-5 w-5" />
                  </button>

                  {!isFullscreen && (
                    <button
                      type="button"
                      onClick={() => setPref('cinema', !prefs.cinema)}
                      title="Cinema mode (t)"
                      aria-label="Cinema mode"
                      className={`hidden lg:grid h-10 w-10 place-items-center rounded-full hover:bg-white/10 cursor-pointer ${
                        prefs.cinema ? 'text-[var(--coral)]' : 'text-white/95'
                      }`}
                    >
                      <RectangleHorizontal className="h-5 w-5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const v = videoRef.current;
                      if (v && document.pictureInPictureEnabled) {
                        if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
                        else void v.requestPictureInPicture().catch(() => enterMiniPlayer());
                      } else {
                        enterMiniPlayer();
                      }
                    }}
                    title="Picture in picture (p)"
                    aria-label="Picture in picture"
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                  >
                    <PictureInPicture2 className="h-5 w-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    title="Fullscreen (f)"
                    aria-label="Fullscreen"
                    className="grid h-10 w-10 place-items-center rounded-full text-white/95 hover:bg-white/10 cursor-pointer"
                  >
                    {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Thin red mini-progress line when controls are hidden */}
          {mediaSrc && !isYouTube && !controlsShown && !isFullscreen && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
              <div className="h-full bg-[var(--bar)]" style={{ width: `${progressPct}%` }} />
            </div>
          )}
        </section>

        {/* 2. BELOW-PLAYER INFO BAR — exact docs/watch.png & docs/phone.png parity */}
        <section className="sang-watch-info min-w-0 px-3 py-2.5 lg:px-0 lg:pt-3 lg:pb-0 border-b border-border lg:border-b-0">
          <h1 className="m-0 mb-2 lg:mb-3 text-[16px] lg:text-[20px] font-bold leading-[22px] lg:leading-[28px] line-clamp-1 lg:line-clamp-2">
            {watchTitle}
          </h1>

          <div className="flex items-center gap-2.5 lg:gap-3 lg:flex-wrap">
            {/* Clickable Room Badge (opens Room Menu + carries connection status ring on phone!) */}
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                setMenuOpen(true);
              }}
              title={`${roomName} · Room menu`}
              aria-label={`${roomName} room menu`}
              className="flex items-center gap-2.5 shrink-0 lg:mr-auto text-left cursor-pointer"
            >
              <span
                className={`grid h-8 w-8 lg:h-10 lg:w-10 shrink-0 place-items-center rounded-full text-[14px] lg:text-[17px] font-semibold uppercase text-white ring-2 ring-offset-2 ring-offset-background ${connRing}`}
                style={{ background: `hsl(${nameHue(roomName)} 45% 42%)` }}
              >
                {[...(roomName || '?').trim()][0] || '?'}
              </span>
              <span className="hidden min-[420px]:block min-w-0">
                <b className="block truncate max-w-[140px] lg:max-w-[220px] text-[14px] lg:text-[16px] font-medium leading-[18px] lg:leading-[22px]">
                  {roomName}
                </b>
                <small className="block text-[12px] text-muted-foreground leading-[18px]">
                  {peopleCount} watching
                </small>
              </span>
            </button>

            {/* Horizontal Scrolling Pill Action Toolbar (Unified Call, Film-only Focus, Library, Play a link, More) */}
            <div
              role="toolbar"
              aria-label="Room actions"
              className="sang-actions-scroll flex flex-1 lg:flex-initial items-center gap-2 overflow-x-auto no-scrollbar pr-4 lg:pr-0"
            >
              <button type="button" onClick={() => void shareRoom()} className="sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm">
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>

              {/* Unified Call (VC + Voice merged into one Call control, plus inline Film-only Focus mode!) */}
              {!callState.joined ? (
                <button
                  type="button"
                  onClick={() => void callRef.current?.join(false)}
                  disabled={callState.joining}
                  className={`sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm ${activeCallPeers > 0 ? 'busy' : ''}`}
                >
                  <Video className="h-4 w-4" />
                  <span>{callState.joining ? 'Joining…' : 'Call'}</span>
                  {activeCallPeers > 0 && <span className="text-xs font-semibold opacity-80">{activeCallPeers}</span>}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => callRef.current?.toggleMic()}
                    className={`sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm ${
                      callState.mic && !callState.focus ? 'live' : ''
                    }`}
                    title={callState.mic ? 'Mute mic' : 'Unmute mic'}
                  >
                    {callState.mic && !callState.focus ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                    <span>{callState.mic && !callState.focus ? 'Mic on' : 'Muted'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void callRef.current?.toggleCam()}
                    className={`sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm ${callState.cam ? 'on' : ''}`}
                    title={callState.cam ? 'Turn camera off' : 'Turn camera on'}
                  >
                    {callState.cam ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                    <span>Cam</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void callRef.current?.setFocus(!callState.focus)}
                    className={`sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm ${callState.focus ? 'focus-on' : ''}`}
                    title="Mute all call audio and restore full stereo movie sound"
                  >
                    <EarOff className="h-4 w-4" />
                    <span>Film only</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => callRef.current?.leave()}
                    className="sang-chip-btn !h-[34px] lg:!h-9 !bg-[#c62828] !text-white"
                    title="Leave call"
                    aria-label="Leave call"
                  >
                    <PhoneOff className="h-4 w-4" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setLibTab('library');
                  setLibOpen(true);
                }}
                className="sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm"
              >
                <Library className="h-4 w-4" />
                <span>Library</span>
              </button>

              <button
                type="button"
                onClick={() => setLinkOpen(true)}
                className="sang-chip-btn !h-[34px] lg:!h-9 !text-[13px] lg:!text-sm"
              >
                <Link2 className="h-4 w-4" />
                <span>Play a link</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(false);
                  setMenuOpen(true);
                }}
                title="More: people, saved films, room settings"
                aria-label="More"
                className="sang-chip-btn icon-only !h-[34px] !w-[34px] lg:!h-9 lg:!w-9"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>
          </div>

          {callState.error && (
            <p className="mt-1.5 text-xs text-[var(--warn)]">{callState.error}</p>
          )}

          {/* Desktop Description / Film Context Box — useful info, no redundant title */}
          <div className="hidden lg:block mt-3 rounded-xl bg-[var(--chip)] p-3 text-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-2">
                {duration > 0 && <span className="font-medium text-foreground">{formatClock(duration)}</span>}
                {saveStatus && saveStatus.state !== 'off' && (
                  <span>
                    ·{' '}
                    {saveStatus.state === 'saved'
                      ? 'Saved offline on this device'
                      : saveStatus.state === 'saving'
                        ? `Saving ${Math.round(saveStatus.pct)}%`
                        : saveStatus.state === 'buffered'
                          ? 'Buffering ahead (Data saver)'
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

            {(roomState?.users.length ?? 0) > 0 && (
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
              Everyone here sees the same moment. Press{' '}
              <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px]">?</kbd> for keyboard
              shortcuts.
            </p>
          </div>
        </section>

        {/* 3. LIVE CHAT PANEL — exact docs/watch.png & docs/phone.png parity */}
        <aside
          style={
            isFullscreen && chatFloat.floating
              ? {
                  position: 'absolute',
                  left: chatFloat.x,
                  top: chatFloat.y,
                  width: 'min(320px, 60vw)',
                  height: 'min(420px, 72vh)',
                  zIndex: 25,
                }
              : undefined
          }
          className={`sang-watch-chat flex flex-col min-h-0 min-w-0 overflow-hidden bg-background ${
            isFullscreen && chatFloat.floating
              ? 'rounded-xl !bg-[#0f0f0f]/75 backdrop-blur-md shadow-2xl border border-white/15'
              : ''
          }`}
        >
          {/* Chat Header (draggable in landscape fullscreen to float!) */}
          <div
            onPointerDown={dragChatStart}
            onPointerMove={dragChatMove}
            onPointerUp={dragChatEnd}
            className={`flex h-12 shrink-0 items-center gap-2 border-b border-border pl-4 pr-2 ${
              isFullscreen ? 'cursor-grab touch-none select-none' : ''
            }`}
          >
            <span className="text-[15px] font-medium whitespace-nowrap">Live chat</span>
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--chip)] px-1.5 text-xs font-semibold text-muted-foreground">
              {peopleCount}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{peopleNames}</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              title="Hide chat"
              aria-label="Hide chat"
              className="hidden lg:grid sang-icon-btn !w-9 !h-9"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Message Stream with DiceBear SVG avatars */}
          <ol ref={messagesListRef} className="m-0 flex-1 list-none overflow-y-auto overscroll-contain py-2">
            {messages.map((m, idx) =>
              m.system ? (
                <li key={idx} className="px-4 py-1 pl-[52px] text-xs text-muted-foreground">
                  {m.text}
                </li>
              ) : (
                <li key={idx} className="flex items-start gap-3 px-4 py-1 text-[13px] leading-5 hover:bg-[var(--hover)]">
                  <Avatar name={m.from || '?'} size="xs" className="mt-0.5 h-6 w-6" />
                  <div className="min-w-0 flex-1 break-words">
                    <b className={`mr-2 font-medium ${m.fromId === myId ? 'text-[var(--link)]' : 'text-muted-foreground'}`}>
                      {m.from}
                    </b>
                    <span>{m.text}</span>
                  </div>
                </li>
              ),
            )}
          </ol>

          {/* Single Emoji Strip (NO X or Edit button — just your 8 emojis + '+' expand!) */}
          {chatEmojiOpen && (
            <div className="flex flex-wrap items-center justify-around gap-0.5 border-t border-border px-2 py-1.5 shrink-0">
              {[...emojiRow, ...(reactMore ? EXTRA_EMOJIS.filter((x) => !emojiRow.includes(x)) : [])].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => sendReact(em)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSettingsOpen(true);
                  }}
                  title="Tap to react · Right-click to customize"
                  className="grid h-9 w-9 place-items-center rounded-lg text-[22px] hover:bg-[var(--hover)] active:scale-110 transition-transform cursor-pointer"
                >
                  {em}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setReactMore((v) => !v)}
                title={reactMore ? 'Fewer emojis' : 'More emojis'}
                aria-label={reactMore ? 'Fewer emojis' : 'More emojis'}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-[var(--hover)] cursor-pointer"
              >
                <Plus className={`h-4 w-4 transition-transform ${reactMore ? 'rotate-45' : ''}`} />
              </button>
            </div>
          )}

          {/* Chat Composer: Single Emoji Button on left (replaces user icon!), Auto-grow 1-4 line textarea, Send */}
          <form
            onSubmit={sendChat}
            className="flex shrink-0 items-end gap-1.5 border-t border-border px-2 py-2"
            style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={() => setChatEmojiOpen((v) => !v)}
              title="Reactions"
              aria-label="Reactions"
              className={`sang-icon-btn !w-9 !h-9 ${chatEmojiOpen ? '!text-[var(--coral)]' : ''}`}
            >
              <Smile className="h-5 w-5" />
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
              className="sang-icon-btn !w-9 !h-9 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </aside>
      </main>

      {/* SHEET 1: Library & Reorderable Up Next Queue */}
      <Sheet open={libOpen} onClose={() => setLibOpen(false)} tall>
        <div className="flex flex-col h-full">
          <div className="flex items-center gap-2 px-3 pb-2 pt-1 shrink-0">
            <button type="button" onClick={() => setLibOpen(false)} className="sang-icon-btn !w-9 !h-9" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
            <input
              type="search"
              value={libQuery}
              onChange={(e) => setLibQuery(e.target.value)}
              placeholder="Search library…"
              className="h-10 flex-1 rounded-full border border-[var(--input-line)] bg-[var(--input)] px-4 text-sm outline-none focus:border-[var(--link)]"
            />
            <button
              type="button"
              onClick={() => void refetchMovies()}
              className="sang-icon-btn !w-9 !h-9"
              title="Refresh"
              aria-label="Refresh library"
            >
              <RotateCw className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 px-4 pb-2 border-b border-border shrink-0">
            <button
              type="button"
              onClick={() => setLibTab('library')}
              className={`h-8 rounded-lg px-3 text-xs font-medium cursor-pointer ${
                libTab === 'library' ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)]'
              }`}
            >
              Library ({filteredMovies.length})
            </button>
            <button
              type="button"
              onClick={() => setLibTab('queue')}
              className={`h-8 rounded-lg px-3 text-xs font-medium cursor-pointer ${
                libTab === 'queue' ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)]'
              }`}
            >
              Up Next Queue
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
                  <p>No films in this room’s libraries yet.</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setLibOpen(false);
                      setLinkOpen(true);
                    }}
                  >
                    <Link2 className="h-4 w-4" /> Play a Google Drive, YouTube, or direct link
                  </Button>
                </div>
              ) : (
                filteredMovies.map((m) => {
                  const isNow = m.path === roomState?.movie;
                  return (
                    <div
                      key={m.path}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--hover)] ${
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
                      <Button size="sm" variant={isNow ? 'secondary' : 'default'} onClick={() => selectMovie(m)}>
                        {isNow ? 'Restart' : 'Play'}
                      </Button>
                    </div>
                  );
                })
              )
            ) : (
              <div>
                <p className="px-4 py-2 text-xs text-muted-foreground">
                  Reorder this folder’s auto-queue. When the current film ends, the next item appears as Up Next.
                </p>
                {queue.map((m, idx) => {
                  const isNow = m.path === roomState?.movie;
                  return (
                    <div
                      key={m.path}
                      className={`flex items-center gap-2 px-4 py-2 hover:bg-[var(--hover)] ${
                        isNow ? 'bg-[var(--coral)]/10' : ''
                      }`}
                    >
                      <Film className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <button
                        type="button"
                        onClick={() => selectMovie(m)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate text-sm font-medium">{tidyTitle(m.name)}</div>
                        {isNow && <div className="text-[11px] text-[var(--coral)]">Playing now</div>}
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveQueue(idx, -1)}
                        aria-label="Move up"
                        className="sang-icon-btn !w-8 !h-8 disabled:opacity-30"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === queue.length - 1}
                        onClick={() => moveQueue(idx, 1)}
                        aria-label="Move down"
                        className="sang-icon-btn !w-8 !h-8 disabled:opacity-30"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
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
            <Input
              maxLength={120}
              placeholder="Film title"
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
            />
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
            <Button type="button" variant="secondary" onClick={() => setLinkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Play</Button>
          </div>
        </form>
      </Sheet>

      {/* SHEET 3: Room Menu (exact pre-prototype #menu with Home button, People, inline two-tap Delete) */}
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)}>
        <div className="pb-2">
          <div className="flex items-center gap-2.5 px-3 py-2 border-b border-border">
            <Link to="/" className="sang-icon-btn !w-9 !h-9" title="All rooms" aria-label="All rooms">
              <Home className="h-5 w-5" />
            </Link>
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-semibold">{roomName}</div>
              <div className="text-xs text-muted-foreground">
                {connState === 'open' ? 'Connected · in sync' : connState === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void shareRoom()}>
              <Share2 className="h-3.5 w-3.5" /> Share
            </Button>
          </div>

          <button
            type="button"
            onClick={() => { setMenuOpen(false); setLibOpen(true); }}
            className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <Library className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Library & Queue</b>
              <small className="block text-xs text-muted-foreground">Pick something to watch or reorder Up Next</small>
            </span>
          </button>

          <Link
            to="/saved"
            onClick={() => setMenuOpen(false)}
            className="flex w-full items-center gap-4 px-5 py-3 hover:bg-[var(--hover)]"
          >
            <Download className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Saved films</b>
              <small className="block text-xs text-muted-foreground">On this device, to watch even offline</small>
            </span>
          </Link>

          <button
            type="button"
            onClick={() => { setMenuOpen(false); setLinkOpen(true); }}
            className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <Link2 className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Play a link</b>
              <small className="block text-xs text-muted-foreground">Google Drive, YouTube, or direct video URL</small>
            </span>
          </button>

          <button
            type="button"
            onClick={() => { setMenuOpen(false); setSettingsOpen(true); }}
            className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Settings</b>
              <small className="block text-xs text-muted-foreground">Theme, data saver, reactions & audio</small>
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

          <Link
            to="/"
            className="flex w-full items-center gap-4 px-5 py-3 hover:bg-[var(--hover)]"
          >
            <LogOut className="h-5 w-5 shrink-0" />
            <span>
              <b className="block text-[15px] font-medium">Leave room</b>
              <small className="block text-xs text-muted-foreground">Back to all rooms</small>
            </span>
          </Link>

          <button
            type="button"
            onClick={() => void handleDeleteRoom()}
            className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <Trash2 className="h-5 w-5 shrink-0 text-[var(--bad)]" />
            <span>
              <b className="block text-[15px] font-medium text-[var(--bad)]">
                {confirmDelete ? 'Tap again to confirm delete' : 'Delete this room'}
              </b>
              <small className="block text-xs text-muted-foreground">
                Everyone in it goes back to the room list
              </small>
            </span>
          </button>
        </div>
      </Sheet>

      {/* SHEET 4: Watch Settings (Theme, While watching, Data usage, Customize 8 reactions) */}
      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Settings" subtitle="Just for you, on this device.">
        <div className="pb-4">
          <div className="px-5 pt-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Appearance
          </div>
          {(
            [
              ['system', 'Use device theme'],
              ['dark', 'Dark'],
              ['light', 'Light'],
            ] as Array<[ThemeChoice, string]>
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPref('theme', val)}
              className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Check className={`h-5 w-5 text-[var(--coral)] ${prefs.theme === val ? 'opacity-100' : 'opacity-0'}`} />
              <span className="text-[15px]">{label}</span>
            </button>
          ))}

          <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            While watching
          </div>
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
                <div className="text-xs text-muted-foreground">Reactions float up over the film with edge effects</div>
              </div>
              <Switch checked={prefs.reactions} onCheckedChange={(v) => setPref('reactions', v)} aria-label="Floating reactions" />
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <div className="text-[15px] font-medium">Cinema mode</div>
                <div className="text-xs text-muted-foreground">Full-width film on desktop (t)</div>
              </div>
              <Switch checked={prefs.cinema} onCheckedChange={(v) => setPref('cinema', v)} aria-label="Cinema mode" />
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <div className="text-[15px] font-medium">Lower film while people talk</div>
                <div className="text-xs text-muted-foreground">Duck movie volume during call speech</div>
              </div>
              <Switch checked={prefs.duck} onCheckedChange={(v) => setPref('duck', v)} aria-label="Duck film audio" />
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <div className="text-[15px] font-medium">Headphones mode</div>
                <div className="text-xs text-muted-foreground">Turns off browser echo-cancellation to keep film audio crisp</div>
              </div>
              <Switch checked={prefs.headphones} onCheckedChange={(v) => setPref('headphones', v)} aria-label="Headphones mode" />
            </div>
          </div>

          <div className="px-5 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Data usage
          </div>
          {(
            [
              ['auto', `Auto (${deviceSaveData() ? 'Data Saver active → Buffer' : 'Normal → Download full'})`],
              ['full', 'Download full film for smooth scrubbing & offline'],
              ['buffer', 'Buffer chunks (20 MB ahead, saves data)'],
              ['stream', 'Stream only (lowest data use, no caching)'],
            ] as Array<[DataMode, string]>
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPref('dataMode', val)}
              className="flex w-full items-center gap-4 px-5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <Check className={`h-5 w-5 text-[var(--coral)] ${prefs.dataMode === val ? 'opacity-100' : 'opacity-0'}`} />
              <span className="text-sm">{label}</span>
            </button>
          ))}

          {/* Customize your 8-emoji bar (accessible from Settings instead of cluttering the bar!) */}
          <div className="px-5 pt-4 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Your reactions row
          </div>
          <p className="px-5 pb-2 text-xs text-muted-foreground">
            Pick a slot, then pick any emoji to replace it. Shift 1–8 send them in order.
          </p>
          <div className="flex flex-wrap justify-center gap-1.5 px-5 pb-2">
            {emojiRow.map((em, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setEmojiSlot(emojiSlot === i ? null : i)}
                className={`grid h-10 w-10 place-items-center rounded-lg text-2xl bg-[var(--chip)] cursor-pointer ${
                  emojiSlot === i ? 'ring-2 ring-foreground' : ''
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          {emojiSlot !== null && (
            <div className="space-y-2 px-5 pt-1">
              <div className="grid grid-cols-8 gap-1">
                {[...DEFAULT_EMOJIS, ...EXTRA_EMOJIS].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      const next = [...emojiRow];
                      next[emojiSlot] = ch;
                      setPref('emojis', next);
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
                  size="sm"
                  onClick={() => {
                    const valid = oneEmoji(customEmojiText);
                    if (!valid) return toast.error('Enter a single emoji');
                    const next = [...emojiRow];
                    next[emojiSlot] = valid;
                    setPref('emojis', next);
                    setCustomEmojiText('');
                    setEmojiSlot(null);
                  }}
                >
                  Set
                </Button>
              </div>
            </div>
          )}
          <div className="flex justify-end px-5 pt-3">
            <Button variant="secondary" size="sm" onClick={() => setPref('emojis', null)}>
              Reset emojis
            </Button>
          </div>
        </div>
      </Sheet>

      {/* SHEET 5: Keyboard Shortcuts */}
      <Sheet open={keysOpen} onClose={() => setKeysOpen(false)} title="Keyboard shortcuts">
        <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-5 pb-4 text-sm">
          {[
            ['k / Space', 'Play or pause'],
            ['j / l', 'Back or forward 10 seconds'],
            ['← / →', 'Back or forward 5 seconds'],
            ['m', 'Mute this device'],
            ['f', 'Fullscreen'],
            ['t', 'Cinema mode'],
            ['i', 'Mini player (movable PiP box)'],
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
    </div>
  );
}
