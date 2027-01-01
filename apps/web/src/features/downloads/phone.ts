// The films the Android app keeps. It saves them by itself, also while the app isn't open, and plays them from an
// address inside the phone. Whose they are, and what they look like, it doesn't know: that is written down here.

import type { PhoneFilm } from '@sang/bridge';
import type { NativeFilms } from '@sang/bridge/web';
import { stale, type Why } from '@sang/device-films';
import { createStore } from '@sang/kit';
import { t } from '@sang/words';
import type { Beside } from './extras.ts';
import type { FilmInfo, Keeper, KeepRules, KnownFilm, Playing, SavedFilm, ToPlay } from './keeper.ts';
import { isOpened, joined, nameFor, without } from './wire.ts';

interface Note {
  /** Null until it was opened. */
  film: KnownFilm | null;
  version: string | null;
  who: readonly string[];
  kept: boolean;
  room: string | null;
  used: number;
  /** It couldn't even be started. */
  why: Why | null;
}
const PLACE = 'sang:phone-films';

/** What Sang is asked. The same as the browser's worker asks (worker/sites.ts), with the same troubles. */
interface PhoneAsks {
  open(key: string, room: string | null): Promise<{ version: string; film: FilmInfo; url: string }>;
  address(film: { key: string; version: string; room: string | null }): Promise<string>;
  why(error: unknown): Why;
  /** What a film needs besides its file. The app knows nothing of that: extras.ts. */
  keepExtras(film: Beside, sounds: boolean): Promise<boolean>;
  dropExtras(id: string): Promise<unknown>;
}

const WHY: Partial<Record<NonNullable<PhoneFilm['why']>, Why>> = {
  'no-space': 'full',
  network: 'network',
  gone: 'gone',
  denied: 'refused',
  expired: 'refused',
};

