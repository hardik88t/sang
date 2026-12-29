import { describe, expect, it } from 'vitest';
import { total } from '../src/index.ts';
import { MB, Player, World } from './world.ts';

const SIZE = 60 * MB;

describe('the whole film', () => {
  it('comes in one request, however slowly it plays [Q-385]', async () => {
    const world = new World(SIZE);
    const loader = world.loader();
    loader.start('whole');
    // It reads its first two MB and then sits there.
    const player = new Player(loader, 0, SIZE, 2 * MB);
    await world.pass(10_000, () => loader.done);
    expect(loader.done).toBe(true);
    expect(world.asked).toHaveLength(1);
    expect(world.wrong(loader.known.have)).toBeNull();
    expect(world.whole.size).toBe(8);
    player.want(SIZE);
    await world.pass(1000, () => player.ended);
    expect(player).toMatchObject({ at: SIZE, wrong: null, passed: null });
  });

  it('goes on after a jump, and then fills in what was skipped [Q-387]', async () => {
    const world = new World(SIZE);
    const loader = world.loader();
    loader.start('whole');
    new Player(loader, 0, SIZE, 2 * MB);
    await world.pass(500);
    const jumped = new Player(loader, 30 * MB, SIZE, 2 * MB);
    await world.pass(300, () => jumped.at > jumped.from);
    // One way there and back, and it plays.
    expect(jumped.at).toBeGreaterThan(jumped.from);
    await world.pass(20_000, () => loader.done);
    expect(world.asked.map(({ from }) => from / MB)).toEqual([0, 30, expect.any(Number)]);
    expect(world.asked[2]?.from).toBeLessThan(10 * MB);
    // Nothing came twice.
    expect(world.asked.reduce((sum, { sent }) => sum + sent, 0)).toBeLessThan(SIZE * 1.02);
    expect(world.wrong(loader.known.have)).toBeNull();
  });

  it('is played from its start while its index is at the end', async () => {
    const world = new World(SIZE);
    const loader = world.loader();
    loader.start('whole');
    const head = new Player(loader, 0, SIZE, 256 * 1024);
    await world.pass(1000, () => head.at > 0);
    head.stop();
    const index = new Player(loader, SIZE - 2 * MB, SIZE);
    await world.pass(2000, () => index.ended);
    await world.pass(20_000, () => loader.done);
    // Back to the start after it, not to what lies before the index.
    expect(world.asked[2]?.from).toBeLessThan(8 * MB);
    expect(world.asked).toHaveLength(3);
  });

  it('serves two places at once with two requests, not with one that jumps', async () => {
    const world = new World(SIZE);
    const loader = world.loader();
    loader.start('whole');
    const [picture, sound] = [new Player(loader, 0, 10 * MB), new Player(loader, 40 * MB, 50 * MB)];
    await world.pass(10_000, () => picture.ended && sound.ended);
    expect([picture.at, sound.at]).toEqual([10 * MB, 50 * MB]);
    expect(world.asked.length).toBeLessThan(4);
  });

  it('carries on where it was after a restart', async () => {
    const world = new World(SIZE);
    const first = world.loader();
    first.start('whole');
    await world.pass(3000);
    first.close();
    const { have } = first.known;
    expect(total(have)).toBeGreaterThan(10 * MB);
    const again = world.loader(first.known);
    again.start('whole');
    await world.pass(10_000, () => again.done);
    expect(world.asked[1]?.from).toBe(total(have));
    expect(world.wrong(again.known.have)).toBeNull();
  });

  it('only a little ahead of the player when it’s paused, and still in long requests', async () => {
    const world = new World(200 * MB);
    const loader = world.loader();
    loader.start('ahead');
    const player = new Player(loader, 0, 200 * MB, 2 * MB);
    await world.pass(20_000);
    expect(total(loader.known.have) / MB).toBeLessThan(68);
    for (let i = 0; i < 49; i++) {
      player.want(2 * MB);
      await world.pass(500);
    }
    expect(player.at).toBeGreaterThan(99 * MB);
    expect(world.asked.length).toBeLessThan(5);
  });
});

