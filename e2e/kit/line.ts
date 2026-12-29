// A person's internet connection, made as bad as a test needs.
//
// It is a proxy for one browser context, so everybody still opens the same address and only the
// person behind it feels the line. Every address leads to the test's own `Internet`. Bytes keep
// their order, as on a real connection: a late piece holds up the ones behind it.
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { type Duplex, Transform } from 'node:stream';

/** How much one connection may have on its way, as a real one's window does: half a second of a slow line. */
const HOLD = 1_000_000;
const HOLD_MS = 500;

export interface Way {
  /** Milliseconds every piece takes. */
  delay: number;
  /** Up to this many more, drawn for each piece. */
  jitter: number;
  /** Kilobits a second, or none for no limit. */
  kbps?: number;
}

export interface LineShape {
  up: Way;
  down: Way;
}

export const GOOD: LineShape = { up: { delay: 0, jitter: 0 }, down: { delay: 0, jitter: 0 } };
/** Uneven on purpose: a clock that takes half the round trip as the way back is then 50 ms off. */
export const FAR: LineShape = { up: { delay: 150, jitter: 100 }, down: { delay: 50, jitter: 60 } };
export const SLOW_4G: LineShape = {
  up: { delay: 75, jitter: 20, kbps: 750 },
  down: { delay: 75, jitter: 20, kbps: 1600 },
};

export type LineState =
  | 'open'
  /** Connections stay up and nothing comes through, and nobody is told. */
  | 'silent'
  /** Connections are cut, and new ones are refused. */
  | 'cut';

export class Line {
  shape: LineShape;
  #state: LineState = 'open';
  readonly #server = http.createServer();
  readonly #sockets = new Set<Socket>();
  readonly #waiting = new Set<() => void>();
  /** Until when each direction is still sending, on a line with a speed. */
  readonly #busy = { up: 0, down: 0 };

  /** @param connect a new connection to the test's `Internet` */
  constructor(connect: () => Duplex, shape: LineShape = GOOD) {
    this.shape = shape;
    this.#server.on('connection', (socket) => this.#keep(socket));
    this.#server.on('connect', (_req, socket, head) => this.#tunnel(connect(), socket as Socket, head));
    // Everything in a test is https. Anything else would be blocked on the live site too.
    this.#server.on('request', (_req, res) => res.writeHead(502).end());
  }

  async open(): Promise<this> {
    await new Promise<void>((done) => this.#server.listen(0, '127.0.0.1', done));
    return this;
  }

  /** For `browser.newContext({ proxy })`. The bypass entry makes Chromium use it for this computer too. */
  get proxy() {
    return { server: `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`, bypass: '<-loopback>' };
  }

  get state(): LineState {
    return this.#state;
  }

  set(state: LineState): void {
    this.#state = state;
    if (state === 'cut') for (const socket of this.#sockets) socket.destroy();
    if (state !== 'silent') this.#release();
  }

  async close(): Promise<void> {
    this.set('cut');
    await new Promise((done) => this.#server.close(done));
  }

  #release(): void {
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    for (const go of waiting) go();
  }

  #keep(socket: Socket): void {
    if (this.#state === 'cut') {
      socket.destroy();
      return;
    }
    socket.setNoDelay(true);
    this.#sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => this.#sockets.delete(socket));
  }

  #tunnel(server: Duplex, client: Socket, head: Buffer): void {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length > 0) server.write(head);
    client.pipe(this.#way('up')).pipe(server);
    server.pipe(this.#way('down')).pipe(client);
    client.on('close', () => server.destroy());
    // An ordinary end follows the bytes still on their way; only a break is passed on at once.
    server.on('error', () => client.destroy());
  }

  #travel(which: 'up' | 'down'): number {
    const { delay, jitter } = this.shape[which];
    return delay + Math.random() * jitter;
  }

  /** One direction of one connection. */
  #way(which: 'up' | 'down'): Transform {
    const pieces: { bytes: Buffer; at: number }[] = [];
    const room = () => held < Math.min(HOLD, ((this.shape[which].kbps ?? Infinity) / 8) * HOLD_MS);
    let held = 0;
    let last = 0;
    let more: (() => void) | undefined;
    let timer: NodeJS.Timeout | undefined;

    const deliver = () => {
      timer = undefined;
      if (this.#state === 'silent') {
        this.#waiting.add(deliver);
        return;
      }
      for (let next = pieces[0]; next && next.at <= performance.now() + 0.5; next = pieces[0]) {
        pieces.shift();
        held -= next.bytes.length;
        way.push(next.bytes);
      }
      if (more && room()) {
        const go = more;
        more = undefined;
        go();
      }
      const next = pieces[0];
      if (next) timer = setTimeout(deliver, next.at - performance.now());
      else ended?.();
    };
    let ended: (() => void) | undefined;

    const way = new Transform({
      transform: (bytes: Buffer, _encoding, done) => {
        const now = performance.now();
        const { kbps } = this.shape[which];
        // Everything on the line shares its speed; each connection keeps its own order.
        const sent = Math.max(now, this.#busy[which]) + (kbps ? (bytes.length * 8) / kbps : 0);
        this.#busy[which] = sent;
        last = Math.max(last, sent + this.#travel(which));
        pieces.push({ bytes, at: last });
        held += bytes.length;
        timer ??= setTimeout(deliver, last - now);
        if (room()) done();
        else more = done;
      },
      flush: (done) => {
        if (pieces.length === 0) done();
        else ended = done;
      },
      destroy: (error, done) => {
        clearTimeout(timer);
        this.#waiting.delete(deliver);
        done(error);
      },
    });
    return way;
  }
}
