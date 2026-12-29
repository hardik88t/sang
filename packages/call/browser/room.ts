// A room with nothing but a call in it, on a real socket, for the browser tests.
import type { AddressInfo } from 'node:net';
import { randomId } from '@sang/kit';
import { PING, PONG, type RoomRulesOwn } from '@sang/protocol';
import type { CallOut, Signal } from '@sang/protocol/room';
import { type MakePart, RoomCore, SITE_RULES } from '@sang/room';
import { type WebSocket, WebSocketServer } from 'ws';
import { makeCall } from '../src/part.ts';

export function startRoom(pass: ((data: Signal) => Promise<Signal>) | null = null) {
  const lines: string[] = [];
  let pieces = 0;
  const sockets = new Map<string, WebSocket>();
  let seats: Extract<CallOut, { t: 'call.seats' }>['seats'] = [];
  let wake: NodeJS.Timeout | undefined;
  let core = start();

  function start(): RoomCore {
    const listener: MakePart = () => ({
      name: 'lines',
      accepts: {},
      restore: () => {},
      snapshot: () => null,
      message: () => {},
      said: (text) => void lines.push(text),
    });
    return new RoomCore({
      config: { id: 'test', name: 'Test', site: SITE_RULES, own: { callMax: 4 }, maxPeople: null },
      parts: [listener, makeCall],
      ports: {
        now: Date.now,
        send: (socket, frame) => {
          for (const message of [JSON.parse(frame)].flat()) {
            if (message.t === 'call.seats') seats = message.seats;
            if (message.t === 'room.no') lines.push(`REFUSED ${message.text}`);
          }
          sockets.get(socket)?.send(frame);
        },
        sendBytes: (socket, bytes) => {
          pieces++;
          sockets.get(socket)?.send(bytes);
        },
        close: (socket, code) => sockets.get(socket)?.close(code),
        lastHeard: Date.now,
        save: () => {},
        wakeAt: (time) => {
          clearTimeout(wake);
          if (time !== null) wake = setTimeout(() => core.wake(), Math.max(0, time - Date.now()));
        },
        ask: () => Promise.reject(new Error('Nobody to ask')),
      },
    });
  }

  // Setup goes by the wire, one after the other, when there is one.
  let passing: Promise<unknown> = Promise.resolve();
  const onTheWire = async (frame: string) => {
    const message = JSON.parse(frame);
    return pass && message.t === 'call.signal' ? JSON.stringify({ ...message, data: await pass(message.data) }) : frame;
  };

  const server = new WebSocketServer({ port: 0 });
  server.on('connection', (ws, request) => {
    const socket = randomId(8);
    const name = new URL(request.url ?? '', 'http://room').searchParams.get('name') ?? '';
    sockets.set(socket, ws);
    core.open({ socket, account: name, name, at: Date.now() });
    ws.on('message', (raw, isBinary) => {
      if (isBinary) return core.heardBytes(socket, new Uint8Array(raw as Buffer));
      const frame = String(raw);
      if (frame === PING) return ws.send(PONG);
      if (!pass) return core.heard(socket, frame);
      passing = passing.then(async () => core.heard(socket, await onTheWire(frame)));
    });
    ws.on('close', (code) => {
      if (sockets.delete(socket)) core.closed(socket, code);
    });
  });

  return {
    lines,
    port: (server.address() as AddressInfo).port,
    seats: () => seats,
    /** How many pieces of voice went through it. */
    pieces: () => pieces,
    /** As when everything about the room is lost: nobody is known any more. */
    restart: () => {
      const open = [...sockets.values()];
      sockets.clear();
      core = start();
      for (const ws of open) ws.terminate();
    },
    rules: (own: RoomRulesOwn) => core.configure({ own }),
    stop: () => {
      clearTimeout(wake);
      for (const ws of server.clients) ws.terminate();
      server.close();
    },
  };
}
