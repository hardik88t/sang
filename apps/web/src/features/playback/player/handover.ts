// Some phones drop half of a film's pictures inside a page: there each one costs the browser too much. The app's own
// player may show them all, and then the film goes over to it while it plays. That player first goes along unseen and
// without a sound, and takes over once it's in step. So the room doesn't wait, and nothing jumps.
import { createStore, type Timers } from '@sang/kit';
import { createEngine, type Driver, type Ms, type PlaybackClient, type Secs } from '@sang/sync';
import type { Suited } from './inside/suit.ts';
import type { PhoneScreen } from './phone.ts';
import type { Keep } from './state.ts';
import type { Opened, Screen } from './types.ts';

/** So much of the film has to be loaded in the page, since for a while it comes twice. */
const SPARE_S = 10;
/** Not in step by then: it stays where it is for now. */
const MOST_MS = 30_000;
/** A busy phone may be calmer a little later. But one that never is shouldn't load each film twice for ever. */
const MOST_TRIES = 3;
/** Further off than this it jumps, as long as nobody sees it. */
const JUMP_S = 0.2;
/** Then no more: a busy phone lands somewhere else each time. It catches up by its speed, as a player that's seen does. */
const MOST_JUMPS = 4;
/** And it's in step when it was near for this long: a player says its place once a second, and where it just landed it may
    still wait for its sound. */
const SURE_MS = 1_200;
/** Near: a busy phone's place wavers. At the moment itself it has to be nearer than players keep: it changes places with one
    that may be off to the other side. */
const NEAR_S = 0.15;
const NEAREST_S = 0.03;
/** Kept on this device: films start in the app's own player. */
const KEPT = 'pictures';

export interface HandoverParts {
  client: PlaybackClient;
  timers: Timers;
  ahead(): Secs;
  keep: Keep;
  /** The page's own player, which has the film now. */
  page: Screen;
  /** The app's, once it was asked. */
  phone(): PhoneScreen | null;
  /** How the app would play it. null: there's no app. */
  ask: ((film: Opened) => Promise<Suited>) | null;
}

/** It gets near by a few jumps, and the rest of the way without. Standing still a jump is all there is, and nobody sees it. */
function landing(screen: PhoneScreen): Driver {
  const { limits: usual } = screen;
  const limits = { ...usual, jump: JUMP_S, still: NEAREST_S, nudge: { ...usual.nudge, from: NEAREST_S } };
  let jumps = 0;
  const seek = (to: Secs) => {
    jumps += 1;
    if (jumps === MOST_JUMPS) limits.jump = usual.jump;
    screen.seek(to);
  };
  return { ...screen, limits, seek };
}

export function createHandover({ client, timers, ahead, keep, page, phone, ask }: HandoverParts) {
  // It follows the room like any player. Only the room doesn't hear of it yet.
  const along = createEngine({ client: { ...client, online: () => true, tell: () => true }, timers, ahead });
  const costly = createStore(ask !== null && keep.get(KEPT) === 'app');
  let next: { screen: PhoneScreen; take(): void } | null = null;
  let turns = 0;
  let trying = false;
  let tried: Opened | null = null;
  let tries = 0; // with that film
  let since: Ms | null = null; // near since then
  let stopTimer: (() => void) | null = null;

  function stop() {
    turns += 1;
    stopTimer?.();
    if (next) along.use(null);
    next = stopTimer = since = null;
    trying = false;
  }
  function giveUp() {
    stop();
    phone()?.clear();
  }
  function never() {
    tries = MOST_TRIES;
    giveUp();
  }

  return {
    /** The page couldn't keep up with a film here: they start in the app's own player. */
    costly,
    /** Call each time the page is found to drop too many pictures. false: not now, or it was tried often enough. `took`: the
        app's player has it from here on, and is seen and heard. */
    start(film: Opened, turn: number, took: (how: Suited, screen: PhoneScreen) => void): boolean {
      if (!ask || trying || film.file) return false;
      if (film !== tried) tries = 0;
      tried = film;
      if (tries === MOST_TRIES || !page.read().loadedAt(client.position() + SPARE_S)) return false;
      trying = true;
      tries += 1;
      const me = turns;
      ask(film).then(
        (how) => {
          if (me !== turns) return;
          const screen = phone();
          if (!screen || !how.app) return never();
          screen.load({ url: film.url, mime: film.mime, look: how.app, at: client.position() }, false);
          next = {
            screen,
            take() {
              keep.set(KEPT, 'app');
              costly.set(true);
              screen.show();
              took(how, screen);
            },
          };
          stopTimer = timers.after(MOST_MS, giveUp);
          along.use(landing(screen), turn);
        },
        () => me === turns && never(),
      );
      return true;
    },
    /** Call now and then, and when either of them changed. */
    look() {
      const room = client.view();
      if (!next || !room) return;
      const { ready, seeking, paused } = next.screen.read();
      const off = Math.abs(along.time() - client.position());
      const near = ready && !seeking && paused !== room.running && off <= NEAR_S;
      since = near ? (since ?? timers.now()) : null;
      if (since === null || timers.now() - since < SURE_MS || off > NEAREST_S) return;
      if (page.read().paused === room.running) return; // paused on this device only
      const { take } = next;
      stop();
      take();
    },
    /** The app's player gave up. true: nobody saw it yet, and the page goes on. */
    broke(): boolean {
      const unseen = next !== null;
      if (unseen) never();
      return unseen;
    },
    /** Another film, or another screen for this one. */
    stop,
  };
}
export type Handover = ReturnType<typeof createHandover>;
