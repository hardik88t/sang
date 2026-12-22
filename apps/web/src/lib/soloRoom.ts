// Watching solo: a room that lives only in this tab. It runs the same engine as
// the servers' rooms (room.js), so the player page needs nothing special for the
// queue, speed, 2× hold or mini player, and no server room is made.
//
// Going on in a real room takes along the film, the second it's at, whether it
// was playing, and the queue (carryTo / takeCarried).
import type { QueueItem, RoomMedia } from '@sang/core';
import { createRoomEngine, makeRoom, position } from '../../../../room.js';
import { api } from './api';
import { listSavedFilms } from './saver';

export const SOLO_ROOM = '@solo';
export const isSolo = (roomId: string | null | undefined) => roomId === SOLO_ROOM;

type Msg = Record<string, unknown>;
interface Source { movie?: string; link?: string; title?: string }

export interface SoloSnapshot {
  source: Source;
  title: string;
  pos: number;
  playing: boolean;
  rate: number;
  queue: QueueItem[];
  listName: string;
}

const QUIET = { chat: false, voiceChat: false, videoCalls: false, uploads: false, callMax: 0, maxPeople: 1 };
const KEEP_KEY = 'sang-solo';
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const sameSource = (a: Source, b: Source) => (a.movie || a.link || '') === (b.movie || b.link || '');

let current: SoloSocket | null = null;

/** What's on solo right now, to carry on elsewhere. null when nothing is. */
export const soloSnapshot = (): SoloSnapshot | null => current?.snapshot() ?? null;

// A reload carries on from the same second with the same queue: kept as the page
// goes away, and used once, for the same film.
function keepForReload() {
  const s = soloSnapshot();
  try {
    if (s) sessionStorage.setItem(KEEP_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEEP_KEY);
  } catch { /* full or off */ }
}
function takeKept(source: Source): SoloSnapshot | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEEP_KEY) || 'null') as SoloSnapshot | null;
    sessionStorage.removeItem(KEEP_KEY);
    return kept && sameSource(kept.source, source) ? kept : null;
  } catch {
    return null;
  }
}
function forgetKept() {
  try { sessionStorage.removeItem(KEEP_KEY); } catch { /* off */ }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', keepForReload);
  window.addEventListener('pageshow', (e) => { if (e.persisted) forgetKept(); });
  if (window.location.pathname !== '/solo') forgetKept();
}

