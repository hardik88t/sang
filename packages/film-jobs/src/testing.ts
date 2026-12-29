// Made-up films, and a converter that does what the real one does to them.

import type { AudioTrack, Look, Made, Task, TaskStatus } from './converter-contract.ts';
import { evenly, type File, keyOf } from './file.ts';
import type { Box, BoxSize, Bucket, Clock } from './ports.ts';
import { sure } from './sure.ts';

export const CHUNK = 64 * 1024;

// ---------- Films ----------

export const audio = (codec: string, channels = 2, n = 0): AudioTrack => ({
  n,
  codec,
  channels,
  language: null,
  title: null,
  isDefault: n === 0,
});
export const aLook = (more: Partial<Look> = {}): Look => ({
  seconds: 2400,
  container: 'mov,mp4',
  audio: [audio('aac')],
  captions: [],
  chapters: [],
  picture: { codec: 'h264', width: 1920, height: 1080, fps: 24, hdr: false, profile5: false, bitrate: 4000 },
  ...more,
});

/** Starts like the kind of file it's to be, and is noise after that. */
export function filmBytes(kind: 'mp4' | 'mkv', noise: Uint8Array): Uint8Array {
  const bytes = noise.slice();
  if (kind === 'mkv')
    bytes.set([
      0x1a,
      0x45,
      0xdf,
      0xa3,
      0x01,
      0,
      0,
      0,
      0,
      0,
      0,
      0x1f,
      0x42,
      0x82,
      0x88,
      ...new TextEncoder().encode('matroska'),
    ]);
  else {
    // ftyp, a small moov, and an mdat that fills the rest.
    const view = new DataView(bytes.buffer);
    const box = (at: number, size: number, name: string) => {
      view.setUint32(at, size);
      bytes.set(new TextEncoder().encode(name), at + 4);
    };
    box(0, 24, 'ftyp');
    bytes.set(new TextEncoder().encode('isom'), 8);
    box(24, 1000, 'moov');
    box(1024, bytes.length - 1024, 'mdat');
  }
  return bytes;
}

// ---------- The converter ----------

type Oops = 'dies' | 'gets stuck' | { error: string; code?: 'no_picture' };

export interface Converter extends Box {
  look: Look | ((bytes: Uint8Array) => Look);
  /** What goes wrong with a task, by how often it was asked for. */
  behave: (task: Task, times: number) => Oops | undefined;
  done: Task[];
  starts: BoxSize[];
  isUp: boolean;
  /** How large a second of picture comes out. */
  perSecond: number;
  /** How large the whole film is, so it can tell how long half of it is. */
  fullSize: number;
  /** Everything it was working on is gone. */
  die(): void;
}

const text = (s: string) => new TextEncoder().encode(s);
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => {
    out.set(p, at);
    return at + p.length;
  }, 0);
  return out;
};

/** Where it reads and writes. `whole`: all of a file, or an error when some of it isn't there. */
export type Shelf = Pick<Bucket, 'put'> & { whole(file: File): Uint8Array | Promise<Uint8Array> };

