// Bytes for the player, by way of the service worker: also those that are only just coming.
import type { Shelf } from '@sang/device-films';
import { type KnownFilm, mimeOf, type ReadAnswer, type ReadAsk, type ReadMore } from '../wire.ts';

/** Shorter than the service worker's patience: it goes to the film's site itself when nothing is heard any more. */
const BEAT_MS = 1500;

export function serve(shelf: Shelf<KnownFilm> | null, { key, version, from, to }: ReadAsk['read'], port: MessagePort) {
  const say = (answer: ReadAnswer) => port.postMessage(answer);
  const row = shelf?.films.find((film) => film.key === key && film.version === version);
  if (!shelf || !row || row.size === null) return say({ no: true });
  say({ size: row.size, mime: mimeOf(row.film) });

  const stop = new AbortController();
  let more: () => void = () => {};
  port.onmessage = ({ data }: MessageEvent<ReadMore>) => {
    if (data === 'stop') stop.abort();
    more();
  };
  const beat = setInterval(() => say('wait'), BEAT_MS);
  const sink = {
    give(bytes: Uint8Array) {
      const asked = new Promise<void>((resolve) => {
        more = resolve;
      });
      port.postMessage(bytes, [bytes.buffer as ArrayBuffer]);
      return asked;
    },
    pass: (at: number) => say({ pass: at }),
  };
  void shelf
    .read({ key, version }, from, to, sink, stop.signal)
    .catch(() => {})
    .then(() => {
      clearInterval(beat);
      say('end');
    });
}