/** Looks and answers like the WebSocket to a room (see roomSocket.ts). */
export class SoloSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;

  private media = new Map<string, RoomMedia>();
  private source: Source = {};
  private listName = '';
  private opening = 0;          // counts opens, so a slow one never replaces a newer pick
  private first = true;
  private room = makeRoom({ id: SOLO_ROOM, name: 'Solo' });
  private me = { id: 1 };
  private engine = createRoomEngine({
    send: (_: unknown, msg: Msg) => this.deliver(msg),
    settings: () => QUIET,
    media: (movie: string | null) => (movie && this.media.get(movie)) || null,
    title: (movie: string) => this.media.get(movie)?.title || 'a film',
    canSelect: () => false,
  });

  constructor() {
    current = this;
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.engine.connect(this.room, this, this.me);
      this.onopen?.();
    });
  }

  private deliver(msg: Msg) {
    // Nobody else adds to this queue, so it doesn't say who did.
    const data = JSON.stringify(msg.type === 'state' ? { ...msg, queue: (msg.queue as QueueItem[]).map(({ addedBy: _, ...q }) => q) } : msg);
    queueMicrotask(() => { if (this.readyState === 1) this.onmessage?.({ data }); });
  }

  close() {
    this.readyState = 3;
    this.opening++;
    if (current === this) current = null;
  }

  snapshot(): SoloSnapshot | null {
    if (!this.room.movie) return null;
    return {
      source: this.source,
      title: this.media.get(this.room.movie)?.title || this.source.title || '',
      pos: position(this.room),
      playing: this.room.playing,
      rate: this.room.boost ? (this.room.boost as { prev: number }).prev : this.room.rate,
      queue: this.room.queue as QueueItem[],
      listName: this.listName,
    };
  }

  send(data: string) {
    if (this.readyState !== 1) return;
    const msg = JSON.parse(data) as Msg;
    const pos = typeof msg.pos === 'number' && msg.pos > 0 ? msg.pos : 0;
    if (msg.type === 'link' || msg.type === 'select') {
      const source = msg.type === 'link' ? { link: str(msg.url), title: str(msg.title), headers: str(msg.headers) } : { movie: str(msg.movie), title: str(msg.title) };
      void this.open(source, pos, msg.play !== false);
      return;
    }
    if (msg.type === 'queue-play-next') {
      const next = this.room.queue[0] as QueueItem | undefined;
      if (!next || (msg.after !== undefined && msg.after !== this.room.movie) || (msg.id !== undefined && msg.id !== next.id)) return;
      this.room.queue.shift();
      this.engine.broadcastState(this.room);
      void this.open(next.url ? { link: next.url, title: next.title } : { movie: next.movie || '' }, 0, true);
      return;
    }
    if (msg.type === 'queue-list') this.listName = str(msg.name);
    this.engine.handle(this.room, this, this.me, msg);
  }

  private async open(source: Source & { headers?: string }, pos: number, playing: boolean) {
    const turn = ++this.opening;
    const kept = this.first ? takeKept(source) : null;
    this.first = false;
    let got: { movie: string; media: RoomMedia; pos: number };
    try {
      got = await api.play(source);
    } catch (err) {
      const saved = await savedCopy(source);
      if (turn !== this.opening) return;
      if (!saved) {
        this.deliver({ type: 'link-status', ok: false, text: (err as Error).message || 'Couldn’t open that.' });
        return;
      }
      got = saved;
    }
    if (turn !== this.opening) return;
    this.media.set(got.movie, got.media);
    this.source = { ...(source.movie ? { movie: source.movie } : { link: source.link }), ...(source.title ? { title: source.title } : {}) };
    if (kept) {
      (this.room as { queue: QueueItem[] }).queue = kept.queue;
      this.listName = kept.listName;
    }
    this.engine.start(this.room, got.movie, { playing, pos: kept ? kept.pos : pos || got.pos });
    this.deliver({ type: 'link-status', ok: true, text: '' });
  }
}

// Sang can't be reached, or the film is gone from where it was: its copy on this device, if whole.
async function savedCopy(source: Source) {
  const key = source.movie || '';
  const drive = /\/file\/d\/([\w-]+)/.exec(source.link || '')?.[1];
  const list = await listSavedFilms().catch(() => []);
  const hit = list.find((s) => s.source === 'cache' && s.pct >= 100 && ((key && (s.movie === key || s.path === key)) || (drive && s.movie === `drive:${drive}`)));
  return hit ? { movie: hit.movie || hit.path, media: { kind: 'file' as const, title: hit.title, src: hit.path }, pos: 0 } : null;
}

let carried: { roomId: string; snap: SoloSnapshot } | null = null;

/** Call just before opening the room: its page picks this up once it's connected. */
export function carryTo(roomId: string, snap: SoloSnapshot): void {
  carried = { roomId, snap };
}

/** The messages that put the room where the solo player was, once. */
export function takeCarried(roomId: string): Msg[] {
  const c = carried;
  carried = null;
  return c && c.roomId === roomId ? carryMessages(c.snap) : [];
}

export function carryMessages({ source, title, pos, playing, rate, queue, listName }: SoloSnapshot): Msg[] {
  const at = { pos, play: playing };
  const link = source.link || linkOf(source.movie || '');
  return [
    link ? { type: 'link', url: link, ...(source.title || title ? { title: source.title || title } : {}), ...at } : { type: 'select', movie: source.movie, ...at },
    ...(rate !== 1 ? [{ type: 'rate', rate }] : []),
    ...(queue.length ? [{ type: 'queue-list', name: listName, items: queue.map((q) => ({ title: q.title, ...(q.url ? { url: q.url } : { movie: q.movie }) })) }] : []),
  ];
}

function linkOf(key: string): string | null {
  const [, site, ref] = /^(drive|yt|url):(.+)$/s.exec(key) || [];
  if (site === 'drive') return `https://drive.google.com/file/d/${ref}/view`;
  if (site === 'yt') return `https://www.youtube.com/watch?v=${ref}`;
  return site ? ref! : null;
}
