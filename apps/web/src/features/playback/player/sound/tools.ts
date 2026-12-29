// The media tools, fetched only when a film's sound tracks are asked for: they're large.
import type * as Mediabunny from 'mediabunny';

export type Media = typeof Mediabunny;
export interface MediaTools {
  media(): Promise<Media>;
  /** A decoder the browser may lack, or an encoder for one that has none. */
  codec(name: 'ac3' | 'dts' | 'aac'): Promise<void>;
}

const once = new Map<string, Promise<void>>();
const added = (name: string, add: () => Promise<void>): Promise<void> => {
  const known = once.get(name) ?? add();
  once.set(name, known);
  known.catch(() => once.delete(name));
  return known;
};

export const webTools: MediaTools = {
  media: () => import('mediabunny'),
  codec: (name) =>
    added(name, async () => {
      if (name === 'ac3') (await import('@mediabunny/ac3')).registerAc3Decoder();
      else if (name === 'dts') (await import('@mediabunny/dts')).registerDtsDecoder();
      else (await import('@mediabunny/aac-encoder')).registerAacEncoder();
    }),
};

/** Opens a film for reading: its address, or a file on this device. */
export function openMedia(m: Media, source: string | Blob) {
  return new m.Input({
    source:
      typeof source === 'string'
        ? new m.UrlSource(source, { getRetryDelay: (n) => (n < 4 ? 2 ** n : null), maxCacheSize: 16 * 1024 * 1024 })
        : new m.BlobSource(source),
    formats: m.ALL_FORMATS,
  });
}
