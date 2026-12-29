import { reset } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { type RoomIn, type RoomOut, type Route, type RouteInput, type RouteOutput, routes } from '@sang/protocol';

const SITE = 'https://sang.test';
let names = 0;
let homes = 0;
/** A username nobody else has. */
export const someone = () => `person${++names}`;

export { reset };

/** One person's browser: it keeps the cookie and says where it comes from. */
export class Visitor {
  cookie = '';
  name = '';
  origin: string | null = SITE;
  /** Everybody lives somewhere else, unless a test says not. */
  address = `198.51.${++homes >> 8}.${homes & 255}`;

  async signIn(name = someone(), role: 'admin' | 'user' = 'user'): Promise<this> {
    this.name = name;
    await this.fetch('POST', '/api/dev/sign-in', { username: name, role });
    return this;
  }

  async fetch(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const answer = await exports.default.fetch(
      new Request(SITE + path, {
        method,
        headers: {
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...(this.origin ? { origin: this.origin } : {}),
          'cf-connecting-ip': this.address,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }),
      }),
    );
    const [cookie] = answer.headers.getSetCookie();
    if (cookie) this.cookie = cookie.includes('Max-Age=0') ? '' : (cookie.split(';')[0] ?? '');
    return answer;
  }

  /** Calls a route of the contract, as the page does. */
  async raw<R extends Route>(route: R, input: RouteInput<R>): Promise<{ status: number; body: unknown }> {
    const rest: Record<string, unknown> = { ...(input as object) };
    const path = route.path.replaceAll(/:(\w+)/g, (_all, name: string) => {
      const value = String(rest[name]);
      delete rest[name];
      return encodeURIComponent(value);
    });
    const inUrl = route.method === 'GET' || route.method === 'DELETE';
    const given = Object.entries(rest).filter(([, value]) => value !== undefined);
    const query = inUrl && given.length ? `?${new URLSearchParams(given.map(([k, v]) => [k, String(v)]))}` : '';
    const answer = await this.fetch(route.method, path + query, route.in && !inUrl ? rest : undefined);
    return { status: answer.status, body: answer.status === 204 ? undefined : await answer.json() };
  }

  async call<R extends Route>(route: R, input: RouteInput<R>): Promise<RouteOutput<R>> {
    const { status, body } = await this.raw(route, input);
    if (status >= 400) throw new Error(`${status} ${JSON.stringify(body)}`);
    return body as RouteOutput<R>;
  }

  /** What a call was refused with. */
  async no<R extends Route>(route: R, input: RouteInput<R>): Promise<{ status: number; text: string }> {
    const { status, body } = await this.raw(route, input);
    if (status < 400) throw new Error(`It went through: ${JSON.stringify(body)}`);
    return { status, text: (body as { error: { text: string } }).error.text };
  }

  room = (name = 'Film night', more: object = {}) => this.call(routes.rooms.create, { name, ...more });

  async enter(id: string, hello: object = {}): Promise<Seat> {
    const answer = await this.fetch('GET', `/ws/rooms/${id}`, undefined, { upgrade: 'websocket' });
    if (!answer.webSocket) throw new Error(`${answer.status} ${await answer.text()}`);
    const seat = new Seat(answer.webSocket);
    seat.say({ t: 'hello', ...hello });
    return seat;
  }
}

/** An open connection to a room. */
export class Seat {
  heard: RoomOut[] = [];
  bytes: number[][] = [];
  closed: number | null = null;
  readonly ws: WebSocket;

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.accept();
    ws.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string') return void this.bytes.push([...new Uint8Array(data as ArrayBuffer)]);
      if (data === 'pong') return;
      const read = JSON.parse(data) as RoomOut | RoomOut[];
      this.heard.push(...(Array.isArray(read) ? read : [read]));
    });
    ws.addEventListener('close', ({ code }) => {
      this.closed = code;
    });
  }

  say(message: RoomIn) {
    this.ws.send(JSON.stringify(message));
  }

  async wait<T extends RoomOut['t']>(
    t: T,
    fits: (m: Extract<RoomOut, { t: T }>) => boolean = () => true,
  ): Promise<Extract<RoomOut, { t: T }>> {
    return eventually(
      () =>
        this.heard.findLast((m): m is Extract<RoomOut, { t: T }> => m.t === t && fits(m as Extract<RoomOut, { t: T }>)),
      `"${t}"; heard ${JSON.stringify(this.heard)}`,
    );
  }
}

/** Looks again until there is something, for at most 3 seconds. */
export async function eventually<T>(
  look: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  what = 'it',
): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const found = await look();
    if (found) return found;
    await scheduler.wait(10);
  }
  throw new Error(`Waited 3 s for ${what}`);
}

/** The Durable Object of the room behind a link. */
export async function objectOf(link: string) {
  const row = await env.DB.prepare('SELECT id FROM rooms WHERE link = ?').bind(link).first<{ id: string }>();
  if (!row) throw new Error('No such room');
  return env.ROOMS.get(env.ROOMS.idFromName(row.id));
}

/** An address Sang gave, without the site, as a page would ask for it. */
export const pathOf = (url: string): string => {
  const { pathname, search } = new URL(url);
  return pathname + search;
};
