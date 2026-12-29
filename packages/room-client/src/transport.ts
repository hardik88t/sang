/** One connection to a room: a WebSocket, or a room inside this page (`local.ts`). */
export interface Connection {
  send(frame: string): void;
  /** false: they were let go, because what was sent before is still waiting. Not there: it takes none. */
  sendBytes?(bytes: Uint8Array<ArrayBuffer>): boolean;
  close(code: number): void;
}

export interface ConnectionEvents {
  opened(): void;
  heard(frame: string): void;
  heardBytes?(bytes: Uint8Array): void;
  /** Called once, also when it never opened. */
  closed(code: number): void;
}

export type Connect = (events: ConnectionEvents) => Connection;

// What this file needs of the browser's own WebSocket.
interface Socket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(code?: number): void;
}
declare const WebSocket: new (url: string) => Socket;

const OPEN = 1;
/** Bytes are only worth something now. With more than this waiting, they would come too late. */
const WAITING_MOST = 2_000;

export function webSocket(url: string): Connect {
  return (events) => {
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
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
      else events.heardBytes?.(new Uint8Array(event.data as ArrayBuffer));
    };
    socket.onclose = (event) => end(event.code);
    return {
      send: (frame) => {
        if (socket.readyState === OPEN) socket.send(frame);
      },
      sendBytes: (bytes) => {
        if (socket.readyState !== OPEN || socket.bufferedAmount > WAITING_MOST) return false;
        socket.send(bytes);
        return true;
      },
      close: (code) => {
        socket.close(code);
        // A dead network can keep the browser waiting for a minute before it says "closed".
        end(code);
      },
    };
  };
}
