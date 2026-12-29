// The media tools, fetched only when a film's sound tracks are asked for: they're large.
import type * as Mediabunny from 'mediabunny';
import { fetched } from '@/ui';
import { readFile } from '../pieces/blocks.ts';

export type Media = typeof Mediabunny;
/** Each throws `Unfetched` when it can't be had just now. */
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
  media: () => fetched(() => import('mediabunny')),
  codec: (name) =>
    added(name, async () => {
      if (name === 'ac3') (await fetched(() => import('@mediabunny/ac3'))).registerAc3Decoder();
      else if (name === 'dts') (await fetched(() => import('@mediabunny/dts'))).registerDtsDecoder();
      else (await fetched(() => import('@mediabunny/aac-encoder'))).registerAacEncoder();
    }),
};

/** Where a film's file is read from: its address, or the file itself when it's on this device. */
export type FileSource = string | Blob;

/** Opens a film for reading. `elsewhere`: the player went to another place, so what is still on its way isn't needed. */
export function openMedia(m: Media, source: FileSource) {
  if (typeof source !== 'string')
    return { input: new m.Input({ source: new m.BlobSource(source), formats: m.ALL_FORMATS }), elsewhere: () => {} };
  const file = readFile(source);
  const input = new m.Input({
    source: new m.CustomSource({
      getSize: file.size,
      read: file.read,
      dispose: file.leave,
      maxCacheSize: 1024 * 1024, // the file's own reader keeps what was fetched
      handleUnhandledError: () => {}, // said to whoever reads that part next
    }),
    formats: m.ALL_FORMATS,
  });
  return { input, elsewhere: file.elsewhere };
}
