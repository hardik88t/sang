// The internet of a test. Every address the browsers and the server ask for is answered here, by
// this process, so a test never leaves the computer and Sang needs no switch for being tested.
//
// Browsers arrive through their `Line`; the server's own requests arrive through `fetch`.
import http from 'node:http';
import http2 from 'node:http2';
import type { Socket } from 'node:net';
import { type Duplex, duplexPair, Readable } from 'node:stream';
import { buffer, text } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { constants, createZstdCompress } from 'node:zlib';
import { certificate } from './certificate.ts';

export type Site = (request: Request) => Response | Promise<Response>;

/** What a test makes of a server's files on their way: see deploy.ts. */
export interface Edit {
  /** Which file is meant by this path. */
  path(asked: string): string;
  text(answered: string): string;
}

/** Chrome itself asks here about the boxes on a page, now and then. No page of Sang does. */
const CHROMES_OWN = ['content-autofill.googleapis.com'];

export class Internet {
  /** Addresses somebody asked for that no test expected. A test that ends with one fails: `person` in test.ts. */
  readonly strangers = new Set<string>();
  readonly #sites = new Map<string, Site>();
  readonly #servers = new Map<string, { to: URL; edit?: Edit | undefined; down?: boolean }>();
  /** Parts of a page that never change under their name, zipped, as Cloudflare keeps them near the people who ask. */
  readonly #lasting = new Map<string, { headers: http.IncomingHttpHeaders; bytes: Buffer }>();
  readonly #sockets = new Set<Socket>();
  readonly #server: http2.Http2SecureServer;

