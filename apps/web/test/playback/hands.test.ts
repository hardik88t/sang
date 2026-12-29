import { FakeTimers } from '@sang/kit';
import { beforeEach, describe, expect, it } from 'vitest';
import { barKey, barParts, barText, chapterAt, clockText, placeAt } from '../../src/features/playback/hands/bar.ts';
import {
  createGestures,
  FIT,
  keepIn,
  type Meant,
  type Stage,
  type Zoom,
} from '../../src/features/playback/hands/gestures.ts';
import { nextSpeed, whatKey } from '../../src/features/playback/hands/keys.ts';

let clock: FakeTimers;
const wait = (ms: number) => clock.advance(ms);

let stage: Stage;
let log: string[];
let g: ReturnType<typeof createGestures>;
const finger = (x: number, y = 100, id = 1) => ({ id, mouse: false, x, y });
const mouse = { id: 9, mouse: true, x: 200, y: 100 };
const tap = (x: number) => {
  g.down(finger(x));
  wait(40);
  g.up(finger(x));
};

beforeEach(() => {
  clock = new FakeTimers();
  log = [];
  stage = { left: 0, width: 400, height: 225, time: 100, length: 1_000, playing: true, zoom: FIT, fullscreen: false };
  const meant: Meant = {
    tap: () => log.push('tap'),
    click: () => log.push('click'),
    doubleClick: () => log.push('double'),
    skip: (by, total) => log.push(`skip ${by} ${total}`),
    boost: (on) => log.push(`boost ${on}`),
    scrub: (at) => log.push(at ? `scrub ${Math.round(at.to)}` : 'scrub off'),
    seek: (to) => log.push(`seek ${Math.round(to)}`),
    zoom: (z: Zoom) => {
      stage.zoom = z;
      log.push(`zoom ${z.scale.toFixed(1)}`);
    },
    pull: (y) => log.push(`pull ${y}`),
    swipe: (way, far) => log.push(`swipe ${way} ${far}`),
  };
  g = createGestures(() => stage, meant, clock);
});

describe('fingers on the film', () => {
  it('a tap in the middle shows the controls at once, at a side after a moment', () => {
    tap(200);
    expect(log).toEqual(['tap']);
    tap(30);
    expect(log).toEqual(['tap']);
    wait(300);
    expect(log).toEqual(['tap', 'tap']);
  });
  it('taps at a side skip, each 5 more, and never show the controls', () => {
    tap(30);
    wait(100);
    tap(30);
    wait(100);
    tap(30);
    wait(1_000);
    expect(log).toEqual(['skip -5 -5', 'skip -5 -10']);
    tap(390);
    wait(100);
    tap(390);
    expect(log.slice(2)).toEqual(['skip 5 5']);
  });
  it('one tap at each side skips nothing', () => {
    tap(30);
    wait(100);
    tap(390);
    wait(500);
    expect(log.filter((l) => l.startsWith('skip'))).toEqual([]);
  });
  it('holding is 2× until it’s let go, and only while the film plays', () => {
    g.down(finger(200));
    wait(500);
    g.up(finger(200));
    expect(log).toEqual(['boost true', 'boost false']);
    stage.playing = false;
    g.down(finger(200));
    wait(500);
    g.up(finger(200));
    expect(log.slice(2)).toEqual(['tap']);
  });
  it('sideways seeks once, on letting go: the width is three minutes at most', () => {
    g.down(finger(100));
    g.move(finger(200));
    g.move(finger(300));
    g.up(finger(300));
    expect(log).toEqual(['scrub 145', 'scrub 190', 'scrub off', 'seek 190']);
  });
  it('a finger the system takes away does nothing', () => {
    g.down(finger(100));
    g.move(finger(300));
    g.cancel(finger(300));
    expect(log).toEqual(['scrub 190', 'scrub off']);
    g.down(finger(200));
    wait(500);
    g.cancel(finger(200));
    expect(log.slice(2)).toEqual(['boost true', 'boost false']);
    g.down(finger(200, 20));
    g.move(finger(200, 180));
    g.cancel(finger(200, 180));
    expect(log.slice(4)).toEqual(['pull 160', 'pull 0']);
  });
  it('up and down are swipes, and the film follows a finger down', () => {
    g.down(finger(200, 50));
    g.move(finger(200, 150));
    g.up(finger(200, 150));
    expect(log).toEqual(['pull 100', 'pull 0', 'swipe down 100']);
    log = [];
    g.down(finger(200, 200));
    g.move(finger(200, 100));
    g.up(finger(200, 100));
    expect(log).toEqual(['pull 0', 'pull 0', 'swipe up 100']);
  });
  it('two fingers zoom, one then moves the picture, and nearly back is back', () => {
    g.down(finger(150));
    g.down(finger(250, 100, 2));
    g.move(finger(50));
    g.up(finger(50));
    g.up(finger(250, 100, 2));
    expect(stage.zoom.scale).toBe(2);
    expect(log.some((l) => l === 'tap' || l.startsWith('seek'))).toBe(false);
    g.down(finger(100));
    g.move(finger(390));
    g.up(finger(390));
    expect(stage.zoom).toMatchObject({ scale: 2, x: 200 });
    g.down(finger(100));
    g.down(finger(300, 100, 2));
    g.move(finger(196));
    g.up(finger(196));
    g.up(finger(300, 100, 2));
    expect(stage.zoom).toEqual(FIT);
  });
  it('in a live one there’s nothing to skip or seek', () => {
    stage.length = null;
    tap(30);
    wait(50);
    tap(30);
    g.down(finger(100));
    g.move(finger(300));
    g.up(finger(300));
    expect(log).toEqual(['tap', 'tap']);
  });
  it('keeps the picture inside its frame', () => {
    expect(keepIn({ scale: 9, x: 999, y: -999 }, stage)).toEqual({ scale: 2.5, x: 300, y: -168.75 });
  });
});

