// Messages come from anyone, so only what fits is read from them. Anything else is null.
import { QUEUE_MAX, SPEEDS, type Item, type NotReady, type PlayCommand, type QueueCommand, type ToRoom } from './types';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const secs = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const whole = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);
const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const idOf = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);

/** A video to open: where it is, and its name if there is one. */
export function readItem(v: unknown): Item | null {
  if (!isObject(v) || typeof v.key !== 'string') return null;
  const key = v.key.trim();
  if (!key || key.length > 2_000 || key.startsWith('p2p:')) return null;
  return { key, title: text(v.title, 140) || key };
}

const readItems = (v: unknown): Item[] => (Array.isArray(v) ? v.slice(0, QUEUE_MAX).flatMap((x) => readItem(x) ?? []) : []);

function readPlay(v: unknown): PlayCommand | null {
  if (!isObject(v)) return null;
  switch (v.do) {
    case 'play': {
      const from = secs(v.from);
      return from === null ? { do: 'play' } : { do: 'play', from };
    }
    case 'seek': {
      const to = secs(v.to);
      return to === null ? null : { do: 'seek', to };
    }
    case 'back': {
      const to = secs(v.to);
      return to === null ? null : { do: 'back', to };
    }
    case 'rate':
      return (SPEEDS as readonly unknown[]).includes(v.rate) ? { do: 'rate', rate: v.rate as number } : null;
    case 'boost':
      return { do: 'boost', on: v.on === true };
    case 'pause':
    case 'hold':
    case 'release':
    case 'force':
      return { do: v.do };
    default:
      return null;
  }
}

function readQueue(v: unknown): QueueCommand | null {
  if (!isObject(v)) return null;
  switch (v.do) {
    case 'put': {
      const item = readItem(v.item);
      if (!item) return null;
      const list = isObject(v.queue) ? { items: readItems(v.queue.items), earlier: readItems(v.queue.earlier), name: text(v.queue.name, 60) } : null;
      return { do: 'put', item, pos: secs(v.pos) ?? 0, play: v.play !== false, ...(list ? { queue: list } : {}) };
    }
    case 'add': {
      const items = readItems(v.items);
      return items.length ? { do: 'add', items, first: v.first === true, name: text(v.name, 60) } : null;
    }
    case 'jump':
    case 'remove': {
      const item = idOf(v.item);
      return item ? { do: v.do, item } : null;
    }
    case 'move': {
      const item = idOf(v.item);
      const before = v.before === null ? null : idOf(v.before);
      return item && (before || v.before === null) ? { do: 'move', item, before } : null;
    }
    case 'share':
      return { do: 'share', title: text(v.title, 140) || 'A video', length: secs(v.length) || null };
    case 'next':
    case 'clear':
    case 'unshare':
      return { do: v.do };
    default:
      return null;
  }
}

/** A browser's description of a connection is a few thousand letters long. */
const PEER_MAX = 20_000;
const WHY: readonly NotReady[] = ['load', 'tap', 'prepare', 'no'];

/** A message about playback, checked. null when it isn't one, or makes no sense. */
export function readToRoom(v: unknown): ToRoom | null {
  if (!isObject(v)) return null;
  switch (v.t) {
    case 'pb.cmd': {
      const [id, turn, cmd] = [whole(v.id), whole(v.turn), readPlay(v.cmd)];
      return id !== null && turn !== null && cmd ? { t: 'pb.cmd', id, turn, when: secs(v.when) ?? 0, cmd } : null;
    }
    case 'q.cmd': {
      const [id, turn, cmd] = [whole(v.id), whole(v.turn), readQueue(v.cmd)];
      return id !== null && turn !== null && cmd ? { t: 'q.cmd', id, turn, cmd } : null;
    }
    case 'pb.ready': {
      const cue = whole(v.cue);
      if (cue === null) return null;
      if (v.ready === true) return { t: 'pb.ready', cue, ready: true };
      const pct = secs(v.pct);
      return {
        t: 'pb.ready', cue, ready: false,
        why: WHY.find((w) => w === v.why) ?? 'load',
        ...(pct === null ? {} : { pct: Math.min(100, Math.round(pct)) }),
      };
    }
    case 'pb.ended': {
      const turn = whole(v.turn);
      return turn === null ? null : { t: 'pb.ended', turn };
    }
    case 'pb.length': {
      const [turn, long] = [whole(v.turn), secs(v.secs)];
      return turn !== null && long ? { t: 'pb.length', turn, secs: long } : null;
    }
    case 'pb.peer':
      return typeof v.to === 'string' && v.to.length <= 64 && isObject(v.data) && JSON.stringify(v.data).length <= PEER_MAX ? { t: 'pb.peer', to: v.to, data: v.data } : null;
    case 'time': {
      if (typeof v.a !== 'number' || !Number.isFinite(v.a)) return null;
      const rtt = secs(v.rtt);
      return { t: 'time', a: v.a, ...(rtt === null ? {} : { rtt }) };
    }
    default:
      return null;
  }
}
