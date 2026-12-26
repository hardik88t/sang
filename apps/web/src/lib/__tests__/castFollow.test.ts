import { describe, expect, it } from 'vitest';
import { castSource, castType } from '../cast';
import { createCastFollower, type RoomNow, type TvNews, type TvNow } from '../castFollow';

// A TV that obeys late: a jump leaves it loading for `slow` ms, and play and pause take 300 ms.
function tvOf({ slow = 1200, rates = true } = {}) {
  let t = 0;
  let playing = false;
  let busyTill = 0;
  let rate = 1;
  const later: Array<{ at: number; fn: () => void }> = [];
  const tv = {
    seeks: 0, orders: [] as string[], stuck: false, idle: null as string | null,
    press: (on: boolean) => { playing = on; },
    set: (to: number) => { t = to; },
    step(ms: number, now: number) {
      for (const x of later.splice(0)) { if (x.at <= now) x.fn(); else later.push(x); }
      if (playing && !tv.stuck && now >= busyTill) t += (ms / 1000) * rate;
    },
    now: (now: number): TvNow => ({ state: tv.idle ? 'IDLE' : tv.stuck || now < busyTill ? 'BUFFERING' : playing ? 'PLAYING' : 'PAUSED', time: t, duration: 3600, rate, idleReason: tv.idle }),
    obey(o: { do: string; to?: number; rate?: number }, now: number) {
      tv.orders.push(o.do);
      if (o.do === 'seek') { tv.seeks++; t = o.to!; busyTill = now + slow; }
      if (o.do === 'play') later.push({ at: now + 300, fn: () => { playing = true; } });
      if (o.do === 'pause') later.push({ at: now + 300, fn: () => { playing = false; } });
      if (o.do === 'rate' && rates) rate = o.rate!;
    },
  };
  return tv;
}

function together(tv: ReturnType<typeof tvOf>, room: RoomNow) {
  const follow = createCastFollower();
  const news: TvNews[] = [];
  let now = 1_000_000;
  return {
    news,
    run(secs: number) {
      for (let i = 0; i < secs * 10; i++) {
        now += 100;
        if (room.running) room.pos += 0.1 * room.rate;
        tv.step(100, now);
        if (i % 5) continue;
        const out = follow(room, tv.now(now), now);
        out.orders.forEach((o) => tv.obey(o, now));
        if (Object.keys(out.news).length) news.push(out.news);
      }
      return tv.now(now).time - room.pos;
    },
  };
}
const playing = (pos = 0): RoomNow => ({ running: true, playing: true, pos, rate: 1 });