export function phoneKeeper(phone: NativeFilms, asks: PhoneAsks, first: KeepRules): Keeper {
  const films = createStore<readonly SavedFilm[] | null>(null);
  const here = new Map<string, PhoneFilm>();
  const notes = new Map<string, Note>(readNotes());
  const playing = new Set<string>();
  /** Given a new address already. A second failure is one. */
  const renewed = new Set<string>();
  let rules = first;
  let started: Promise<void> | null = null;

  function show() {
    const names = new Set([...here.keys(), ...notes.keys()]);
    films.set([...names].flatMap((key) => savedOf(key) ?? []));
    try {
      localStorage.setItem(PLACE, JSON.stringify([...notes]));
    } catch {}
  }
  function savedOf(key: string): SavedFilm | null {
    const note = notes.get(key);
    const film = here.get(key);
    // Watched in here once, and not kept.
    if (!film && !note?.kept) return null;
    const have = (film?.ranges ?? []).flatMap(([from, to]) => (from !== undefined && to ? [[from, to] as const] : []));
    const size = film?.size ?? null;
    const { kept = false, used = 0, who = [] } = note ?? {};
    const why = film ? (film.why ? (WHY[film.why] ?? 'network') : null) : (note?.why ?? null);
    // The app stops one that was only watched when its player goes. While it plays, somebody paused it.
    const isPart = film?.state === 'paused' && !kept && !playing.has(key);
    return {
      ...{ key, version: film?.version ?? null, film: note?.film ?? null, size, have, why, kept, used, who },
      state: isPart ? 'part' : (film?.state ?? (why ? 'failed' : 'waiting')),
      ...{ speed: 0, tight: false, playing: playing.has(key) },
    };
  }
  function note(key: string, change: Partial<Note>): Note {
    const { who = [], ...rest } = change;
    const old = notes.get(key) ?? { film: null, version: null, who: [], kept: false, room: null, used: 0, why: null };
    const film = rest.film ? joined(old.film, rest.film) : old.film;
    const next = { ...old, ...rest, film, who: [...new Set([...old.who, ...who])] };
    notes.set(key, next);
    return next;
  }

  async function beside(key: string) {
    const known = notes.get(key);
    if (!known) return;
    const sounds = known.kept && here.get(key)?.state === 'done';
    if (await asks.keepExtras({ id: key, ...known }, sounds)) return;
    // The app saves films while no page is open. Until one is, the addresses of the sound tracks may have run out.
    const now = await asks.open(key, known.room).catch(() => null);
    if (now?.version !== known.version || !notes.has(key)) return;
    await asks.keepExtras({ id: key, ...note(key, { film: now.film }) }, sounds);
    show();
  }

  async function changed(film: PhoneFilm) {
    const { key, version } = film;
    here.set(key, film);
    show();
    if (film.state === 'done') void beside(key);
    if (film.state !== 'failed') return;
    const known = notes.get(key);
    if (film.why !== 'expired' || renewed.has(key) || !known) return;
    renewed.add(key);
    try {
      await save(key, version, await asks.address({ key, version, room: known.room }), known.who.at(-1) ?? '');
    } catch {
      // It stays failed. A tap on it opens the film anew.
    }
  }
  /** `who` asked for it last: the phone shows their name for it while it comes. */
  async function save(key: string, version: string, url: string, who: string) {
    const film = notes.get(key)?.film;
    const old = here.get(key);
    if (old && old.version !== version) await phone.remove({ key, version: old.version });
    const { size, mime } = isOpened(film) ? film : {};
    const title = nameFor(film, who);
    const about = { ...(size && { size }), ...(mime && { mime }) };
    const saved = await phone.save({ key, version, title, url, ...about, wifiOnly: rules.wifiOnly, whole: true });
    here.set(key, saved);
    show();
    void beside(key);
  }
  async function remove(key: string) {
    notes.delete(key);
    const film = here.get(key);
    here.delete(key);
    show();
    void asks.dropExtras(key);
    if (film) await phone.remove({ key, version: film.version });
  }
  async function tidy() {
    if (!rules.tidy) return;
    const free = [...here.keys()].flatMap((key) => savedOf(key) ?? []).filter(({ playing }) => !playing);
    const old = stale(
      free.map((film) => ({ ...film, queued: null })),
      Date.now(),
    );
    for (const { key } of old) await remove(key);
  }

  function start(): Promise<void> {
    started ??= (async () => {
      phone.onChange((film) => void changed(film));
      for (const film of (await phone.list()).films) here.set(film.key, film);
      show();
      await tidy();
      for (const film of here.values()) if (film.state === 'done') void beside(film.key);
      for (const film of here.values()) if (film.why === 'expired') await changed(film);
    })();
    return started;
  }

  return {
    films,
    start: () => void start(),
    async play({ key, version, film, url, room, who }: ToPlay): Promise<Playing | null> {
      await start();
      note(key, { film, version, room, used: Date.now(), who: [who] });
      renewed.delete(key);
      try {
        // Without a connection nobody knows where it comes from: what the app has of it plays.
        if (url) await save(key, version, url, who);
        const address = await phone.open({ key, version });
        playing.add(key);
        show();
        const leave = () => {
          if (!playing.delete(key)) return;
          note(key, { used: Date.now() });
          show();
          const now = here.get(key);
          // Half a film is of use to nobody who didn't ask for it.
          if (now && now.state !== 'done' && !notes.get(key)?.kept) void phone.pause({ key, version });
        };
        return { url: address, leave };
      } catch {
        return null;
      }
    },
    async keep({ key, film, room, who }) {
      await start();
      renewed.delete(key);
      const old = notes.get(key);
      note(key, { kept: true, why: null, used: Date.now(), who: [who], film, ...(room && { room }) });
      show();
      const now = here.get(key);
      if (now?.state === 'done') return void beside(key);
      try {
        if (now?.state === 'paused') return void (await phone.resume({ key, version: now.version }));
        const found = await asks.open(key, room ?? old?.room ?? null);
        note(key, { film: found.film, version: found.version });
        await save(key, found.version, found.url, who);
      } catch (error) {
        note(key, { why: asks.why(error) });
        show();
      }
    },
    pause(key) {
      const film = here.get(key);
      if (film) void phone.pause({ key, version: film.version });
    },
    resume(key) {
      const film = here.get(key);
      if (film) void phone.resume({ key, version: film.version });
    },
    async remove(key, who) {
      const others = (notes.get(key)?.who ?? []).filter((name) => name !== who);
      if (!others.length) return remove(key);
      const known = notes.get(key);
      if (known) notes.set(key, { ...known, film: known.film && without(known.film, who), who: others });
      show();
      // What was here for them alone goes too.
      void beside(key);
    },
    async toFile(key, name) {
      const film = here.get(key);
      if (film?.state !== 'done') return null;
      return t('“{title}” is in {folder}', {
        title: name,
        folder: await phone.toGallery({ key, version: film.version, name }),
      });
    },
    free: async () => (await phone.list()).free,
    rule(to) {
      rules = to;
      if (started) void tidy();
    },
    poke() {
      const isWanted = ({ key }: PhoneFilm) => playing.has(key) || notes.get(key)?.kept;
      for (const film of here.values())
        if (film.why === 'network' || (film.why === 'no-space' && isWanted(film))) void phone.resume(film);
    },
  };
}

function readNotes(): [string, Note][] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(PLACE) ?? '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}
