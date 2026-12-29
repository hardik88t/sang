/** One connection to a room: a WebSocket, or a room inside this page (`local.ts`). */
export interface Connection {
  send(frame: string): void;
  close(code: number): void;
}

export interface ConnectionEvents {
  opened(): void;
  heard(frame: string): void;
  /** Called once, also when it never opened. */
  closed(code: number): void;
}

export type Connect = (events: ConnectionEvents) => Connection;

// What this file needs of the browser's own WebSocket.
interface Socket {
  readonly readyState: number;
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(code?: number): void;
}
declare const WebSocket: new (url: string) => Socket;

const OPEN = 1;

export function webSocket(url: string): Connect {
  return (events) => {
    const socket = new WebSocket(url);
    let ended = false;
    const end = (code: number) => {
      if (ended) return;
      ended = true;
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      events.closed(code);
    };
    socket.onopen = () => events.opened();
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') events.heard(event.data);
    };
    socket.onclose = (event) => end(event.code);
    return {
      send: (frame) => {
        if (socket.readyState === OPEN) socket.send(frame);
      },
      close: (code) => {
        socket.close(code);
        // A dead network can keep the browser waiting for a minute before it says "closed".
        end(code);
      },
    };
  };
}