describe('a TV follows the room', () => {
  it('starts, says it is ready once, and stays without a jump', () => {
    const tv = tvOf();
    const x = together(tv, playing());
    expect(Math.abs(x.run(60))).toBeLessThan(1.5);
    expect(x.news).toEqual([{ loading: false }]);
    expect(tv.seeks).toBe(0);
  });

  it('goes where the room goes, and learns how late the TV is', () => {
    const tv = tvOf({ slow: 2500 });
    const room = playing();
    const x = together(tv, room);
    x.run(5);
    room.pos = 900;
    expect(Math.abs(x.run(30))).toBeLessThan(1.5);
    const before = tv.seeks;
    room.pos = 1800;
    expect(Math.abs(x.run(30))).toBeLessThan(1.5);
    expect(tv.seeks - before).toBe(1);           // right the first time now
    expect(x.news.filter((n) => 'pressed' in n)).toEqual([]);
  });

  it('pauses and plays with the room, on the same second', () => {
    const tv = tvOf();
    const room = playing(50);
    tv.set(50);
    const x = together(tv, room);
    x.run(5);
    room.running = room.playing = false;
    x.run(3);
    expect(tv.now(0).state).not.toBe('PLAYING');
    expect(Math.abs(x.run(5))).toBeLessThan(1.5);
    room.running = room.playing = true;
    expect(Math.abs(x.run(10))).toBeLessThan(1.5);
    expect(x.news).toEqual([{ loading: false }]);
  });

  it('has the room wait when it runs out of film, not for its own jump', () => {
    const tv = tvOf({ slow: 3000 });
    const room = playing();
    const x = together(tv, room);
    x.run(5);
    room.pos = 500;
    x.run(20);
    expect(x.news).toEqual([{ loading: false }]);
    tv.stuck = true;
    x.run(3);
    expect(x.news.at(-1)).toEqual({ loading: true });
    room.running = false;
    x.run(5);
    tv.orders.length = 0;
    tv.stuck = false;
    x.run(0.6);
    expect(x.news.at(-1)).toEqual({ loading: false });
    room.running = true;
    x.run(5);
    expect(tv.orders).not.toContain('pause');
  });

  it('passes on the TV’s own remote', () => {
    const tv = tvOf();
    const room = playing();
    const x = together(tv, room);
    x.run(10);
    tv.press(false);
    x.run(0.5);
    expect(x.news.at(-1)).toEqual({ pressed: 'pause' });
    room.running = room.playing = false;
    x.run(10);
    tv.press(true);
    x.run(0.5);
    expect(x.news.at(-1)).toEqual({ pressed: 'play' });
  });

  it('takes the room’s speed, and stops asking a TV that can’t', () => {
    const fast = tvOf();
    const room = { ...playing(), rate: 1.5 };
    expect(Math.abs(together(fast, room).run(60))).toBeLessThan(1.5);
    expect(fast.seeks).toBeLessThan(3);
    const slow = tvOf({ rates: false });
    together(slow, { ...playing(), rate: 1.5 }).run(60);
    expect(slow.orders.filter((o) => o === 'rate')).toHaveLength(3);
  });

  it('says once that the film ended, was stopped or can’t play', () => {
    for (const [idle, over] of [['FINISHED', 'ended'], ['CANCELLED', 'stopped'], ['ERROR', 'failed']] as const) {
      const tv = tvOf();
      const x = together(tv, playing());
      x.run(5);
      tv.idle = idle;
      x.run(5);
      expect(x.news.slice(1)).toEqual([{ over }]);
    }
  });
});

describe('what a TV can be given', () => {
  it('asks Sang for a link to what only Sang can open', () => {
    const drive = 'https://www.googleapis.com/drive/v3/files/abcdefghijklmnopqrstuv?alt=media&key=k';
    expect(castSource({ kind: 'drive', src: drive }, 'drive:x')).toEqual({ ask: drive });
    expect(castSource({ kind: 'direct', src: '/copies/a/b/film.mp4' }, 'url:x')).toEqual({ ask: '/copies/a/b/film.mp4' });
    expect(castSource({ kind: 'direct', src: '/api/zip/a/1/x.mp4' }, 'url:x')).toEqual({ ask: '/api/zip/a/1/x.mp4' });
  });
  it('gives a plain link as it is', () => {
    expect(castSource({ kind: 'direct', src: 'https://films.example/a.mp4' }, 'url:x')).toEqual({ url: 'https://films.example/a.mp4', type: 'video/mp4' });
    expect(castSource({ kind: 'hls', src: 'https://films.example/a.m3u8' }, 'url:x')).toEqual({ url: 'https://films.example/a.m3u8', type: 'application/x-mpegurl' });
  });
  it('says why YouTube and a shared file can’t go', () => {
    expect(castSource({ kind: 'youtube', videoId: 'x' }, 'yt:x')).toHaveProperty('no');
    expect(castSource({ kind: 'p2p' }, 'p2p:x')).toHaveProperty('no');
    expect(castSource({ kind: 'direct', src: 'http://films.example/a.mp4' }, 'url:x')).toHaveProperty('no');
  });
  it('has an MKV tried as an MP4', () => {
    expect(castType('video/x-matroska')).toBe('video/mp4');
    expect(castType('video/webm')).toBe('video/webm');
  });
});
