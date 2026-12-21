import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import Hls from 'hls.js';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  FastForward,
  Film,
  Headphones,
  Link2,
  Maximize,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  Pause,
  PhoneOff,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Send,
  Share2,
  Smile,
  Trash2,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  EMOJI_FX,
  EXTRA_EMOJIS,
  epLabel,
  formatClock,
  parseItem,
  type ChatMessage,
  type EmojiFxKind,
  type MovieItem,
  type RoomState,
} from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { createUnifiedCall, type CallStatus } from '@/lib/call';
import { createFilmSaver, type SaveStatus } from '@/lib/saver';
import { getPrefs, myEmojis, usePrefs } from '@/lib/prefs';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input } from '@/components/ui/primitives';
import { toast } from 'sonner';

interface FloatReaction {
  id: number;
  emoji: string;
  from: string;
  lane: number;
  drift: number;
  fx?: EmojiFxKind;
  count: number;
  at: number;
}

const LANES = [86, 77, 68, 59, 50, 41, 32, 23];

export function WatchPage() {
  const { roomId } = useParams({ strict: false }) as { roomId: string };
  const search = useSearch({ strict: false }) as { play?: string; link?: string; t?: string };
  const navigate = useNavigate();
  const [prefs] = usePrefs();

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const { data: roomInfo } = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => api.room(roomId),
  });
  const { data: movieData } = useQuery({
    queryKey: ['movies', roomId],
    queryFn: () => api.movies({ room: roomId }),
  });

  // Identity (account-first on hosted Sang)
  const [myName, setMyName] = useState<string>(() => localStorage.getItem('wp-name') || '');
  const [nameDraft, setNameDraft] = useState('');
  useEffect(() => {
    if (me?.user?.name) {
      localStorage.setItem('wp-name', me.user.name);
      setMyName(me.user.name);
    }
  }, [me]);
  useEffect(() => {
    localStorage.setItem('wp-last-room', roomId);
  }, [roomId]);

  // Room & WS state
  const wsRef = useRef<WebSocket | null>(null);
  const [myId, setMyId] = useState<number | null>(null);
  const myIdRef = useRef<number | null>(null);
  const [connState, setConnState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [chatOpen, setChatOpen] = useState(true);
  const chatOpenRef = useRef(true);
  useEffect(() => { chatOpenRef.current = chatOpen; }, [chatOpen]);
  const [unread, setUnread] = useState(0);
  const [mobileTab, setMobileTab] = useState<'chat' | 'library' | 'people'>('chat');
  const [chatEmojisOpen, setChatEmojisOpen] = useState(false);

  // Player refs & state
  const stageRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const saverRef = useRef<ReturnType<typeof createFilmSaver> | null>(null);
  const loadedSrcRef = useRef<string>('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [needsTap, setNeedsTap] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsShown, setControlsShown] = useState(true);
  const [seeking, setSeeking] = useState(false);
  const [holding2x, setHolding2x] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  // Local-only seek scrub preview
  const seekCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbVidRef = useRef<HTMLVideoElement | null>(null);
  const lastThumbAtRef = useRef(-1);
  const [seekTip, setSeekTip] = useState<{ x: number; sec: number; hasFrame: boolean } | null>(null);

  // Emoji rail & subtle edge FX
  const [reactRailOpen, setReactRailOpen] = useState(false);
  const [reactMore, setReactMore] = useState(false);
  const [railPos, setRailPos] = useState<{ side: 'left' | 'right' | 'float'; x?: number; y?: number }>(() => {
    try { return JSON.parse(localStorage.getItem('wp-react-pos') || '{"side":"right"}'); } catch { return { side: 'right' }; }
  });
  const [floats, setFloats] = useState<FloatReaction[]>([]);
  const [activeFx, setActiveFx] = useState<EmojiFxKind | null>(null);
  const fxTimerRef = useRef<number | null>(null);
  const floatIdRef = useRef(1);

  // Draggable floating chat in landscape fullscreen
  const [chatFloatPos, setChatFloatPos] = useState<{ x: number; y: number } | null>(null);
  const [dockHint, setDockHint] = useState(false);

  // Link paste & Up Next reorderable queue
  const [linkUrl, setLinkUrl] = useState('');
  const [linkMsg, setLinkMsg] = useState('');
  const [queue, setQueue] = useState<MovieItem[]>([]);
  const [armedDeleteRoom, setArmedDeleteRoom] = useState(false);
  const [pipCorner, setPipCorner] = useState<'br' | 'bl' | 'tr' | 'tl' | null>(null);

  // Unified Call state
  const [callState, setCallState] = useState<CallStatus>({
    joined: false, joining: false, cam: false, hasCam: false, mic: true, focus: false,
    error: '', speaking: new Set(), othersTalking: false, local: null, remote: new Map(),
  });
  const callRef = useRef<ReturnType<typeof createUnifiedCall> | null>(null);

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  // Initialize unified WebRTC call controller
  useEffect(() => {
    const c = createUnifiedCall({
      send,
      onChange: (st) => setCallState(st),
      getHeadphones: () => getPrefs().headphones,
    });
    callRef.current = c;
    return () => { c.leave(true); };
  }, [send]);

  // Sync call peer list with room users
  useEffect(() => {
    if (roomState) callRef.current?.setRoom(myId, roomState.users);
  }, [myId, roomState]);

  // Seed default Up Next queue from room library movies
  useEffect(() => {
    if (movieData?.movies?.length && queue.length === 0) {
      const sorted = [...movieData.movies].sort((a, b) => {
        const pa = parseItem(a.name, a.in?.[0]?.rel);
        const pb = parseItem(b.name, b.in?.[0]?.rel);
        if (pa.show && pb.show && pa.show === pb.show) {
          return (pa.season ?? 0) - (pb.season ?? 0) || (pa.episode ?? 0) - (pb.episode ?? 0);
        }
        return a.name.localeCompare(b.name);
      });
      setQueue(sorted);
    }
  }, [movieData, queue.length]);

  // Trigger subtle edge-only reaction glow (coalesced on spam)
  const triggerFx = useCallback((emoji: string) => {
    const fx = EMOJI_FX[emoji];
    if (!fx || !getPrefs().reactions) return;
    setActiveFx(fx);
    if (fxTimerRef.current) clearTimeout(fxTimerRef.current);
    fxTimerRef.current = window.setTimeout(() => setActiveFx(null), 1500);
  }, []);

  // Spawn or coalesce floating emoji reaction
  const pushReaction = useCallback((emoji: string, from: string) => {
    if (!getPrefs().reactions) return;
    const now = performance.now();
    triggerFx(emoji);
    setFloats((prev) => {
      const idx = prev.findIndex((f) => f.from === from && f.emoji === emoji && now - f.at < 650);
      if (idx !== -1) {
        const next = [...prev];
        const hit = next[idx]!;
        next[idx] = { ...hit, count: hit.count + 1, at: now };
        return next;
      }
      const lane = LANES[floatIdRef.current % LANES.length]!;
      const item: FloatReaction = {
        id: floatIdRef.current++,
        emoji,
        from,
        lane,
        drift: Math.round(Math.random() * 28 - 14),
        fx: EMOJI_FX[emoji],
        count: 1,
        at: now,
      };
      return [...prev.slice(-13), item];
    });
  }, [triggerFx]);

  // Connect Room WebSocket
  const pendingLaunchRef = useRef<{ play?: string; link?: string } | null>(
    search.play || search.link ? { play: search.play, link: search.link } : null,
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
        try { msg = JSON.parse(String(ev.data)); } catch { return; }
        const t = msg.type;
        if (t === 'welcome') {
          const id = Number(msg.id);
          myIdRef.current = id;
          setMyId(id);
          if (Array.isArray(msg.chat)) setMessages(msg.chat as ChatMessage[]);
          const launch = pendingLaunchRef.current;
          if (launch) {
            pendingLaunchRef.current = null;
            if (launch.link) ws.send(JSON.stringify({ type: 'link', url: launch.link }));
            else if (launch.play) {
              if (launch.play.startsWith('drive:')) {
                ws.send(JSON.stringify({ type: 'link', url: `https://drive.google.com/file/d/${launch.play.slice(6)}/view` }));
              } else {
                ws.send(JSON.stringify({ type: 'select', movie: launch.play }));
              }
            }
          }
        } else if (t === 'state') {
          setRoomState(msg as unknown as RoomState);
        } else if (t === 'chat') {
          const cm = msg as unknown as ChatMessage;
          setMessages((prev) => [...prev.slice(-199), cm]);
          if (!chatOpenRef.current && cm.fromId !== myIdRef.current) setUnread((u) => u + 1);
        } else if (t === 'react') {
          pushReaction(String(msg.emoji || ''), String(msg.from || ''));
        } else if (t === 'link-status') {
          const txt = String(msg.text || '');
          setLinkMsg(txt);
          if (msg.ok === false) toast.error(txt);
          else if (!msg.pending && txt) toast.success(txt);
        } else if (t === 'error') {
          toast.error(String(msg.text || 'Error'));
        } else if (t === 'call-rtc') {
          void callRef.current?.signal(Number(msg.from), msg.data as { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit });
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

  // Load media into <video> (MP4/Drive/HLS) & start background chunk saver
  const media = roomState?.media || null;
  const isYouTube = media?.kind === 'yt' || Boolean(roomState?.movie?.startsWith('yt:'));
  const ytId = isYouTube ? (media?.id || roomState?.movie?.slice(3) || '') : '';

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || isYouTube) return;
    const src = media?.src || media?.url || '';
    if (!src) {
      if (loadedSrcRef.current) {
        hlsRef.current?.destroy();
        hlsRef.current = null;
        saverRef.current?.stop();
        vid.removeAttribute('src');
        vid.load();
        loadedSrcRef.current = '';
      }
      return;
    }
    if (loadedSrcRef.current === src) return;
    loadedSrcRef.current = src;

    hlsRef.current?.destroy();
    hlsRef.current = null;
    saverRef.current?.stop();

    const isHls = media?.kind === 'hls' || /\.m3u8(\?|$)/i.test(src);
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ maxBufferLength: 30 });
      hls.loadSource(src);
      hls.attachMedia(vid);
      hlsRef.current = hls;
    } else {
      vid.src = src;
      vid.load();
      if (!isHls) {
        const saver = createFilmSaver((st) => setSaveStatus(st));
        saverRef.current = saver;
        void saver.start(src, { title: media?.title, media });
      }
    }
  }, [media, isYouTube]);

  useEffect(() => () => {
    hlsRef.current?.destroy();
    saverRef.current?.stop();
  }, []);

  // Synchronize <video> clock to roomState
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !roomState || !roomState.movie || isYouTube || seeking) return;

    const elapsed = roomState.running ? Math.max(0, (Date.now() - roomState.at) / 1000) * roomState.rate : 0;
    const targetPos = roomState.pos + elapsed;
    const drift = vid.currentTime - targetPos;

    if (Number.isFinite(targetPos) && Math.abs(drift) > 2.0) {
      try { vid.currentTime = Math.max(0, targetPos); } catch { /* wait for metadata */ }
    } else if (roomState.running && Math.abs(drift) > 0.35) {
      const nudge = drift > 0 ? 0.94 : 1.06;
      vid.playbackRate = Math.max(0.25, Math.min(2.2, roomState.rate * nudge));
    } else {
      vid.playbackRate = roomState.rate || 1;
    }

    if (roomState.running) {
      if (vid.paused) {
        vid.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
      }
    } else if (!vid.paused) {
      vid.pause();
    }
  }, [roomState, isYouTube, seeking]);

  // Apply volume + film ducking while someone speaks
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const duckMult = prefs.duck && !callState.focus && callState.othersTalking ? 0.28 : 1;
    vid.muted = muted;
    vid.volume = Math.max(0, Math.min(1, volume * duckMult));
  }, [muted, volume, prefs.duck, callState.focus, callState.othersTalking]);

  // Controls auto-hide (1.8s touch / 2.2s mouse)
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

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    else await el.requestFullscreen().catch(() => {});
  };

  // Playback actions (server-authoritative)
  const togglePlay = () => {
    const pos = videoRef.current?.currentTime ?? roomState?.pos ?? 0;
    send({ type: roomState?.playing ? 'pause' : 'play', pos });
  };
  const seekTo = (pos: number) => {
    const clamped = Math.max(0, Math.min(duration || 1e9, pos));
    setCurrentTime(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
    send({ type: 'seek', pos: clamped });
  };

  const selectMovie = (m: MovieItem) => {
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
    setLinkMsg('Opening link…');
    send({ type: 'link', url: u });
    setLinkUrl('');
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const t = chatText.trim();
    if (!t) return;
    send({ type: 'chat', text: t });
    setChatText('');
  };

  const sendReact = (emoji: string) => {
    send({ type: 'react', emoji });
  };

  // Up Next queue helpers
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

  // Local-only scrub preview (timestamp + canvas frame ONLY when buffered/saved locally)
  const handleSeekHover = (clientX: number, rect: DOMRect) => {
    if (!duration) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const sec = frac * duration;
    const vid = videoRef.current;
    let buffered = saveStatus?.state === 'saved';
    if (!buffered && vid?.buffered?.length) {
      for (let i = 0; i < vid.buffered.length; i++) {
        if (sec >= vid.buffered.start(i) && sec <= vid.buffered.end(i)) { buffered = true; break; }
      }
    }
    setSeekTip({ x: Math.max(44, Math.min(rect.width - 44, frac * rect.width)), sec, hasFrame: Boolean(buffered && vid?.currentSrc && !isYouTube) });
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
      if (tv.readyState >= 1) {
        tv.currentTime = sec;
        tv.onseeked = () => {
          const canvas = seekCanvasRef.current;
          if (!canvas) return;
          try { canvas.getContext('2d')?.drawImage(tv, 0, 0, canvas.width, canvas.height); } catch { /* cross-origin */ }
        };
      }
    }
  };

  // Draggable emoji rail pointer handler (fullscreen)
  const dragRailStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isFullscreen || !playerRef.current) return;
    const pr = playerRef.current.getBoundingClientRect();
    const el = e.currentTarget;
    const sr = el.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 12) return;
      moved = true;
      const x = Math.max(8, Math.min(pr.width - sr.width - 8, sr.left - pr.left + (ev.clientX - sx)));
      const y = Math.max(8, Math.min(pr.height - sr.height - 8, sr.top - pr.top + (ev.clientY - sy)));
      setRailPos({ side: 'float', x, y });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!moved) return;
      const fracX = (ev.clientX - pr.left) / Math.max(1, pr.width);
      const next = fracX < 0.18
        ? { side: 'left' as const }
        : fracX > 0.82
          ? { side: 'right' as const }
          : { side: 'float' as const, x: Math.max(8, ev.clientX - pr.left - sr.width / 2), y: Math.max(8, ev.clientY - pr.top - sr.height / 2) };
      setRailPos(next);
      localStorage.setItem('wp-react-pos', JSON.stringify(next));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Draggable floating chat in landscape fullscreen
  const dragChatStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isFullscreen || !stageRef.current) return;
    const sr = stageRef.current.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 12) return;
      moved = true;
      const x = Math.max(8, Math.min(sr.width - 280, ev.clientX - sr.left - 120));
      const y = Math.max(8, Math.min(sr.height - 220, ev.clientY - sr.top - 20));
      setChatFloatPos({ x, y });
      setDockHint(ev.clientX - sr.left > sr.width * 0.78);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved && ev.clientX - sr.left > sr.width * 0.78) {
        setChatFloatPos(null);
      }
      setDockHint(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const emojiRow = myEmojis(prefs);
  const talkingNames = useMemo(() => {
    if (!callState.focus || !callState.othersTalking || !roomState) return '';
    return [...callState.speaking]
      .map((id) => roomState.users.find((u) => u.id === id)?.name)
      .filter(Boolean)
      .join(', ');
  }, [callState.focus, callState.othersTalking, callState.speaking, roomState]);

  const pipCornerClass = pipCorner
    ? {
        br: 'fixed bottom-4 right-4 z-50 w-64 sm:w-80 shadow-2xl rounded-xl border border-border overflow-hidden',
        bl: 'fixed bottom-4 left-4 z-50 w-64 sm:w-80 shadow-2xl rounded-xl border border-border overflow-hidden',
        tr: 'fixed top-16 right-4 z-50 w-64 sm:w-80 shadow-2xl rounded-xl border border-border overflow-hidden',
        tl: 'fixed top-16 left-4 z-50 w-64 sm:w-80 shadow-2xl rounded-xl border border-border overflow-hidden',
      }[pipCorner]
    : '';

  // Non-hosted PC fallback if no display name yet
  if (!myName && me && !me.hosted) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-4">
        <Card className="w-full max-w-xs p-5 space-y-3">
          <h1 className="font-bold text-base">What should we call you?</h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = nameDraft.trim();
              if (!n) return;
              localStorage.setItem('wp-name', n);
              setMyName(n);
            }}
            className="space-y-3"
          >
            <Input autoFocus required maxLength={24} placeholder="Your name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
            <Button type="submit" className="w-full">Join room</Button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className={`sang-stage min-h-dvh flex flex-col bg-background text-foreground ${
        isFullscreen ? 'h-dvh overflow-hidden bg-black' : ''
      } ${prefs.cinema ? 'bg-black' : ''}`}
    >
      {/* Compact Watch Header (hidden in fullscreen) */}
      {!isFullscreen && (
        <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-2 border-b border-border bg-background/95 px-3 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="icon" onClick={() => void navigate({ to: '/' })} aria-label="Back to Home">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight">{roomInfo?.name || roomId}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className={`h-1.5 w-1.5 rounded-full ${connState === 'open' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span>{connState === 'open' ? 'In sync' : 'Connecting…'}</span>
                {roomState?.users?.length ? <span>· {roomState.users.length} watching</span> : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              size="icon"
              variant={callState.joined ? 'default' : 'secondary'}
              onClick={() => (callState.joined ? callRef.current?.leave() : void callRef.current?.join(true))}
              title={callState.joined ? 'Leave call' : 'Start call'}
              aria-label={callState.joined ? 'Leave call' : 'Start call'}
            >
              {callState.joined ? <PhoneOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
            </Button>

            {callState.joined && (
              <Button
                size="sm"
                variant={callState.focus ? 'default' : 'secondary'}
                onClick={() => void callRef.current?.setFocus(!callState.focus)}
                title="Film audio only: mute call audio & restore full film sound quality"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{callState.focus ? 'Film only: On' : 'Film only'}</span>
              </Button>
            )}

            <Button
              size="icon"
              variant="secondary"
              onClick={async () => {
                const url = `${location.origin}/r/${roomId}`;
                await navigator.clipboard.writeText(url).catch(() => {});
                toast.success('Room link copied');
              }}
              title="Copy room link"
              aria-label="Copy room link"
            >
              <Share2 className="h-4 w-4" />
            </Button>

            <Button
              size="icon"
              variant={pipCorner ? 'default' : 'secondary'}
              onClick={() => setPipCorner((c) => (c ? null : 'br'))}
              title="Movable PiP mini-player"
              aria-label="Movable PiP mini-player"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </Button>
          </div>
        </header>
      )}

      {/* Main Split Stage (Player + Chat/Library) */}
      <div className={`flex flex-1 min-h-0 flex-col lg:flex-row ${isFullscreen ? 'h-full' : ''}`}>
        {/* Video Column */}
        <div className={`flex flex-col min-w-0 ${isFullscreen ? 'flex-1 h-full' : 'lg:flex-1'}`}>
          {/* Player Viewport (or Movable PiP Box) */}
          <div
            ref={playerRef}
            onPointerMove={wakeControls}
            onClick={() => {
              if (!controlsShown) wakeControls();
              else if (reactRailOpen) setReactRailOpen(false);
            }}
            onPointerDown={(e) => {
              // Long-press on empty video area for 2x boost
              if ((e.target as HTMLElement).closest('button, input')) return;
              const t = window.setTimeout(() => {
                setHolding2x(true);
                send({ type: 'hold', on: true });
              }, 450);
              const stop = () => {
                clearTimeout(t);
                setHolding2x((was) => {
                  if (was) send({ type: 'hold', on: false });
                  return false;
                });
                window.removeEventListener('pointerup', stop);
                window.removeEventListener('pointercancel', stop);
              };
              window.addEventListener('pointerup', stop);
              window.addEventListener('pointercancel', stop);
            }}
            className={`relative bg-black select-none overflow-hidden ${
              pipCorner
                ? pipCornerClass
                : isFullscreen
                  ? 'flex-1 w-full h-full'
                  : 'aspect-video w-full max-h-[56dvh] lg:max-h-[calc(100dvh-9rem)]'
            }`}
          >
            {/* Actual Video Element (MP4 / Drive / HLS) */}
            {!isYouTube && (
              <video
                ref={videoRef}
                playsInline
                preload="auto"
                className="h-full w-full object-contain"
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (!seeking) setCurrentTime(v.currentTime);
                  if (v.duration && Number.isFinite(v.duration)) {
                    setDuration(v.duration);
                    saverRef.current?.setProgress(v.currentTime / v.duration, media?.size);
                  }
                }}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (Number.isFinite(v.duration)) setDuration(v.duration);
                  if (roomState?.pos && Math.abs(v.currentTime - roomState.pos) > 1.5) {
                    v.currentTime = roomState.pos;
                  }
                }}
                onWaiting={() => send({ type: 'loading', loading: true })}
                onCanPlay={() => send({ type: 'loading', loading: false })}
                onPlaying={() => { setNeedsTap(false); send({ type: 'loading', loading: false }); }}
                onEnded={() => {
                  if (upNext) toast.info(`Up next: ${upNext.name}`);
                }}
              />
            )}

            {/* YouTube Embed */}
            {isYouTube && ytId && (
              <iframe
                title={media?.title || 'YouTube'}
                src={`https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=1&rel=0&playsinline=1`}
                allow="autoplay; fullscreen; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            )}

            {/* Empty Room State */}
            {!roomState?.movie && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-zinc-300">
                <Film className="h-10 w-10 text-primary/80" />
                <p className="text-sm font-semibold">Nothing playing yet</p>
                <p className="text-xs text-zinc-400 max-w-xs">
                  Pick a film from Library or paste a Google Drive / YouTube / direct video link below.
                </p>
                <Button size="sm" onClick={() => setMobileTab('library')}>Open Library &amp; Link</Button>
              </div>
            )}

            {/* Edge-Only Special Reaction Effects */}
            <div className={`sang-fx ${activeFx ? `on fx-${activeFx}` : ''}`} />

            {/* Floating Reactions Layer */}
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              {floats.map((f) => (
                <div
                  key={f.id}
                  onAnimationEnd={() => setFloats((prev) => prev.filter((x) => x.id !== f.id))}
                  style={{
                    left: `${f.lane}%`,
                    ['--drift' as string]: `${f.drift}px`,
                    ['--rise' as string]: '-165px',
                  }}
                  className="sang-float flex flex-col items-center"
                >
                  <span
                    className={`text-3xl leading-none ${
                      f.fx === 'heart' ? 'sang-float-heart' : f.fx === 'kiss' || f.fx === 'party' ? 'sang-float-wiggle' : ''
                    }`}
                  >
                    {f.emoji}
                  </span>
                  <span className="text-[10px] font-medium text-white drop-shadow">{f.from}</span>
                  {f.count > 1 && (
                    <span className="mt-0.5 rounded-full bg-primary px-1.5 text-[10px] font-extrabold text-primary-foreground">
                      ×{f.count}
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Buffering / Waiting Banner */}
            {(roomState?.waiting?.length ?? 0) > 0 && (
              <div className="absolute left-1/2 top-4 z-20 -translate-x-1/2 flex items-center gap-2 rounded-full border border-amber-400/40 bg-black/80 px-3.5 py-1.5 text-xs font-semibold text-amber-200">
                <span>Waiting for {roomState!.waiting.join(', ')}…</span>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); send({ type: 'play', force: true, pos: currentTime }); }}
                  className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground cursor-pointer"
                >
                  Play anyway
                </button>
              </div>
            )}

            {/* 2x Hold Boost Badge */}
            {(holding2x || roomState?.holding) && (
              <div className="absolute left-1/2 top-4 z-20 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/75 border border-primary/40 px-3 py-1 text-xs font-bold text-primary">
                <FastForward className="h-3.5 w-3.5" /> 2× {roomState?.holding ? `· ${roomState.holding}` : ''}
              </div>
            )}

            {/* Film-Only Focus Speaking Alert */}
            {talkingNames && (
              <div className="absolute left-3 top-3 z-20 rounded-full bg-black/80 border border-emerald-400/40 px-3 py-1 text-xs font-semibold text-emerald-300">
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
                className="absolute inset-0 m-auto h-fit w-fit z-20 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-lg cursor-pointer"
              >
                Tap to join playback
              </button>
            )}

            {/* Floating Video Call Bubbles */}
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
                    />
                  );
                })}
                <CallBubble
                  name={myName}
                  stream={callState.cam ? callState.local : null}
                  muted
                  speaking={false}
                />
              </div>
            )}

            {/* Movable PiP Corner Switcher */}
            {pipCorner && (
              <div className="absolute right-2 top-2 z-30 flex gap-1">
                {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setPipCorner(c); }}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${pipCorner === c ? 'bg-primary text-primary-foreground' : 'bg-black/70 text-white'}`}
                  >
                    {c}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setPipCorner(null); }}
                  className="rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Fullscreen Side-Docked / Draggable Translucent Emoji Rail (no X or Edit buttons!) */}
            {reactRailOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={dragRailStart}
                style={
                  isFullscreen && railPos.side === 'float'
                    ? { left: railPos.x, top: railPos.y }
                    : undefined
                }
                className={`absolute z-30 flex items-center gap-0.5 rounded-full border border-white/15 bg-zinc-950/75 p-1 shadow-xl touch-none cursor-grab ${
                  isFullscreen && railPos.side === 'right'
                    ? 'right-3 top-1/2 -translate-y-1/2 flex-col max-h-[85%] overflow-y-auto'
                    : isFullscreen && railPos.side === 'left'
                      ? 'left-3 top-1/2 -translate-y-1/2 flex-col max-h-[85%] overflow-y-auto'
                      : isFullscreen && railPos.side === 'float'
                        ? 'flex-row flex-wrap max-w-[260px]'
                        : 'bottom-16 left-1/2 -translate-x-1/2 flex-row flex-wrap max-w-[92%]'
                }`}
              >
                {[...emojiRow, ...(reactMore ? EXTRA_EMOJIS.filter((x) => !emojiRow.includes(x)) : [])].map((em) => (
                  <button
                    key={em}
                    type="button"
                    title="Tap to react · Hold to customize in Settings"
                    onClick={() => sendReact(em)}
                    onContextMenu={(e) => { e.preventDefault(); void navigate({ to: '/settings' }); }}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-xl hover:bg-white/15 active:scale-90 cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setReactMore((v) => !v)}
                  title={reactMore ? 'Less emojis' : 'More emojis'}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold text-white/80 hover:bg-white/15 cursor-pointer"
                >
                  {reactMore ? '−' : '+'}
                </button>
              </div>
            )}

            {/* Smooth GPU-Composited Player Controls Overlay */}
            {roomState?.movie && !isYouTube && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-t from-black/80 via-transparent to-black/45 p-3 transition-opacity duration-200 will-change-[opacity] ${
                  controlsShown || !roomState.running ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                {/* Top Info Row */}
                <div className="flex items-center justify-between gap-2 text-white">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate text-xs sm:text-sm font-semibold drop-shadow">{media?.title || 'Playing'}</span>
                    {saveStatus && saveStatus.state !== 'off' && (
                      <Badge variant={saveStatus.state === 'saved' ? 'success' : 'default'} className="bg-black/60 border-white/15 text-[10px]">
                        {saveStatus.state === 'saved' ? '✓ Saved' : saveStatus.state === 'buffered' ? 'Buffered' : `↓ ${saveStatus.pct}%`}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Center Transport Controls */}
                <div className="flex items-center justify-center gap-6 text-white">
                  <button type="button" onClick={() => seekTo(currentTime - 10)} aria-label="Back 10s" className="rounded-full bg-black/45 p-2.5 hover:bg-black/70 cursor-pointer">
                    <RotateCcw className="h-5 w-5" />
                  </button>
                  <button type="button" onClick={togglePlay} aria-label={roomState.playing ? 'Pause' : 'Play'} className="rounded-full bg-primary p-3.5 text-primary-foreground shadow-lg hover:opacity-90 cursor-pointer">
                    {roomState.playing ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6 translate-x-0.5" />}
                  </button>
                  <button type="button" onClick={() => seekTo(currentTime + 10)} aria-label="Forward 10s" className="rounded-full bg-black/45 p-2.5 hover:bg-black/70 cursor-pointer">
                    <RotateCw className="h-5 w-5" />
                  </button>
                </div>

                {/* Bottom Scrubber & Utility Row */}
                <div className="space-y-1.5 text-white">
                  <div className="relative">
                    {seekTip && (
                      <div
                        style={{ left: seekTip.x }}
                        className="pointer-events-none absolute bottom-6 -translate-x-1/2 flex flex-col items-center gap-1 rounded-lg border border-white/15 bg-black/90 p-1 text-[10px] font-semibold tabular-nums"
                      >
                        <canvas
                          ref={seekCanvasRef}
                          width={144}
                          height={81}
                          className={`rounded ${seekTip.hasFrame ? 'block' : 'hidden'}`}
                        />
                        <span>{formatClock(seekTip.sec)}</span>
                      </div>
                    )}
                    <input
                      type="range"
                      aria-label="Seek"
                      min={0}
                      max={duration || 100}
                      step={0.5}
                      value={Math.min(currentTime, duration || 100)}
                      onPointerDown={() => setSeeking(true)}
                      onPointerMove={(e) => handleSeekHover(e.clientX, e.currentTarget.getBoundingClientRect())}
                      onPointerLeave={() => setSeekTip(null)}
                      onChange={(e) => setCurrentTime(Number(e.target.value))}
                      onPointerUp={(e) => {
                        setSeeking(false);
                        setSeekTip(null);
                        seekTo(Number(e.currentTarget.value));
                      }}
                      className="h-1.5 w-full accent-primary cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <button type="button" onClick={togglePlay} className="p-1 cursor-pointer">
                      {roomState.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    </button>
                    <button type="button" onClick={() => setMuted((m) => !m)} aria-label="Mute" className="p-1 cursor-pointer">
                      {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <input
                      type="range"
                      aria-label="Volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => { setMuted(false); setVolume(Number(e.target.value)); }}
                      className="hidden sm:block w-16 h-1 accent-white cursor-pointer"
                    />
                    <span className="tabular-nums text-[11px] text-white/90">
                      {formatClock(currentTime)} / {formatClock(duration)}
                    </span>

                    <div className="flex-1" />

                    {callState.joined && (
                      <>
                        <button type="button" onClick={() => callRef.current?.toggleMic()} aria-label="Toggle mic" className="p-1.5 cursor-pointer">
                          {callState.mic ? <Mic className="h-4 w-4 text-emerald-400" /> : <MicOff className="h-4 w-4 text-red-400" />}
                        </button>
                        <button type="button" onClick={() => void callRef.current?.toggleCam()} aria-label="Toggle camera" className="p-1.5 cursor-pointer">
                          {callState.cam ? <Video className="h-4 w-4 text-emerald-400" /> : <VideoOff className="h-4 w-4 text-white/70" />}
                        </button>
                      </>
                    )}

                    {/* Emoji rail trigger shown in landscape / fullscreen (portrait uses chat bar) */}
                    <button
                      type="button"
                      onClick={() => setReactRailOpen((v) => !v)}
                      aria-label="Reactions"
                      className="hidden landscape:inline-flex lg:inline-flex p-1.5 cursor-pointer"
                    >
                      <Smile className={`h-4 w-4 ${reactRailOpen ? 'text-primary' : ''}`} />
                    </button>

                    {isFullscreen && (
                      <button
                        type="button"
                        onClick={() => { setChatOpen((v) => !v); setUnread(0); }}
                        aria-label="Toggle chat"
                        className="relative p-1.5 cursor-pointer"
                      >
                        <MessageSquare className={`h-4 w-4 ${chatOpen ? 'text-primary' : ''}`} />
                        {unread > 0 && !chatOpen && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500" />}
                      </button>
                    )}

                    <button type="button" onClick={() => void toggleFullscreen()} aria-label="Fullscreen" className="p-1.5 cursor-pointer">
                      {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Drop-to-dock highlight in landscape fullscreen */}
            {dockHint && (
              <div className="pointer-events-none absolute right-2 top-2 bottom-2 z-20 w-36 rounded-xl border-2 border-dashed border-primary bg-primary/15 flex items-center justify-center text-xs font-bold text-primary">
                Drop to dock
              </div>
            )}
          </div>

          {/* Desktop Quick Bar under Player (hidden in fullscreen) */}
          {!isFullscreen && (
            <div className="hidden lg:flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 bg-card/50">
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold">{media?.title || 'Ready to watch'}</h1>
                {upNext && (
                  <button
                    type="button"
                    onClick={() => selectMovie(upNext)}
                    className="text-xs text-primary hover:underline cursor-pointer"
                  >
                    Up next: {upNext.name} →
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {!callState.joined && (
                  <Button size="sm" variant="secondary" onClick={() => void callRef.current?.join(false)}>
                    <Mic className="h-3.5 w-3.5" /> Voice
                  </Button>
                )}
                <Button size="sm" variant={mobileTab === 'library' ? 'default' : 'secondary'} onClick={() => setMobileTab((t) => (t === 'library' ? 'chat' : 'library'))}>
                  <Film className="h-3.5 w-3.5" /> Library &amp; Queue
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Right / Bottom Panel: Chat, Library & Queue, People */}
        {(!isFullscreen || chatOpen) && (
          <aside
            style={
              isFullscreen && chatFloatPos
                ? { position: 'absolute', left: chatFloatPos.x, top: chatFloatPos.y, width: 300, height: 340, zIndex: 30 }
                : undefined
            }
            className={`flex flex-col border-t lg:border-t-0 lg:border-l border-border bg-card/95 ${
              isFullscreen && chatFloatPos
                ? 'rounded-xl border border-primary/50 bg-zinc-950/80 shadow-2xl overflow-hidden'
                : isFullscreen
                  ? 'w-full h-56 landscape:h-full landscape:w-72 shrink-0'
                  : 'flex-1 min-h-0 lg:w-96 lg:flex-none'
            }`}
          >
            {/* Panel Header / Tabs */}
            <div
              onPointerDown={dragChatStart}
              className={`grid grid-cols-3 border-b border-border text-xs font-semibold ${isFullscreen ? 'cursor-grab touch-none' : ''}`}
            >
              {([
                ['chat', `Chat`, MessageSquare],
                ['library', 'Library', Film],
                ['people', `People (${roomState?.users?.length || 0})`, Users],
              ] as const).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setMobileTab(key); if (key === 'chat') setUnread(0); }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 border-b-2 transition-colors cursor-pointer ${
                    mobileTab === key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Tab 1: Live Chat */}
            {mobileTab === 'chat' && (
              <div className="flex flex-1 min-h-0 flex-col">
                <ol className="flex-1 overflow-y-auto p-3 space-y-2.5 text-sm">
                  {messages.map((m, i) =>
                    m.system ? (
                      <li key={i} className="text-center text-[11px] text-muted-foreground">{m.text}</li>
                    ) : (
                      <li key={i} className="flex items-start gap-2">
                        <Avatar name={m.from || '?'} size="xs" className="mt-0.5" />
                        <div className="min-w-0 leading-snug">
                          <span className="font-semibold text-xs text-primary mr-1.5">{m.from}</span>
                          <span className="break-words text-foreground/95">{m.text}</span>
                        </div>
                      </li>
                    ),
                  )}
                </ol>

                {chatEmojisOpen && (
                  <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border bg-secondary/40 px-2 py-1.5">
                    {emojiRow.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => sendReact(em)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-lg hover:bg-accent cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <form onSubmit={sendChat} className="flex items-end gap-2 border-t border-border p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
                  <button
                    type="button"
                    onClick={() => setChatEmojisOpen((v) => !v)}
                    aria-label="Emoji reactions"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-accent cursor-pointer ${chatEmojisOpen ? 'text-primary bg-primary/15' : 'text-muted-foreground'}`}
                  >
                    <Smile className="h-5 w-5" />
                  </button>
                  <textarea
                    rows={1}
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        sendChat(e);
                      }
                    }}
                    placeholder="Message room…"
                    className="flex-1 max-h-24 resize-none rounded-2xl border border-input bg-background px-3.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <Button type="submit" size="icon" aria-label="Send" className="rounded-full shrink-0">
                    <Send className="h-4 w-4" />
                  </Button>
                </form>
              </div>
            )}

            {/* Tab 2: Library, Paste Link & Reorderable Queue */}
            {mobileTab === 'library' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-4">
                <form onSubmit={submitLink} className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5" /> Play a link (Drive, YouTube, MP4, HLS)
                  </label>
                  <div className="flex gap-2">
                    <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" className="h-9 text-xs" />
                    <Button type="submit" size="sm">Play</Button>
                  </div>
                  {linkMsg && <p className="text-xs text-muted-foreground">{linkMsg}</p>}
                </form>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span>Up Next &amp; Room Queue ({queue.length})</span>
                    <span>Reorder</span>
                  </div>
                  {queue.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">No library films available in this room yet.</p>
                  )}
                  {queue.map((m, idx) => {
                    const p = parseItem(m.name, m.in?.[0]?.rel);
                    const active = m.path === roomState?.movie;
                    return (
                      <div
                        key={m.path}
                        className={`flex items-center justify-between gap-2 rounded-lg border p-2 text-xs ${
                          active ? 'border-primary bg-primary/10' : 'border-border'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectMovie(m)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="truncate font-semibold">
                            {p.show ? `${p.show} · ${epLabel(p.season, p.episode)}` : p.title}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {m.drive ? 'Google Drive' : 'Local'}{m.duration ? ` · ${formatClock(m.duration)}` : ''}
                          </div>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button type="button" onClick={() => moveQueue(idx, -1)} aria-label="Move up" className="p-1 text-muted-foreground hover:text-foreground cursor-pointer">
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => moveQueue(idx, 1)} aria-label="Move down" className="p-1 text-muted-foreground hover:text-foreground cursor-pointer">
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 3: People & Room Settings */}
            {mobileTab === 'people' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground">In this room</div>
                  {(roomState?.users || []).map((u) => (
                    <div key={u.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={u.name} size="sm" />
                        <span className="font-medium">{u.name}{u.id === myId ? ' (you)' : ''}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {u.call && <Badge variant="success">In call</Badge>}
                        {u.loading && <Badge variant="warn">Buffering</Badge>}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-border pt-3 space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground">Call &amp; Audio</div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant={callState.joined ? 'destructive' : 'default'} onClick={() => (callState.joined ? callRef.current?.leave() : void callRef.current?.join(true))}>
                      {callState.joined ? 'Leave call' : 'Join video call'}
                    </Button>
                    {!callState.joined && (
                      <Button size="sm" variant="secondary" onClick={() => void callRef.current?.join(false)}>
                        <Mic className="h-3.5 w-3.5" /> Voice only
                      </Button>
                    )}
                    {callState.joined && (
                      <Button size="sm" variant={callState.focus ? 'default' : 'secondary'} onClick={() => void callRef.current?.setFocus(!callState.focus)}>
                        <Headphones className="h-3.5 w-3.5" /> {callState.focus ? 'Film only: On' : 'Film audio only'}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="border-t border-border pt-3">
                  <Button
                    size="sm"
                    variant="destructive"
                    className="w-full"
                    onClick={async () => {
                      if (!armedDeleteRoom) {
                        setArmedDeleteRoom(true);
                        setTimeout(() => setArmedDeleteRoom(false), 3500);
                        return;
                      }
                      try {
                        await api.deleteRoom(roomId);
                        void navigate({ to: '/' });
                      } catch (e) {
                        toast.error(e instanceof ApiError ? e.message : 'Could not delete room');
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {armedDeleteRoom ? 'Tap again to delete room' : 'Delete room'}
                  </Button>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function CallBubble({ name, stream, muted, speaking }: { name: string; stream: MediaStream | null; muted: boolean; speaking: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    if (stream) void ref.current.play().catch(() => {});
  }, [stream]);

  const hasVideo = Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled));

  return (
    <div
      title={name}
      className={`relative h-12 w-12 overflow-hidden rounded-full border-2 bg-zinc-900 shadow-lg ${
        speaking ? 'border-emerald-400 ring-2 ring-emerald-400/40' : 'border-white/30'
      }`}
    >
      <video ref={ref} playsInline autoPlay muted={muted} className={`h-full w-full object-cover ${hasVideo ? 'block' : 'hidden'}`} />
      {!hasVideo && <Avatar name={name} className="h-full w-full" />}
    </div>
  );
}
