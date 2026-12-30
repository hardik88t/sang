// How Sang says times, sizes and names, so every screen says them the same way.
import { type Countable, type Phrase, t } from '@sang/words';
import type { RoomView } from './room.tsx';

/** 6720 -> "1:52:00", 95 -> "1:35". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** 6720 -> "1 h 52 min", 95 -> "2 min", 20 -> "1 min". */
export function span(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return t('{min} min', { min });
  const h = Math.floor(min / 60);
  return min % 60 ? t('{h} h {min} min', { h, min: min % 60 }) : t('{h} h', { h });
}

/** What people want to know of a film they left: how much is still to come. */
export const left = (at: number, total: number): string => t('{time} left', { time: span(Math.max(60, total - at)) });

/** 4200000000 -> "4.2 GB". From ten on, no decimals. */
export function bytes(n: number): string {
  if (n < 1000) return `${Math.max(0, Math.round(n))} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n;
  let u = -1;
  do {
    v /= 1000;
    u += 1;
  } while (v >= 999.5 && u < units.length - 1);
  return `${v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${units[u]}`;
}

/** 3, 'video' -> "3 videos". Both words are in the dictionary, or this doesn't compile. */
export function count(n: number, one: Countable): string;
export function count(n: number, one: Phrase, many: Phrase): string;
export function count(n: number, one: Phrase, many = `${one}s` as Phrase): string {
  return `${n} ${t(n === 1 ? one : many)}`;
}

/** ["asha","mira","leo","sam"] -> "asha, mira and 2 others". */
export function people(names: readonly string[], show = 3): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= show)
    return t('{names} and {last}', { names: names.slice(0, -1).join(', '), last: names.at(-1) ?? '' });
  const rest = names.length - (show - 1);
  return t('{names} and {n} others', { names: names.slice(0, show - 1).join(', '), n: rest });
}

/** When something goes: "in 10 hours", "in 6 days". */
export function until(at: number, now: number): string {
  const h = (at - now) / 3_600_000;
  if (h < 1) return t('within the hour');
  return h < 36
    ? t('in {hours}', { hours: count(Math.round(h), 'hour') })
    : t('in {days}', { days: count(Math.round(h / 24), 'day') });
}

export function ago(at: number, now: number): string {
  const min = (now - at) / 60_000;
  if (min < 2) return t('just now');
  if (min < 60) return t('{n} min ago', { n: Math.round(min) });
  return min < 24 * 60
    ? t('{hours} ago', { hours: count(Math.round(min / 60), 'hour') })
    : t('{days} ago', { days: count(Math.round(min / 1440), 'day') });
}

/** The same colour for the same name: a film with no picture, a face still on its way. */
export function hue(name: string): number {
  let h = 0;
  for (const c of name.trim().toLowerCase()) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return h % 360;
}

/** One line on what is going on: "41 min into Copper Moon". */
export function happening(r: RoomView): string {
  if (!r.here.length && !r.inside) return r.last ? t('Last watched {title}', { title: r.last }) : t('Nobody here yet');
  if (!r.film) return r.here.length ? t('Choosing what to watch') : t('Only you here');
  if (!r.film.playing) return t('Paused on {title}', { title: r.film.title });
  return r.film.at && r.film.at >= 60
    ? t('{time} into {title}', { time: span(r.film.at), title: r.film.title })
    : t('Watching {title}', { title: r.film.title });
}
