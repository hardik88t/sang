// What film work needs from where it runs. Cloudflare gives it a bucket, a
// Durable Object's storage and a container; tests give it stand-ins.

export interface Clock {
  now(): number;
  /** Resolves early when `signal` aborts. Never throws. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const over = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', over);
        resolve();
      };
      const timer = setTimeout(over, ms);
      signal?.addEventListener('abort', over);
    }),
};

export type Fetch = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: 'follow' | 'manual' },
) => Promise<Response>;

// ---------- The bucket ----------

/** The part of R2 this uses. */
export interface Bucket {
  get(
    key: string,
    options?: { range?: { offset: number; length: number } },
  ): Promise<{ size: number; body: ReadableStream<Uint8Array>; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  put(key: string, bytes: ArrayBuffer | Uint8Array): Promise<unknown>;
  /** A thousand at once, at most. */
  delete(keys: string[]): Promise<void>;
  list(options: {
    prefix: string;
    cursor?: string;
  }): Promise<{ objects: { key: string; size: number }[]; truncated: boolean; cursor?: string }>;
}

// ---------- What a job remembers ----------

/**
 * A job's own storage. It outlives a restart, so everything a job would need to
 * carry on is in here before the next thing is done.
 */
export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(keys: string[]): Promise<unknown>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  deleteAll(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

// ---------- The converter ----------

export type BoxSize = 'small' | 'large' | 'less';

/** The container with ffmpeg in it. It has no way out but the bucket (see converter-contract.ts). */
export interface Box {
  /** Starts it if it isn't running, and waits until it answers. */
  up(size: BoxSize): Promise<void>;
  ask(path: string, init?: { method?: string; body?: string; signal?: AbortSignal }): Promise<Response>;
  down(): Promise<void>;
}
