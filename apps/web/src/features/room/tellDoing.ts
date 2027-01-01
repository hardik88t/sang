// Tells the room how the film goes on this device. It comes with the first film: see doings.ts.
import { type Readable, shallowEqual } from '@sang/kit';
import type { Doing, Doings } from '@sang/protocol';
import type { RoomClient } from '@sang/room-client';
import { positionAt } from '@sang/sync';
import { filmsHere } from '../downloads/device.ts';
import { partHere } from '../downloads/here.ts';
import type { Playback } from '../playback/playback.ts';
import { steady } from '../playback/player/player.ts';
import { createDoing } from './doing.ts';
import { reasonsOf } from './signs.ts';

const LOOK_MS = 1_000;
/** The percentage alone is said this often at most. */
const PCT_MS = 5_000;
const LAGS = 2;

/** Also why the room may wait for each of them, from what `all` of them said. Gives back how to stop. */
export function tellDoing(room: RoomClient, { player, reasons }: Playback, all: Readable<Doings>): () => void {
  const step = createDoing();
  let lags: number[] = [];
  let ahead: { by: number; lag: number } | null = null; // the room's clock, from the quickest answer there was
  let told: { doing: Doing; at: number } | null = null;

  function saved(): number | null {
    const key = player.movie.get().opened?.key;
    const film = key === undefined ? undefined : filmsHere.get()?.find((one) => one.key === key);
    return film?.state === 'done' ? 100 : partHere(film);
  }

  function look() {
    const now = steady.now();
    const { view, online } = player.room.get();
    if (!view || !online) return;
    const movie = player.movie.get();
    const { loaded, length } = player.clock.get();
    const time = player.time();
    const pct = saved();
    const own = movie.on !== 'tv' && !movie.live;
    const moves = view.playing && !view.over && !view.hold && !movie.tap && movie.stage !== 'failed';
    const front = loaded.find(([from, to]) => from <= time + 0.5 && to >= time)?.[1] ?? time;
    const doing: Doing = {
      turn: view.turn,
      ...step({
        now,
        playing: moves,
        rate: view.rate,
        loading: movie.loading || movie.stage === 'opening',
        time,
        behind: own && ahead && view.running ? positionAt(view, now + ahead.by, view.length) - time : 0,
        front: !own || movie.pausedHere || pct === 100 || (length !== null && front > length - 1) ? null : front,
        lags: lags.length < LAGS ? [] : lags,
        saving: pct !== null && pct < 100,
        pct,
        out: document.visibilityState === 'hidden' && !movie.small,
      }),
    };
    if (told) {
      const { pct: _, ...rest } = doing;
      const { pct: __, ...before } = told.doing;
      const same = shallowEqual(rest, before);
      if (same && (doing.pct === told.doing.pct || now - told.at < PCT_MS)) return;
    }
    if (room.send({ t: 'doing.mine', doing })) told = { doing, at: now };
  }

  const why = () => reasons.set(reasonsOf(all.get()));
  why();
  const every = setInterval(look, LOOK_MS);
  document.addEventListener('visibilitychange', look);
  const offs = [
    all.subscribe(why),
    room.on('pb.time', ({ a, b }) => {
      const lag = steady.now() - a;
      if (!(lag >= 0)) return;
      lags = [...lags, lag].slice(-LAGS);
      if (!ahead || lag <= ahead.lag) ahead = { by: b - (a + lag / 2), lag };
    }),
    // A new connection knows nothing of this device.
    room.status.subscribe(() => {
      told = null;
      lags = [];
      ahead = null;
    }),
  ];
  return () => {
    clearInterval(every);
    document.removeEventListener('visibilitychange', look);
    for (const off of offs) off();
  };
}
