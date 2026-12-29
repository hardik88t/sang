// What fingers and a mouse do on the film. It's told where they are and says what
// was meant; it draws nothing and touches no page, so tests can play it.
//
// Fingers: a tap shows or hides the controls, two taps at a side skip 5 seconds
// and each further tap 5 more, holding plays at 2×, sideways seeks, up is full
// screen, down leaves it or makes the film small, two fingers zoom.
// Mouse: a click plays or pauses, two are full screen, holding plays at 2×.
import type { Timers } from '@sang/kit';
import type { Ms, Secs } from '@sang/sync';
import { namedTimers } from '../player/named.ts';

export interface Zoom {
  scale: number;
  x: number;
  y: number;
}
export const FIT: Zoom = { scale: 1, x: 0, y: 0 };

export interface Stage {
  /** The player on the page. */
  left: number;
  width: number;
  height: number;
  time: Secs;
  /** null: there's no jumping in this one. */
  length: Secs | null;
  playing: boolean;
  zoom: Zoom;
  fullscreen: boolean;
}

export interface Meant {
  /** A single tap: show the controls, or hide them. */
  tap(): void;
  click(): void;
  doubleClick(): void;
  /** Skip so many seconds. `total`: with the taps just before. */
  skip(by: Secs, total: Secs): void;
  boost(on: boolean): void;
  /** Where letting go would jump to, `by` from where it began. null: no longer. */
  scrub(at: { to: Secs; by: Secs } | null): void;
  seek(to: Secs): void;
  zoom(to: Zoom): void;
  /** The film follows the finger down. 0: let go. */
  pull(y: number): void;
  swipe(way: 'up' | 'down', far: number): void;
}

export interface Point {
  id: number;
  mouse: boolean;
  x: number;
  y: number;
}

export const HOLD_MS = 420;
const SIDE = 0.38;
const SKIP_S = 5;
/** A second tap comes within this. */
const AGAIN_MS = 380;
/** A tap at a side waits this long for a second one. */
const WAIT_MS = 220;
const MOVED_PX = 16;
/** Across the whole width: the film, or this much of a long one. */
const SCRUB_S = 180;
const ZOOM_MAX = 2.5;
const FITS = 1.08;
const PULL_MAX = 220;
export const SWIPE_PX = 55;

const clamp = (n: number, from: number, to: number) => Math.max(from, Math.min(to, n));

/** The picture can't be moved further than its own edge. */
export function keepIn({ scale, x, y }: Zoom, { width, height }: Pick<Stage, 'width' | 'height'>): Zoom {
  const s = clamp(scale, 1, ZOOM_MAX);
  const w = ((s - 1) * width) / 2;
  const h = ((s - 1) * height) / 2;
  return { scale: s, x: clamp(x, -w, w), y: clamp(y, -h, h) };
}

type Kind = 'maybe' | 'hold' | 'pinch' | 'pan' | 'scrub' | 'swipe' | 'done';

