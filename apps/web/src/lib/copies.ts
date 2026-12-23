// Copies of films in Sang's own storage (worker/src/copies.js), and saving a
// film out of Sang as a file of its own.
import { formatClock, type FilmCopy } from '@sang/core';
import { getPreparedFilm } from './prepare';
import type { SavedFilmEntry } from './saver';

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** How a film's copy is doing, in a few words. */
export function copySaid(copy?: FilmCopy): string {
  if (!copy) return 'Save a copy';
  if (copy.state === 'copying') return `Copying · ${copy.pct}%`;
  if (copy.state === 'converting') return `Converting · ${copy.pct}%`;
  if (copy.state === 'part') return `Up to ${formatClock(copy.until || 0)}`;
  if (copy.state === 'failed') return 'Try again';
  return copy.expires ? `Kept until ${day(copy.expires)}` : 'Kept';
}

export const isMaking = (copy?: FilmCopy) => copy?.state === 'copying' || copy?.state === 'converting';

function click(href: string, name?: string) {
  const a = document.createElement('a');
  a.href = href;
  if (name) a.download = name;
  a.click();
}

const fileName = (title: string, type?: string) =>
  `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Film'}.${type?.includes('webm') ? 'webm' : type?.includes('matroska') ? 'mkv' : 'mp4'}`;

/** Sang's copy as a file on this device: the browser downloads it. */
export function saveCopyAsFile(copy: FilmCopy): void {
  if (copy.src) click(`${copy.src}?save=1`);
}

/**
 * A film already saved in Sang, as a file on this device, without the internet.
 * The service worker reads the pieces out as one download (sw.js /save-film). It
 * would be stopped after a while of nothing asked, so it's asked now and then.
 */
export async function saveFilmAsFile(film: SavedFilmEntry): Promise<void> {
  const name = fileName(film.title, film.type);
  if (film.source === 'opfs') {
    const file = await getPreparedFilm(film.path);
    if (!file) throw new Error('That film isn’t here any more');
    const url = URL.createObjectURL(file);
    click(url, name);
    window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
    return;
  }
  const sw = navigator.serviceWorker?.controller;
  if (!sw) throw new Error('Reload Sang once, then try again');
  const id = Math.random().toString(36).slice(2);
  await new Promise<void>((ok, fail) => {
    const news = new BroadcastChannel('sang-save-film');
    const frame = document.createElement('iframe');
    const ping = window.setInterval(() => sw.postMessage({ saving: id }), 10_000);
    const early = window.setTimeout(() => done('That didn’t start. Try again'), 15_000);
    function done(error?: string) {
      window.clearInterval(ping);
      window.clearTimeout(early);
      news.close();
      window.setTimeout(() => frame.remove(), 5_000);
      if (error) fail(new Error(error));
    }
    news.onmessage = (e: MessageEvent<{ id: string; state: 'started' | 'done' | 'failed' }>) => {
      if (e.data.id !== id) return;
      if (e.data.state === 'started') { window.clearTimeout(early); ok(); }
      else done(e.data.state === 'failed' ? 'That film isn’t all here' : undefined);
    };
    frame.hidden = true;
    frame.src = `/save-film?${new URLSearchParams({ id, key: film.path, name })}`;
    document.body.append(frame);
  });
}
