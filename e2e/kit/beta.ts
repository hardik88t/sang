// Sang itself, as it goes live: the built page, the real Worker, database and rooms, at an address
// of its own on the test's internet.
import path from 'node:path';
import { createTestHarness, experimental_readRawConfig } from 'wrangler';
import type { Internet } from './internet.ts';

export const SANG = 'sang.test';

const SERVER = path.join(import.meta.dirname, '..', '..', 'apps', 'server');

export interface Beta {
  /** Puts a room to sleep, as Cloudflare does when nothing happens. Its connections stay open. */
  sleep(room: string): Promise<void>;
  /** Puts this many videos in someone's Library at once, the last one newest. Adding links has a limit a minute. */
  fill(
    username: string,
    videos: ReadonlyArray<{ kind: 'link' | 'youtube'; ref: string; title: string }>,
  ): Promise<void>;
  /** What the Worker wrote to its log. */
  log(): string[];
  close(): Promise<void>;
}

export async function startBeta(internet: Internet, keys: Record<string, string>): Promise<Beta> {
  const { rawConfig } = experimental_readRawConfig({ config: path.join(SERVER, 'wrangler.jsonc') });
  const harness = createTestHarness({
    root: SERVER,
    workers: [
      {
        config: {
          ...rawConfig,
          // The browsers come over https. The converter's container is tested by itself.
          dev: { ...rawConfig.dev, upstream_protocol: 'https', enable_containers: false },
          vars: { ...rawConfig.vars, VERSION: 'test', DEV_SIGN_IN: 'yes', SITE_SECRET: 'only for tests', ...keys },
        },
      },
    ],
  });

  // The harness sends the Worker's own requests through this process.
  const outside = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const { hostname } = new URL(input instanceof Request ? input.url : input);
    return hostname === '127.0.0.1' || hostname === 'localhost' ? outside(input, init) : internet.fetch(input, init);
  };

  const { url } = await harness.listen();
  internet.server(SANG, url);
  const worker = harness.getWorker();
  await worker.applyD1Migrations('DB');
  const { DB } = (await worker.getEnv()) as { DB: D1 };
  return {
    async sleep(link) {
      const room = await DB.prepare('SELECT id FROM rooms WHERE link = ?').bind(link).first<{ id: string }>();
      if (!room) throw new Error(`No room ${link}`);
      await worker.evictDurableObject('RoomObject', { name: room.id, webSockets: 'hibernate' });
    },
    async fill(username, videos) {
      const rows = JSON.stringify(videos.map((one, i) => ({ ...one, id: `${username}${i}`.padStart(16, '0') })));
      const video = `INSERT INTO videos (id, kind, ref, title, info, created_at)
        SELECT value ->> 'id', value ->> 'kind', value ->> 'ref', value ->> 'title', ?2, ?3 + key FROM json_each(?1)`;
      const info = JSON.stringify({ type: 'video/mp4', size: 1_000_000, duration: 60 });
      await DB.prepare(video).bind(rows, info, Date.now()).run();
      const item = `INSERT INTO items (id, owner_id, video_id, visibility, share_key, added_at)
        SELECT value ->> 'id', u.id, value ->> 'id', 'private', value ->> 'id', ?3 + key
        FROM json_each(?1) JOIN users u ON u.username = ?2`;
      await DB.prepare(item).bind(rows, username, Date.now()).run();
    },
    log: () => harness.getLogs().map(({ level, message }) => `${level}: ${message}`),
    async close() {
      globalThis.fetch = outside;
      await harness.close();
    },
  };
}

interface D1 {
  prepare(sql: string): {
    bind(...values: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> };
  };
}