describe('a mouse on the film', () => {
  it('one click plays or pauses, two are only full screen', () => {
    g.down(mouse);
    g.up(mouse);
    wait(300);
    g.down(mouse);
    g.up(mouse);
    wait(100);
    g.down(mouse);
    g.up(mouse);
    wait(500);
    expect(log).toEqual(['click', 'double']);
  });
  it('holding is 2×, and no click after', () => {
    g.down(mouse);
    wait(500);
    g.up(mouse);
    wait(500);
    expect(log).toEqual(['boost true', 'boost false']);
  });
});

describe('keys', () => {
  const key = (k: string, more = {}) =>
    whatKey({ key: k, code: '', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...more });
  it('leaves the browser’s own keys alone', () => {
    expect(key('r', { ctrlKey: true })).toBeNull();
    expect(key('c', { metaKey: true })).toBeNull();
    expect(key('ArrowLeft', { altKey: true })).toBeNull();
  });
  it('knows the film’s', () => {
    expect(key(' ')).toEqual({ do: 'toggle' });
    expect(key('J')).toEqual({ do: 'by', secs: -10 });
    expect(key('C', { shiftKey: true })).toEqual({ do: 'chat' });
    expect(key('!', { shiftKey: true, code: 'Digit1' })).toEqual({ do: 'reaction', n: 0 });
    expect(key('5', { code: 'Digit5' })).toEqual({ do: 'part', of: 0.5 });
    expect(key('>', { shiftKey: true })).toEqual({ do: 'speed', way: 1 });
    expect(key('x')).toBeNull();
  });
  it('steps through the speeds', () => {
    expect([nextSpeed(1, 1), nextSpeed(1, -1), nextSpeed(2, 1), nextSpeed(0.25, -1)]).toEqual([1.25, 0.75, 2, 0.25]);
  });
});

describe('the seek bar', () => {
  it('says the time', () => {
    expect([clockText(65), clockText(3_723), clockText(-2)]).toEqual(['1:05', '1:02:03', '0:00']);
    expect(barText(61, 3_600, 'The end')).toBe('1 minute 1 second of 1 hour, The end');
  });
  it('knows where a finger is', () => {
    expect([
      placeAt(150, { left: 100, width: 200 }, 100),
      placeAt(0, { left: 100, width: 200 }, 100),
      placeAt(999, { left: 100, width: 200 }, 100),
    ]).toEqual([25, 0, 100]);
  });
  it('joins parts that are loaded, or saved here, and leaves out specks [Q-384]', () => {
    expect(
      barParts(
        [
          [50, 60],
          [0, 10],
          [10.1, 20],
          [80, 80.01],
        ],
        100,
      ),
    ).toEqual([
      { left: 0, width: 20 },
      { left: 50, width: 10 },
    ]);
    expect(barParts([], 100)).toEqual([]);
  });
  it('moves by keys, and knows the chapter', () => {
    expect([
      barKey('ArrowRight', 98, 100),
      barKey('Home', 50, 100),
      barKey('PageDown', 90, 100),
      barKey('a', 1, 100),
    ]).toEqual([100, 0, 30, null]);
    expect(
      chapterAt(
        [
          { at: 0, title: 'One' },
          { at: 60, title: 'Two' },
        ],
        59,
      ),
    ).toBe('One');
  });
});