export function createGestures(stage: () => Stage, meant: Meant, real: Timers) {
  const fingers = new Map<number, Point>();
  let kind: Kind | null = null;
  let from = { x: 0, y: 0, time: 0, zoom: FIT, apart: 1 };
  let to: Secs = 0;
  let taps: { side: -1 | 1; at: Ms; skipped: Secs } | null = null;
  let mouseDown = false;
  let boosting = false;
  const timers = namedTimers<'hold' | 'tap' | 'click'>(real);

  const boost = (on: boolean) => {
    if (boosting !== on) {
      boosting = on;
      meant.boost(on);
    }
  };
  const middle = () => {
    const [a, b] = [...fingers.values()];
    if (!a) return { x: 0, y: 0, apart: 1 };
    if (!b) return { x: a.x, y: a.y, apart: 1 };
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const begin = (as: Kind) => {
    const s = stage();
    kind = as;
    from = { ...middle(), time: s.time, zoom: s.zoom };
  };
  /** Whatever was being drawn is over. */
  const undraw = () => {
    if (kind === 'scrub') meant.scrub(null);
    if (kind === 'swipe') meant.pull(0);
    boost(false);
  };

  function tapped(x: number) {
    const s = stage();
    const at = (x - s.left) / Math.max(1, s.width);
    const side = at < SIDE ? -1 : at > 1 - SIDE ? 1 : null;
    if (!side || s.length === null) {
      taps = null;
      meant.tap();
      return;
    }
    if (taps?.side === side && real.now() - taps.at < AGAIN_MS + (taps.skipped ? 300 : 0)) {
      timers.stop('tap');
      taps = { side, at: real.now(), skipped: taps.skipped + SKIP_S };
      meant.skip(side * SKIP_S, side * taps.skipped);
      return;
    }
    taps = { side, at: real.now(), skipped: 0 };
    timers.start('tap', WAIT_MS, () => meant.tap());
  }

  return {
    down(p: Point) {
      if (p.mouse) {
        mouseDown = true;
        timers.start('hold', HOLD_MS, () => {
          if (mouseDown && stage().playing) boost(true);
        });
        return;
      }
      fingers.set(p.id, p);
      timers.stop('hold');
      if (fingers.size > 2) {
        undraw();
        kind = 'done';
        return;
      }
      if (fingers.size === 2) {
        undraw();
        begin('pinch');
        return;
      }
      begin('maybe');
      timers.start('hold', HOLD_MS, () => {
        if (kind === 'maybe' && stage().playing) {
          kind = 'hold';
          boost(true);
        }
      });
    },

    move(p: Point) {
      if (p.mouse || !fingers.has(p.id) || !kind) return;
      fingers.set(p.id, p);
      const s = stage();
      const at = middle();
      const dx = at.x - from.x;
      const dy = at.y - from.y;
      if (kind === 'pinch') {
        meant.zoom(
          keepIn({ scale: from.zoom.scale * (at.apart / from.apart), x: from.zoom.x + dx, y: from.zoom.y + dy }, s),
        );
        return;
      }
      if (kind === 'maybe' && Math.hypot(dx, dy) > MOVED_PX) {
        timers.stop('hold');
        taps = null;
        kind =
          from.zoom.scale > 1.05
            ? 'pan'
            : Math.abs(dx) <= Math.abs(dy)
              ? 'swipe'
              : s.length === null
                ? 'done'
                : 'scrub';
      }
      if (kind === 'pan') meant.zoom(keepIn({ ...from.zoom, x: from.zoom.x + dx, y: from.zoom.y + dy }, s));
      else if (kind === 'swipe' && !s.fullscreen) meant.pull(clamp(dy, 0, PULL_MAX));
      else if (kind === 'scrub' && s.length !== null) {
        to = clamp(from.time + (dx / Math.max(1, s.width)) * Math.min(s.length, SCRUB_S), 0, s.length);
        meant.scrub({ to, by: to - from.time });
      }
    },

    up(p: Point) {
      if (p.mouse) {
        if (!mouseDown) return;
        mouseDown = false;
        timers.stop('hold');
        if (boosting) {
          boost(false);
          return;
        }
        // Two clicks are only full screen: the first waits to see whether a second comes.
        if (timers.runs('click')) {
          timers.stop('click');
          meant.doubleClick();
          return;
        }
        timers.start('click', WAIT_MS, () => meant.click());
        return;
      }
      if (!fingers.has(p.id)) return;
      const dy = p.y - from.y;
      fingers.delete(p.id);
      timers.stop('hold');
      if (kind === 'pinch') {
        if (stage().zoom.scale <= FITS) meant.zoom(FIT);
        kind = 'done'; // the other finger does nothing until it lifts too
      }
      if (fingers.size) return;
      const was = kind;
      undraw();
      kind = null;
      if (was === 'scrub') meant.seek(to);
      else if (was === 'swipe' && Math.abs(dy) > SWIPE_PX) meant.swipe(dy < 0 ? 'up' : 'down', Math.abs(dy));
      else if (was === 'maybe') tapped(p.x);
    },

    /** The system took the finger away (a call, its own gesture): nothing was meant. */
    cancel(p: Pick<Point, 'id' | 'mouse'>) {
      if (p.mouse) mouseDown = false;
      else if (!fingers.delete(p.id)) return;
      timers.stop('hold');
      undraw();
      kind = fingers.size ? 'done' : null;
    },
    stop() {
      timers.stopAll();
      undraw();
      fingers.clear();
      kind = null;
      mouseDown = false;
    },
  };
}
export type Gestures = ReturnType<typeof createGestures>;

/** What has its own touches: a press that begins there is never the film's. */
const OWN = 'button, input, a, select, textarea, [data-own-touch]';

/** Gives a part of the page these gestures. Gives back how to take them away. */
/** The click this touch ends in goes nowhere, whatever has come under the finger by then. */
function noClick() {
  const over = new AbortController();
  const how = { capture: true, signal: over.signal };
  const drop = (e: MouseEvent) => {
    over.abort();
    if (!e.detail) return; // a key's
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('click', drop, how);
  window.addEventListener('pointerdown', () => over.abort(), how);
}

/** `taken`: asked as a finger comes down. This touch is for something else than the film. */
export function bindGestures(el: HTMLElement, g: Gestures, taken: () => boolean): () => void {
  const point = (e: PointerEvent): Point => ({
    id: e.pointerId,
    mouse: e.pointerType === 'mouse',
    x: e.clientX,
    y: e.clientY,
  });
  const on: Array<[keyof HTMLElementEventMap, (e: PointerEvent) => void]> = [
    [
      'pointerdown',
      (e) => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || (e.target as Element).closest(OWN)) return;
        if (taken()) return noClick();
        // Letting go outside the player counts too.
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* it's already up */
        }
        g.down(point(e));
      },
    ],
    ['pointermove', (e) => g.move(point(e))],
    ['pointerup', (e) => g.up(point(e))],
    ['pointercancel', (e) => g.cancel(point(e))],
  ];
  for (const [name, fn] of on) el.addEventListener(name, fn as EventListener);
  return () => {
    for (const [name, fn] of on) el.removeEventListener(name, fn as EventListener);
    g.stop();
  };
}
