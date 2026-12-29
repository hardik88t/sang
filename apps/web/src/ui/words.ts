// How Sang says times, sizes and names, so every screen says them the same way.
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
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

/** What people want to know of a film they left: how much is still to come. */
export const left = (at: number, total: number): string => `${span(Math.max(60, total - at))} left`;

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

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** ["asha","mira","leo","sam"] -> "asha, mira and 2 others". */
export function people(names: readonly string[], show = 3): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= show) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const rest = names.length - (show - 1);
  return `${names.slice(0, show - 1).join(', ')} and ${rest} others`;
}

/** When something goes: "in 10 hours", "in 6 days". */
export function until(at: number, now: number): string {
  const h = (at - now) / 3_600_000;
  if (h < 1) return 'within the hour';
  return h < 36 ? `in ${count(Math.round(h), 'hour')}` : `in ${count(Math.round(h / 24), 'day')}`;
}

export function ago(at: number, now: number): string {
  const min = (now - at) / 60_000;
  if (min < 2) return 'just now';
  if (min < 60) return `${Math.round(min)} min ago`;
  return min < 24 * 60 ? `${count(Math.round(min / 60), 'hour')} ago` : `${count(Math.round(min / 1440), 'day')} ago`;
}

/** The same colour for the same name: a film with no picture, a face still on its way. */
export function hue(name: string): number {
  let h = 0;
  for (const c of name.trim().toLowerCase()) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return h % 360;
}

/** One line on what is going on: "41 min into Copper Moon". */
export function happening(r: RoomView): string {
  if (!r.here.length && !r.inside) return r.last ? `Last watched ${r.last}` : 'Nobody here yet';
  if (!r.film) return r.here.length ? 'Choosing what to watch' : 'Only you here';
  if (!r.film.playing) return `Paused on ${r.film.title}`;
  return r.film.at && r.film.at >= 60 ? `${span(r.film.at)} into ${r.film.title}` : `Watching ${r.film.title}`;
}
