// Single persistent WebSocket per active Watch Room (shared between WatchPage & Mini-Player).
// Eliminates ghost peer leaks on minimize/expand, keeps 5s ping heartbeat alive (and drops a
// socket that has gone silent), closes with 4000 on a deliberate leave and 1000 to reconnect,
// and lets Home browse safely send queue a video directly into the active Watch!
import type { ChatMessage, ChatReact, FilmCopy, RoomState } from '@sang/core';
import { isSolo, SoloSocket } from './soloRoom';

export type ConnState = 'idle' | 'connecting' | 'open' | 'closed' | 'locked' | 'missing' | 'kicked' | 'full';

export interface RoomSessionSnapshot {
  roomId: string | null;
  connState: ConnState;
  myId: number | null;
  roomState: RoomState | null;
  messages: ChatMessage[];
}

type EventListener = (msg: Record<string, unknown>) => void;
type SnapListener = () => void;
type LeaveListener = () => void;

// Close codes. Browsers only let a page close with 1000 or 3000-4999.
const CLOSE_RECONNECT = 1000;   // dropping this socket to open a fresh one
const CLOSE_LEAVE = 4000;       // leaving the room on purpose
// A connection that has heard nothing (not even a pong) for this long is treated as dead.
const STALE_MS = 12_000;
const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 30_000;

// Per-tab in-memory client ID (never shared across duplicated tabs like sessionStorage, so two tabs never kick each other with 4001!)
const TAB_CLIENT_ID =
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function getClientId(): string {
  return TAB_CLIENT_ID;
}

class RoomSocketManager {
  private ws: WebSocket | SoloSocket | null = null;     // solo: a room inside this tab
  private roomId: string | null = null;
  private userName = '';
  /** This device plays no film in the room: sent with hello, kept over reconnects. */
  private companion = false;
  private connState: ConnState = 'idle';
  private myId: number | null = null;
  private roomState: RoomState | null = null;
  private messages: ChatMessage[] = [];
  private pingTimer = 0;
  private retryTimer = 0;
  private probeTimer = 0;
  private wantConnected = false;
  private failures = 0;
  private heardAt = 0;
  private pingAt = 0;
  private pongSeen = false;
  private snapListeners = new Set<SnapListener>();
  private eventListeners = new Set<EventListener>();
  private leaveListeners = new Set<LeaveListener>();

