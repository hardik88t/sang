import { type Box, type BoxSize, BUCKET_HOST, type Reach } from '@sang/film-jobs';
import type { Env } from '../core/env.ts';

const PORT = 8080;
const ADDRESS = 'http://converter';
/** A container that hasn't answered by then won't. */
const START_MS = 60_000;
const ASK_AGAIN_MS = 200;
/** It works on for this long when its object goes away, as after a deploy: its alarm brings that back much sooner. */
const ALONE_MS = 5 * 60_000;

/**
 * None is bigger than what today's Sang uses, because that costs more. The disk is what `DISK_MB` in the converter's
 * Dockerfile needs. Smallest first.
 */
const SIZES: [BoxSize, ContainerStartResources][] = [
  ['small', { vcpu: 1, memoryMib: 1024, diskMb: 4000 }],
  ['less', { vcpu: 4, memoryMib: 6144, diskMb: 4000 }],
  ['large', { vcpu: 8, memoryMib: 8192, diskMb: 4000 }],
];
const rank = (size: BoxSize) => SIZES.findIndex(([name]) => name === size);

/** There is none in development, and films then stay as they come. Tests put a stand-in here. */
export const CONVERTER = {
  isOn: (env: Env): boolean => env.CONVERTER === 'yes',
  /** For one job's object. */
  of: ({ container, storage, exports }: DurableObjectState, reach: () => Promise<Reach>): Box | null =>
    container ? new Converter(container, storage, async () => exports.ConverterBucket({ props: await reach() })) : null,
};

/** What an object of a job does first: the container it had before it started again is told to go on. */
export const keepUp = async ({ container }: DurableObjectState): Promise<void> => {
  if (container?.running) await container.setInactivityTimeout(ALONE_MS);
};

/** The container with ffmpeg in it (apps/converter), which belongs to one job's object as long as that runs. */
export class Converter implements Box {
  readonly #container: Container;
  readonly #storage: Pick<DurableObjectStorage, 'get' | 'put'>;
  /** Answers what it asks of the bucket. */
  readonly #bucket: () => Promise<Fetcher>;
  /** This object has seen it answer. */
  #isUp = false;

  constructor(
    container: Container,
    storage: Pick<DurableObjectStorage, 'get' | 'put'>,
    bucket: () => Promise<Fetcher>,
  ) {
    this.#container = container;
    this.#storage = storage;
    this.#bucket = bucket;
  }

  /** One that's at least as big as asked goes on: another would have to start its work over. */
  async up(size: BoxSize): Promise<void> {
    const container = this.#container;
    if (container.running) {
      const has = await this.#storage.get<BoxSize>('box');
      if (!has || rank(has) < rank(size)) await this.down();
    }
    if (container.running && this.#isUp) return;
    this.#isUp = false;
    if (!container.running) {
      const [, instance] = SIZES[rank(size)] ?? [];
      const image = container.images.converter;
      if (!instance || !image) throw new Error('There is no image of the converter');
      await this.#storage.put('box', size);
      container.start({ image, instance, enableInternet: false });
      // Without anybody listening, the runtime reports a container that stops as an error of its own.
      container.monitor().catch(() => {});
    }
    // Also for one that was running already: what this object told it is forgotten when the object starts again.
    await container.interceptOutboundHttp(BUCKET_HOST, await this.#bucket());
    await container.setInactivityTimeout(ALONE_MS);
    await this.#answers();
    this.#isUp = true;
  }

  async #answers(): Promise<void> {
    const end = Date.now() + START_MS;
    for (let last = 'it said nothing'; ; ) {
      if (!this.#container.running) throw new Error(`It stopped while it was starting: ${last}`);
      try {
        const answer = await this.ask('/health', { signal: AbortSignal.timeout(2_000) });
        await answer.body?.cancel();
        if (answer.ok) return;
        last = `it answered ${answer.status}`;
      } catch (error) {
        last = error instanceof Error ? error.message : String(error);
      }
      if (Date.now() > end) {
        await this.down();
        throw new Error(`It didn’t get ready: ${last}`);
      }
      await scheduler.wait(ASK_AGAIN_MS);
    }
  }

  ask(path: string, init: { method?: string; body?: string; signal?: AbortSignal } = {}): Promise<Response> {
    return this.#container.getTcpPort(PORT).fetch(`${ADDRESS}${path}`, init);
  }

  async down(): Promise<void> {
    this.#isUp = false;
    if (this.#container.running) await this.#container.destroy();
  }
}
