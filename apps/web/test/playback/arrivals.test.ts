import { describe, expect, it } from 'vitest';
import { createArrivals } from '../../src/features/playback/player/pieces/arrivals.ts';

/** Parts that come after so many ms each. */
function after(...waits: number[]) {
  let now = 1_000;
  const arrivals = createArrivals(() => now);
  arrivals.again();
  for (const ms of waits) {
    now += ms;
    arrivals.came();
  }
  const pass = (ms: number) => {
    now += ms;
  };
  return { arrivals, pass };
}

describe('starting with what is ready', () => {
  it('starts at once when the film comes quickly', () => {
    expect(after(150, 100, 120).arrivals.lasts(0.6)).toBe(true);
  });

  it('waits until what’s ready lasts to the next part', () => {
    const { arrivals, pass } = after(3_000);
    expect(arrivals.lasts(1.5)).toBe(false);
    expect(arrivals.lasts(3.6)).toBe(true);
    pass(2_000);
    expect(arrivals.lasts(1.6)).toBe(true);
    pass(2_000); // later than the last one: nobody knows how much
    expect(arrivals.lasts(1.6)).toBe(false);
  });

  it('picture and sound of one part count as one', () => {
    expect(after(3_000, 20, 30).arrivals.lasts(2)).toBe(false);
  });

  it('never waits for more than a few seconds of film', () => {
    expect(after(9_000).arrivals.lasts(5)).toBe(true);
  });

  it('a jump, or a rest with enough ready, says nothing about the connection', () => {
    const { arrivals, pass } = after(3_000);
    pass(20_000);
    arrivals.rested();
    pass(300);
    arrivals.came();
    expect(arrivals.lasts(0.9)).toBe(true);
    pass(4_000);
    arrivals.again();
    expect(arrivals.lasts(0.5)).toBe(true);
  });
});
