// Single persistent WebSocket per active Watch Room (shared between WatchPage & Mini-Player).
// Eliminates ghost peer leaks on minimize/expand, keeps 5s ping heartbeat alive,
// and lets Home browse safely send '+ Add to Up Next' directly into the active Watch!
import type { ChatMessage, RoomState } from '@sang/core';

export type ConnState = 'idle' | 'connecting' | 'open' | 'closed' | 'locked' | 'missing' | 'kicked';

export interface RoomSessionSnapshot {
  roomId: string | null;
  connState: ConnState;
  myId: number | null;
  roomState: RoomState | null;
  messages: ChatMessage[];
}

type EventListener = (msg: Record<string, unknown>) => void;
type SnapListener = () => void;

const TAB_ID_KEY = 'sang-tab-client-id';

function getClientId(): string {
  try {
    let id = sessionStorage.getItem(TAB_ID_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(TAB_ID_KEY, id);
    }
    return id;
  } catch {
    return `${Date.now().toString(36)}`;
  }
}

class RoomSocketManager {
  private ws: WebSocket | null = null;
  private roomId: string | null = null;
  private userName = '';
  private connState: ConnState = 'idle';
  private myId: number | null = null;
  private roomState: RoomState | null = null;
  private messages: ChatMessage[] = [];
  private pingTimer = 0;
  private retryTimer = 0;
  private wantConnected = false;
  private snapListeners = new Set<SnapListener>();
  private eventListeners = new Set<EventListener>();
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

  send(msg: Record<string, unknown>): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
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
        this.send({ type: 'hello', name: cleanName, clientId: getClientId() });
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
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onmessage = null;
        this.ws.close(1001, 'Reconnecting');
      } catch { /* ignore */ }
      this.ws = null;
    }

    this.connState = 'connecting';
    this.emitSnap();

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?room=${encodeURIComponent(this.roomId)}`);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connState = 'open';
      ws.send(JSON.stringify({ type: 'hello', name: this.userName, clientId: getClientId() }));
      window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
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
      const t = msg.type;
      if (t === 'pong') return;
      if (t === 'welcome') {
        this.myId = Number(msg.id);
        if (Array.isArray(msg.chat)) {
          this.messages = msg.chat as ChatMessage[];
        }
        this.emitSnap();
      } else if (t === 'state') {
        this.roomState = {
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
          p2p: (msg.p2p as RoomState['p2p']) ?? null,
          holding: (msg.hold as { name?: string } | null)?.name ?? null,
          pausedFor: (msg.pausedFor as string | null) ?? null,
          features: msg.features as RoomState['features'],
          callMax: Number(msg.callMax ?? 4),
        };
        this.emitSnap();
      } else if (t === 'chat') {
        const entry: ChatMessage = {
          id: `${Date.now()}-${Math.random()}`,
          system: Boolean(msg.system),
          from: msg.from as string | undefined,
          fromId: msg.fromId as number | undefined,
          text: String(msg.text || ''),
          ts: Number(msg.ts || Date.now()),
        };
        this.messages = [...this.messages.slice(-199), entry];
        this.emitSnap();
      }
      this.eventListeners.forEach((fn) => fn(msg));
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      window.clearInterval(this.pingTimer);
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
        this.connState = ev.code === 4003 ? 'kicked' : 'closed';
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
      this.connState = 'closed';
      this.emitSnap();
      this.retryTimer = window.setTimeout(() => this.openSocket(), 1800 + Math.floor(Math.random() * 600));
    };
  }

  disconnect(): void {
    this.wantConnected = false;
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.pingTimer);
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.onclose = null;
        sock.onmessage = null;
        sock.close(1001, 'Leaving room');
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