describe('a connection', () => {
  it('that goes silent is let go of and asked again, sooner while the player waits [Q-388] [Q-445]', async () => {
    for (const [waits, within] of [
      [true, 8000],
      [false, 17_000],
    ] as const) {
      const world = new World(SIZE);
      world.fault = (_asked, n) => (n === 1 ? { stops: 5 * MB } : undefined);
      const loader = world.loader();
      loader.start('whole');
      const player = new Player(loader, 0, SIZE, waits ? SIZE : MB);
      await world.pass(600 + within, () => world.asked.length > 1);
      expect(world.asked[1]?.from).toBe(5 * MB);
      expect(player.passed).toBeNull();
      await world.pass(10_000, () => loader.done);
      expect(loader.done).toBe(true);
    }
  });

  it('that said yes may take a while over its first byte, as one that unpacks the film up to there does', async () => {
    const world = new World(SIZE);
    world.fault = () => ({ seeks: 12_000 });
    const loader = world.loader();
    loader.start('whole');
    const player = new Player(loader, 20 * MB, 21 * MB);
    await world.pass(13_000, () => player.ended);
    expect(player).toMatchObject({ ended: true, passed: null });
    expect(world.asked).toHaveLength(1);
  });

  it('that never answers, or drips, is let go of too', async () => {
    const world = new World(SIZE);
    world.fault = (_asked, n) => (n === 1 ? 'silent' : undefined);
    const loader = world.loader();
    loader.start('whole');
    const player = new Player(loader, 0, MB);
    await world.pass(8000, () => player.ended);
    expect(player).toMatchObject({ ended: true, passed: null });

    const slow = new World(SIZE);
    slow.chunk = 100;
    slow.speed = 100;
    const drips = slow.loader();
    drips.start('whole');
    new Player(drips, 0, MB);
    await slow.pass(7500);
    expect(slow.asked).toHaveLength(2);
  });

  it('that drops is asked again from where it was, less and less often, and at once when it may be back', async () => {
    const world = new World(SIZE);
    let down = false;
    world.fault = (_asked, n) => (n === 1 ? { breaks: 3 * MB } : down ? 'no-answer' : undefined);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(200);
    down = true;
    await world.pass(60_000);
    expect(loader.why).toBe('network');
    expect(world.asked.length).toBeGreaterThan(5);
    expect(world.asked.length).toBeLessThan(14);
    down = false;
    loader.poke();
    await world.pass(200, () => loader.why === null);
    expect(loader.why).toBeNull();
    expect(world.asked.at(-1)?.from).toBe(3 * MB);
    await world.pass(10_000, () => loader.done);
    expect(world.wrong(loader.known.have)).toBeNull();
  });

  it('that stays away is told to a waiting player after a minute', async () => {
    const world = new World(SIZE);
    world.fault = () => 'no-answer';
    const loader = world.loader();
    loader.start('whole');
    const player = new Player(loader, 0, SIZE);
    await world.pass(59_000);
    expect(player.passed).toBeNull();
    await world.pass(2000);
    expect(player.passed).toBe(0);
  });
});

describe('a site', () => {
  it('whose address ran out gives another one, and it goes on from there', async () => {
    const world = new World(SIZE);
    world.addresses = ['old', 'new'];
    world.fault = ({ url }, n) => (n === 1 ? { breaks: 3 * MB } : url === 'old' ? { status: 410 } : undefined);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(12_000, () => loader.done);
    expect(world.asked.map(({ url, from }) => [url, from / MB])).toEqual([
      ['old', 0],
      ['old', 3],
      ['new', 3],
    ]);
    expect(loader.done).toBe(true);
  });

  it('that Sang takes over from with a copy of its own gives nothing up, though the copy has another tag', async () => {
    const world = new World(SIZE);
    world.addresses = ['https://films.test/a', '/media/token'];
    world.fault = ({ url }, n) => {
      world.etag = url.startsWith('/media') ? '"sang"' : '"one"';
      return n === 1 ? { breaks: 3 * MB } : url.startsWith('/media') ? undefined : { status: 410 };
    };
    const loader = world.loader();
    loader.start('whole');
    await world.pass(60_000, () => loader.done);
    expect(loader.done).toBe(true);
    expect(world.asked.at(-1)).toMatchObject({ url: '/media/token', from: 3 * MB });
    expect(loader.known).toMatchObject({ etag: '"sang"', site: '' });
  });

  it('that says no is not asked again, until someone does', async () => {
    const world = new World(SIZE);
    let status = 403;
    world.fault = () => (status ? { status } : undefined);
    const loader = world.loader();
    loader.start('whole');
    const player = new Player(loader, 0, SIZE);
    await world.pass(120_000);
    expect(world.asked).toHaveLength(1);
    expect(loader.why).toBe('refused');
    // The player asks the site itself, and hears what's wrong.
    expect(player.passed).toBe(0);
    status = 0;
    loader.poke();
    await world.pass(10_000, () => loader.done);
    expect(loader.done).toBe(true);
  });

  it('that said no to a try from before someone asked again is asked once more', async () => {
    const world = new World(SIZE);
    world.fault = (_asked, n) => (n === 1 ? { status: 403 } : undefined);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(1000, () => world.asked.length === 1);
    expect(loader.why).toBeNull();
    loader.poke();
    await world.pass(10_000, () => loader.done);
    expect([loader.done, world.asked.length]).toEqual([true, 2]);
  });

  it('that wants us to wait is left alone for as long as it says', async () => {
    const world = new World(SIZE);
    world.fault = (_asked, n) => (n === 1 ? { status: 429, retryAfter: 30 } : undefined);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(29_000);
    expect(world.asked).toHaveLength(1);
    expect(loader.why).toBe('limited');
    await world.pass(12_000, () => loader.done);
    expect(loader.done).toBe(true);
  });

  it('that can’t start partway leaves no wrong byte here', async () => {
    const world = new World(SIZE);
    world.fault = (asked) => (asked.from ? 'whole' : { breaks: 2 * MB });
    const loader = world.loader();
    loader.start('whole');
    await world.pass(5000);
    expect(loader.why).toBe('closed');
    expect(total(loader.known.have)).toBe(2 * MB);
    expect(world.wrong(loader.known.have)).toBeNull();
  });

  it('with another file behind the same address is noticed, also by its tag alone', async () => {
    for (const changed of [SIZE, SIZE + 1]) {
      const world = new World(SIZE);
      world.fault = (_asked, n) => (n === 1 ? { breaks: 2 * MB } : { changed });
      const loader = world.loader();
      loader.start('whole');
      await world.pass(3000);
      expect(loader.why).toBe('changed');
      expect(world.wrong(loader.known.have)).toBeNull();
    }
  });

  it('that hides its range, as Google does, is checked by the length', async () => {
    const world = new World(SIZE);
    world.hidesRange = true;
    world.fault = (_asked, n) => (n === 1 ? { breaks: 2 * MB } : n === 2 ? { changed: SIZE - 5 } : undefined);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(3000);
    expect(loader.why).toBe('changed');
  });

  it('that alone knows how long the film is says so with its first answer', async () => {
    const world = new World(SIZE);
    const loader = world.loader({ size: null });
    loader.start('whole');
    await world.pass(200, () => loader.known.size !== null);
    expect(loader.known).toMatchObject({ size: SIZE, etag: '"one"' });
    await world.pass(10_000, () => loader.done);
    expect(loader.done).toBe(true);
  });
});

