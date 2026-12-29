import {
  type Args,
  BRIDGE_VERSION,
  type CallName,
  calls,
  type ErrorCode,
  type EventData,
  type EventName,
  events,
  FromApp,
  type Value,
} from './contract.ts';

/** The object the app puts in the page (`window.sangNative`), or anything that behaves like it. */
export interface Port {
  postMessage(text: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export class NativeFailure extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, text: string) {
    super(text);
    this.name = 'NativeFailure';
    this.code = code;
  }
}

/** Calls that wait for a person: a question about the mic, a copy of a large film, a film that stands still. */
const PATIENT: ReadonlySet<CallName> = new Set(['call.start', 'call.update', 'films.export', 'player.picture']);
const PATIENCE = 10_000;

export interface Bridge {
  call<N extends CallName>(name: N, args: Args<N>): Promise<Value<N>>;
  /** Returns the way to stop listening. */
  on<N extends EventName>(name: N, listener: (data: EventData<N>) => void): () => void;
}

interface Waiting {
  name: CallName;
  done(value: unknown): void;
  fail(error: Error): void;
}

type Listener = (data: never) => void;

export function connect(port: Port): Bridge {
  let last = 0;
  const waiting = new Map<number, Waiting>();
  const listeners = new Map<EventName, Set<Listener>>();

  port.onmessage = ({ data }) => {
    const message = read(data);
    if (!message) return console.warn('The app sent something unreadable');
    if ('event' in message) return tell(message.event, message.data);
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if (!call) return;
    if (!message.ok) return call.fail(new NativeFailure(message.error.code, message.error.text));
    const value = calls[call.name].value.safeParse(message.value);
    if (value.success) call.done(value.data);
    else call.fail(new NativeFailure('failed', `${call.name} answered something unreadable`));
  };

  function tell(name: string, data: unknown) {
    if (!Object.hasOwn(events, name)) return; // a newer app
    const event = name as EventName;
    const parsed = events[event].safeParse(data);
    if (!parsed.success) return console.warn(`The app's ${name} is unreadable`);
    for (const listener of [...(listeners.get(event) ?? [])]) listener(parsed.data as never);
  }

  return {
    call: (name, args) =>
      new Promise((resolve, reject) => {
        const id = ++last;
        const late = PATIENT.has(name)
          ? undefined
          : setTimeout(() => {
              waiting.delete(id);
              reject(new NativeFailure('failed', `${name} got no answer`));
            }, PATIENCE);
        waiting.set(id, {
          name,
          done: (value) => {
            clearTimeout(late);
            resolve(value as Value<typeof name>);
          },
          fail: (error) => {
            clearTimeout(late);
            reject(error);
          },
        });
        port.postMessage(JSON.stringify({ v: BRIDGE_VERSION, id, call: name, args }));
      }),
    on(name, listener) {
      const set = listeners.get(name) ?? new Set<Listener>();
      listeners.set(name, set);
      set.add(listener as Listener);
      return () => set.delete(listener as Listener);
    },
  };
}

function read(data: unknown) {
  if (typeof data !== 'string') return null;
  try {
    const message = JSON.parse(data);
    const parsed = FromApp.safeParse(message);
    return parsed.success ? { ...parsed.data, value: message.value as unknown, data: message.data as unknown } : null;
  } catch {
    return null;
  }
}