/** Doesn't make films, but reads and writes everything the real one would, and says so. */
export function converter(bucket: Shelf, clock: Pick<Clock, 'sleep'>): Converter {
  const tasks = new Map<string, { status: TaskStatus }>();
  const times = new Map<string, number>();
  const read = async ({ size, spans }: { size: number; spans: (File & { at: number })[] }) => {
    const out = new Uint8Array(size);
    for (const s of spans) out.set(await bucket.whole(s), s.at);
    return out;
  };
  const write = async (base: string, bytes: Uint8Array): Promise<File> => {
    const file = evenly(base, bytes.length, CHUNK);
    for (let n = Math.ceil(bytes.length / CHUNK) - 1; n >= 0; n--)
      await bucket.put(keyOf(base, n), bytes.slice(n * CHUNK, (n + 1) * CHUNK));
    return file;
  };
  const make = async (task: Task): Promise<Made> => {
    const lookAt = (bytes: Uint8Array) => (typeof me.look === 'function' ? me.look(bytes) : me.look);
    const captions = async (list: { n: number; key: string }[]) => {
      for (const c of list) await bucket.put(c.key, text(`WEBVTT ${c.n}`));
      return list;
    };
    switch (task.do) {
      case 'look':
        return { look: lookAt(await read(task.in)) };
      case 'film': {
        const bytes = await read(task.in);
        const share = task.partial ? sure(task.in.spans[0]).size / me.fullSize : 1;
        return {
          file: await write(task.out, join([text('MP4:'), bytes])),
          look: lookAt(bytes),
          seconds: lookAt(bytes).seconds * share,
          captions: await captions(task.captions),
        };
      }
      case 'stream': {
        const bytes = join([
          text('MP4:'),
          ...(await Promise.all([...task.picture, ...task.sound.flatMap((s) => s.files)].map(read))),
        ]);
        return { file: await write(task.out, bytes), look: lookAt(bytes), seconds: lookAt(bytes).seconds };
      }
      case 'captions':
        await read(task.in);
        return { captions: await captions(task.captions) };
      case 'poster':
        await read(task.in);
        await bucket.put(task.key, text('JPEG'));
        return { poster: task.key };
      case 'cuts': {
        const cuts = [];
        const { seconds } = lookAt(await read(task.in));
        for (let at = task.every; at < seconds - task.every / 2; at += task.every)
          cuts.push({ from: at, first: at + 0.02 });
        return { cuts, startsAt: 0 };
      }
      case 'piece': {
        const to = task.to ?? lookAt(await read(task.in)).seconds;
        const label = text(`[${task.from}-${task.to ?? 'end'}]`);
        return {
          file: await write(task.out, join([label, new Uint8Array(Math.round((to - task.from) * me.perSecond))])),
        };
      }
      case 'sound':
        await read(task.in);
        return { file: await write(task.out, text(`[sound ${task.tracks.length}]`)) };
      case 'join': {
        const bytes = join([
          ...(await Promise.all([...task.pieces.map((p) => p.in), ...(task.sound ? [task.sound] : [])].map(read))),
        ]);
        return { file: await write(task.out, bytes), seconds: lookAt(bytes).seconds, height: 720 };
      }
    }
  };
  const run = async (id: string, task: Task) => {
    const mine = { status: { state: 'running', pct: 0, moved: 0 } as TaskStatus };
    tasks.set(id, mine);
    const name = task.do + ('from' in task ? task.from : '');
    times.set(name, (times.get(name) ?? 0) + 1);
    const oops = me.behave(task, sure(times.get(name)));
    await clock.sleep(1000);
    if (oops === 'dies') {
      me.die();
      return;
    }
    if (oops === 'gets stuck') {
      mine.status = { state: 'running', pct: 42, moved: 7 };
      return;
    }
    if (oops) {
      mine.status = { state: 'failed', ...oops };
      return;
    }
    try {
      const made = await make(task);
      if (tasks.get(id) !== mine) return;
      me.done.push(task);
      mine.status = { state: 'done', made };
    } catch (err) {
      mine.status = { state: 'failed', error: String(err) };
    }
  };
  const me: Converter = {
    look: aLook(),
    behave: () => {},
    done: [],
    starts: [],
    isUp: false,
    perSecond: 100,
    fullSize: 0,
    die: () => {
      tasks.clear();
      me.isUp = false;
    },
    async up(size) {
      if (!me.isUp) {
        me.starts.push(size);
        me.isUp = true;
      }
    },
    async ask(path, { method = 'GET', body } = {}) {
      if (!me.isUp) throw new Error('The container is not running');
      const id = path.slice('/tasks/'.length);
      if (method === 'PUT') {
        if (!tasks.has(id)) {
          tasks.clear();
          void run(id, JSON.parse(sure(body)) as Task);
        }
        return new Response('ok');
      }
      if (method === 'DELETE') {
        tasks.delete(id);
        return new Response('ok');
      }
      const task = tasks.get(id);
      return task ? Response.json(task.status) : new Response('', { status: 404 });
    },
    async down() {
      me.die();
    },
  };
  return me;
}