describe('a device without space', () => {
  it('clears other films first', async () => {
    const world = new World(SIZE);
    world.space = 20 * MB;
    world.others = 50 * MB;
    const loader = world.loader();
    loader.start('whole');
    await world.pass(12_000, () => loader.done);
    expect(loader.done).toBe(true);
  });

  it('keeps what plays now and next, and gives back what has played', async () => {
    const world = new World(200 * MB);
    world.space = 48 * MB;
    const loader = world.loader();
    loader.start('whole');
    const player = new Player(loader, 0, 200 * MB, MB);
    for (let i = 0; i < 200 && player.passed === null; i++) {
      player.want(MB);
      await world.pass(400);
    }
    expect(player).toMatchObject({ at: 200 * MB, passed: null, wrong: null });
    expect(world.used).toBeLessThanOrEqual(world.space);
    expect(world.wrong(loader.known.have)).toBeNull();
  });

  it('lets the player go on by itself when nothing fits, and saves again once there is space [Q-406] [Q-446]', async () => {
    const world = new World(SIZE);
    world.space = 0;
    const loader = world.loader();
    loader.start('whole');
    const player = new Player(loader, 0, SIZE);
    await world.pass(1000);
    expect(player.passed).toBe(0);
    expect(loader.why).toBe('full');
    // And at once from then on, so that it is one long request of its own.
    const next = new Player(loader, 10 * MB, SIZE);
    await world.pass(50);
    expect(next.passed).toBe(10 * MB);
    world.space = SIZE;
    await world.pass(75_000, () => loader.done);
    expect(loader.done).toBe(true);
  });
});

it('whatever goes wrong, no wrong byte is kept and the film gets here', async () => {
  // The same tries each time: a failure can be looked at again.
  let seed = 7;
  const chance = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  for (let round = 0; round < 25; round++) {
    const size = Math.floor(5 * MB + chance() * 30 * MB);
    const world = new World(size);
    world.hidesRange = chance() < 0.3;
    world.chunk = 20_000 + Math.floor(chance() * 400_000);
    let faults = 12;
    world.fault = () => {
      if (faults-- <= 0 || chance() < 0.3) return undefined;
      const all = [
        'no-answer',
        'silent',
        { breaks: Math.floor(chance() * 9 * MB) },
        { stops: Math.floor(chance() * 9 * MB) },
        { status: 503 },
        { status: 429, retryAfter: 2 },
      ] as const;
      return all[Math.floor(chance() * all.length)];
    };
    let loader = world.loader();
    loader.start('whole');
    const players: Player[] = [];
    for (let i = 0; i < 12; i++) {
      players.push(new Player(loader, Math.floor(chance() * (size - 1)), size, Math.floor(chance() * 5 * MB)));
      await world.pass(chance() * 3000);
      if (chance() < 0.5) players.at(-1)?.stop();
      if (chance() < 0.2) {
        loader.close();
        loader = world.loader(loader.known);
        loader.start('whole');
      }
    }
    await world.pass(400_000, () => loader.done);
    expect(loader.done, `round ${round}: ${loader.why}`).toBe(true);
    expect(world.wrong(loader.known.have)).toBeNull();
    expect(players.find((player) => player.wrong)).toBeUndefined();
  }
});