  constructor() {
    for (const host of CHROMES_OWN) this.site(host, () => new Response(null, { status: 404 }));
    const { key, cert } = certificate();
    this.#server = http2.createSecureServer({ key, cert, allowHTTP1: true });
    // Node's HTTP/2 requests are made to be used as HTTP/1 ones; only their types differ.
    this.#server.on(
      'request',
      (req, res) => void this.#answer(req as unknown as http.IncomingMessage, res as unknown as http.ServerResponse),
    );
    this.#server.on('upgrade', (req: http.IncomingMessage, socket: Socket, head: Buffer) =>
      this.#upgrade(req, socket, head),
    );
    this.#server.on('secureConnection', (socket) => {
      this.#sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => this.#sockets.delete(socket));
    });
  }

  /**
   * A new connection. It stays in this process: a socket of the computer's own would take in megabytes
   * at once, and a slow line would go on bringing what nobody waits for any more.
   */
  connect(): Duplex {
    const [here, there] = duplexPair();
    this.#server.emit('connection', there);
    return here;
  }

  /** Answers for an address, such as `films.test`. */
  site(host: string, answer: Site): void {
    this.#sites.set(host, answer);
  }

  /** Passes an address on to a server on this computer, WebSockets too. */
  server(host: string, to: URL): void {
    this.#servers.set(host, { to });
  }

  /** Until it's called with nothing. */
  edit(host: string, edit?: Edit): void {
    const server = this.#servers.get(host);
    if (server) server.edit = edit;
  }

  /** The server fails. Its address is still answered, by whatever stands before it. */
  down(host: string, isDown: boolean): void {
    const server = this.#servers.get(host);
    if (server) server.down = isDown;
  }

  /** In place of the server's own `fetch`. */
  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    return this.#find(new URL(request.url).host)(request);
  };

  close(): void {
    for (const socket of this.#sockets) socket.destroy();
  }

  #find(host: string): Site {
    return (
      this.#sites.get(host) ??
      (() => {
        this.strangers.add(host);
        return new Response('No test answers for this address', { status: 502 });
      })
    );
  }

  async #answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const host = hostOf(req);
    const server = this.#servers.get(host);
    if (server?.down) {
      res.writeHead(503, { 'content-type': 'text/html' }).end('Try again later');
      return;
    }
    if (server) {
      this.#pass(req, res, host, server.to, server.edit);
      return;
    }
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const body = req.method === 'GET' || req.method === 'HEAD' ? null : Readable.toWeb(req);
    const answer = await this.#find(host)(
      new Request(`https://${host}${req.url}`, {
        method: req.method ?? 'GET',
        headers: headersOf(req),
        body,
        duplex: 'half',
        signal: gone.signal,
      } as RequestInit),
    );
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    if (!answer.body) {
      res.end();
      return;
    }
    // A body that breaks breaks the connection, as a real site's does. A browser that has seen enough hangs up.
    await pipeline(Readable.fromWeb(answer.body as ReadableStream), res).catch(() => res.destroy());
  }

  #pass(req: http.IncomingMessage, res: http.ServerResponse, host: string, to: URL, edit?: Edit): void {
    const asked = headersOf(req);
    // Its tags are those of the files as they were.
    if (edit) delete asked['if-none-match'];
    const name = `${host}${req.url}`;
    const kept = !edit && req.method === 'GET' && takesZstd(req) && this.#lasting.get(name);
    if (kept) {
      res.writeHead(200, kept.headers).end(kept.bytes);
      return;
    }
    const onward = http.request(
      new URL(edit?.path(req.url ?? '/') ?? req.url ?? '/', to),
      {
        method: req.method,
        headers: { ...asked, ...asHttps(host), 'accept-encoding': 'identity' },
        agent: false,
      },
      (answer) => {
        const { connection: _, 'transfer-encoding': __, 'keep-alive': ___, ...headers } = answer.headers;
        const status = answer.statusCode ?? 502;
        if (edit && /javascript|css|html/.test(headers['content-type'] ?? '')) {
          delete headers['content-length'];
          delete headers.etag;
          text(answer).then(
            (whole) => res.writeHead(status, headers).end(edit.text(whole)),
            () => res.destroy(),
          );
          return;
        }
        const zip = status === 200 && ZIPPED.test(headers['content-type'] ?? '') && takesZstd(req);
        if (zip) {
          delete headers['content-length'];
          headers['content-encoding'] = 'zstd';
        }
        // Asked with HEAD, an answer has no body worth keeping.
        if (zip && req.method === 'GET' && /\bimmutable\b/.test(headers['cache-control'] ?? '')) {
          buffer(answer.pipe(createZstdCompress(AS_CLOUDFLARE))).then(
            (bytes) => {
              this.#lasting.set(name, { headers, bytes });
              res.writeHead(status, headers).end(bytes);
            },
            () => res.destroy(),
          );
          return;
        }
        res.writeHead(status, headers);
        const sent = zip ? pipeline(answer, createZstdCompress(AS_CLOUDFLARE), res) : pipeline(answer, res);
        sent.catch(() => res.destroy());
      },
    );
    onward.on('error', () => res.destroy());
    res.on('close', () => onward.destroy());
    req.pipe(onward);
  }

  #upgrade(req: http.IncomingMessage, socket: Socket, head: Buffer): void {
    const host = hostOf(req);
    const to = this.#servers.get(host)?.to;
    if (!to) {
      this.strangers.add(host);
      socket.destroy();
      return;
    }
    const onward = http.request(new URL(req.url ?? '/', to), {
      headers: { ...req.headers, ...asHttps(host) },
      agent: false,
    });
    onward.on('upgrade', (answer, behind, first) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines(answer.rawHeaders)}\r\n`);
      if (first.length > 0) socket.write(first);
      if (head.length > 0) behind.write(head);
      socket.pipe(behind).pipe(socket);
      behind.on('error', () => socket.destroy());
      behind.on('close', () => socket.destroy());
      socket.on('close', () => behind.destroy());
    });
    onward.on('response', (answer) => {
      socket.write(`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\n${lines(answer.rawHeaders)}\r\n`);
      answer.pipe(socket);
    });
    onward.on('error', () => socket.destroy());
    onward.end();
  }
}

// Cloudflare zips what it sends, and how well decides how fast a page comes up. This gives the size the
// beta's own script has over the line; the server of the test zips a fifth worse.
const ZIPPED = /^(text\/|application\/(javascript|json|manifest\+json)|image\/svg)/;
const AS_CLOUDFLARE = { params: { [constants.ZSTD_c_compressionLevel]: 3 } };
const takesZstd = (req: http.IncomingMessage) => /\bzstd\b/.test(String(req.headers['accept-encoding'] ?? ''));

/** What Cloudflare tells the Worker about how somebody arrived. */
const asHttps = (host: string) => ({ host, 'x-forwarded-proto': 'https' });

const hostOf = (req: http.IncomingMessage): string => String(req.headers[':authority'] ?? req.headers.host ?? '');

const headersOf = (req: http.IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    Object.entries(req.headers)
      .filter(([name]) => !name.startsWith(':'))
      .map(([name, value]) => [name, String(value)]),
  );

function lines(raw: string[]): string {
  let text = '';
  for (let i = 0; i < raw.length; i += 2) text += `${raw[i]}: ${raw[i + 1]}\r\n`;
  return text;
}