  constructor() {
    if (typeof window === 'undefined') return;
    // The network coming back: check the connection now rather than at the next retry.
    window.addEventListener('online', () => this.wake(true));
    // A tab coming back from the background may hold a connection that silently died.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.wake(false);
    });
  }
  private snapshot: RoomSessionSnapshot = {
    roomId: null,
    connState: 'idle',
    myId: null,
    roomState: null,
    messages: [],
  };

  private emitSnap() {
    this.snapshot = {
      roomId: this.roomId,
      connState: this.connState,
      myId: this.myId,
      roomState: this.roomState,
      messages: this.messages,
    };
    this.snapListeners.forEach((fn) => fn());
  }

  getSnapshot(): RoomSessionSnapshot {
    return this.snapshot;
  }

  subscribe(fn: SnapListener): () => void {
    this.snapListeners.add(fn);
    return () => { this.snapListeners.delete(fn); };
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => { this.eventListeners.delete(fn); };
  }

  // Runs just before a deliberate leave, while the socket can still carry
  // goodbye messages (leave the call, stop sharing).
  onBeforeLeave(fn: LeaveListener): () => void {
    this.leaveListeners.add(fn);
    return () => { this.leaveListeners.delete(fn); };
  }

  // Drop the current socket and open a fresh one right away.
  private reconnectNow(): void {
    if (!this.wantConnected || !this.roomId) return;
    this.failures = 0;
    this.openSocket();
  }

  // Check a connection that may have died without a close event: if it is
  // already down, retry now; if it looks quiet, ping it and give it 3 s.
  private wake(online: boolean): void {
    if (!this.wantConnected || !this.roomId) return;
    const ws = this.ws;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      if (online || this.connState === 'closed') {
        window.clearTimeout(this.retryTimer);
        this.reconnectNow();
      }
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) return;
    if (!online && Date.now() - this.heardAt < STALE_MS) return;
    const asked = Date.now();
    try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
    window.clearTimeout(this.probeTimer);
    this.probeTimer = window.setTimeout(() => {
      if (this.ws === ws && this.pongSeen && this.heardAt < asked) this.reconnectNow();
    }, 3000);
  }

  send(msg: Record<string, unknown>): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  /** Play the film on this device or not. Said at once to a room we are in. */
  setCompanion(on: boolean): void {
    if (this.companion === on) return;
    this.companion = on;
    this.send({ type: 'companion', on });
  }

  connect(roomId: string, userName: string): void {
    const cleanName = userName.trim();
    if (!roomId || !cleanName) return;

    // Already connected (or connecting) to this exact room! Reuse the single socket cleanly.
    if (
      this.roomId === roomId &&
      this.wantConnected &&
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      if (this.userName !== cleanName) {
        this.userName = cleanName;
        this.send({ type: 'hello', name: cleanName, clientId: getClientId(), companion: this.companion });
      }
      return;
    }

    // Switching to a different room or starting fresh
    if (this.roomId !== roomId) {
      this.disconnect();
      this.roomId = roomId;
      this.myId = null;
      this.roomState = null;
      this.messages = [];
    }

    this.userName = cleanName;
    this.wantConnected = true;
    this.openSocket();
  }

  private openSocket(): void {
    if (!this.wantConnected || !this.roomId) return;
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.probeTimer);
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onclose = null;
        this.ws.onmessage = null;
        this.ws.close(CLOSE_RECONNECT, 'reconnect');
      } catch { /* ignore */ }
      this.ws = null;
    }

    this.connState = 'connecting';
    this.emitSnap();

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = (isSolo(this.roomId)
      ? new SoloSocket()
      : new WebSocket(`${proto}//${location.host}/ws?room=${encodeURIComponent(this.roomId)}`)) as WebSocket;
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connState = 'open';
      this.heardAt = Date.now();
      this.pingAt = 0;
      ws.send(JSON.stringify({ type: 'hello', name: this.userName, clientId: getClientId(), companion: this.companion }));
      window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        // Half-open socket (phone switched networks, laptop slept): nothing heard
        // for 12 s, so start over. Only against a server known to answer pings.
        // Judge only a ping that went unanswered: a throttled or frozen tab's timer
        // fires late, which alone says nothing about the socket.
        const now = Date.now();
        if (this.pongSeen && this.pingAt > this.heardAt && now - this.pingAt > STALE_MS) {
          this.reconnectNow();
          return;
        }
        if (this.pingAt <= this.heardAt) this.pingAt = now;
        ws.send(JSON.stringify({ type: 'ping' }));
      }, 5000);
      this.emitSnap();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.heardAt = Date.now();
      const t = msg.type;
      if (t === 'pong') {
        this.pongSeen = true;
        return;
      }
      if (t === 'welcome') {
        this.failures = 0;
        this.myId = Number(msg.id);
        if (Array.isArray(msg.chat)) {
          this.messages = msg.chat as ChatMessage[];
        }
        this.emitSnap();
      } else if (t === 'state') {
        this.roomState = {
          room: (msg.room as RoomState['room']) ?? null,
          movie: (msg.movie as string | null) ?? null,
          media: (msg.media as RoomState['media']) ?? null,
          pos: Number(msg.pos ?? 0),
          playing: Boolean(msg.playing),
          running: Boolean(msg.running),
          rate: Number(msg.rate ?? 1),
          at: Date.now(),
          users: Array.isArray(msg.users) ? (msg.users as RoomState['users']) : [],
          waiting: Array.isArray(msg.waiting) ? (msg.waiting as string[]) : [],
          queue: Array.isArray(msg.queue) ? (msg.queue as RoomState['queue']) : [],
          list: Array.isArray(msg.list) ? (msg.list as RoomState['list']) : null,
          p2p: (msg.p2p as RoomState['p2p']) ?? null,
          holding: (msg.hold as { name?: string } | null)?.name ?? null,
          boost: (msg.boost as RoomState['boost']) ?? null,
          preparing: Array.isArray(msg.preparing) ? (msg.preparing as RoomState['preparing']) : [],
          pausedFor: (msg.pausedFor as string | null) ?? null,
          features: msg.features as RoomState['features'],
          callMax: Number(msg.callMax ?? 4),
          length: typeof msg.length === 'number' ? msg.length : null,
          copies: Boolean(msg.copies),
        };
        this.emitSnap();
      } else if (t === 'copy') {
        // How the copy of the film on now is doing.
        if (this.roomState?.media && msg.movie === this.roomState.movie) {
          this.roomState = { ...this.roomState, media: { ...this.roomState.media, copy: msg.copy as FilmCopy } };
          this.emitSnap();
        }
      } else if (t === 'chat') {
        const entry: ChatMessage = {
          id: msg.id as string | undefined,
          system: Boolean(msg.system),
          from: msg.from as string | undefined,
          fromId: msg.fromId as number | undefined,
          text: String(msg.text || ''),
          ts: Number(msg.ts || Date.now()),
          movie: msg.movie as string | undefined,
        };
        this.messages = [...this.messages.slice(-199), entry];
        this.emitSnap();
      } else if (t === 'chat-react') {
        this.messages = this.messages.map((m) => (m.id && m.id === msg.id ? { ...m, reacts: msg.reacts as ChatReact[] } : m));
        this.emitSnap();
      }
      this.eventListeners.forEach((fn) => fn(msg));
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      window.clearInterval(this.pingTimer);
      window.clearTimeout(this.probeTimer);
      this.ws = null;
      if (!this.wantConnected) {
        this.connState = 'idle';
        this.emitSnap();
        return;
      }
      if (ev.code === 4401) {
        this.connState = 'locked';
        this.wantConnected = false;
        this.emitSnap();
        return;
      }
      if (ev.code === 4404) {
        this.connState = 'missing';
        this.wantConnected = false;
        this.emitSnap();
        return;
      }
      if (ev.code === 4003 || ev.code === 4403 || ev.code === 4029) {
        this.connState = ev.code === 4003 ? 'kicked' : ev.reason === 'The room is full' ? 'full' : 'closed';
        this.wantConnected = false;
        this.emitSnap();
        return;
      }
      if (ev.code === 4001) {
        // Replaced by another tab/socket sharing this clientId — mark disconnected cleanly
        this.connState = 'closed';
        this.wantConnected = false;
        this.emitSnap();
        return;
      }
      // Anything else (network drop, server restart, 4008 rate limit): retry,
      // backing off on repeated failures up to ~30 s.
      this.connState = 'closed';
      this.emitSnap();
      this.failures += ev.code === 4008 ? 3 : 1;
      const base = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** Math.max(0, this.failures - 1));
      const delay = Math.round(base * (0.8 + Math.random() * 0.4));
      this.retryTimer = window.setTimeout(() => this.openSocket(), delay);
    };
  }

  // Leave the room on purpose: say goodbye (call, sharing) first, then close
  // with 4000 so the server drops us at once instead of waiting for a reconnect.
  disconnect(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.leaveListeners.forEach((fn) => {
        try { fn(); } catch { /* ignore */ }
      });
    }
    this.wantConnected = false;
    this.failures = 0;
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.probeTimer);
    window.clearInterval(this.pingTimer);
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.onopen = null;
        sock.onclose = null;
        sock.onmessage = null;
        sock.close(CLOSE_LEAVE, 'leave');
      } catch { /* ignore */ }
    }
    this.roomId = null;
    this.connState = 'idle';
    this.myId = null;
    this.roomState = null;
    this.messages = [];
    this.emitSnap();
  }
}

export const roomSocket = new RoomSocketManager();
