// Deals the tests out to machines so that all of them take the same time: ../part.ts.

/** Seconds, by the test's name. */
export type Times = Record<string, number>;
/** For a test nobody has measured yet. */
const USUAL = 5;

/** `phone account.spec.ts › the test`, from a line that Playwright wrote. Without the line's number: that changes often. */
export function nameOf(line: string): string | null {
  const [, screen, file, title] = /\[(\w+)\] › (?:specs\/)?([\w-]+\.spec\.ts):\d+:\d+ › (.+)$/.exec(line) ?? [];
  return title ? `${screen} ${file} › ${title.trim()}` : null;
}

/** How long each test took, from what Playwright's `list` said. One that was left out took nothing. */
export function timesIn(log: string): Times {
  const times: Times = {};
  // biome-ignore lint/suspicious/noControlCharactersInRegex: it writes in colour
  for (const line of log.replaceAll(/\u001b\[[\d;]*m/g, '').split('\n')) {
    const [, mark, text = '', number, unit] = /\s([✓-])\s+\d+ (\[.+?)(?: \(([\d.]+)(ms|s|m)\))?\s*$/.exec(line) ?? [];
    const name = nameOf(text);
    if (!mark || !name) continue;
    const seconds = Number(number ?? 0) * (unit === 'm' ? 60 : unit === 'ms' ? 0.001 : 1);
    times[name] = Math.round(seconds * 10) / 10;
  }
  return Object.fromEntries(Object.entries(times).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The longest first, each to whoever has the least so far. Every part keeps the order of the list. */
export function deal(tests: readonly string[], parts: number, times: Times): string[][] {
  const timed = tests.map((line, at) => ({ line, at, time: times[nameOf(line) ?? ''] ?? USUAL }));
  const hands = Array.from({ length: parts }, () => ({ total: 0, tests: [] as typeof timed }));
  for (const test of timed.toSorted((a, b) => b.time - a.time || a.at - b.at)) {
    const least = hands.reduce((a, b) => (b.total < a.total ? b : a));
    least.tests.push(test);
    least.total += test.time;
  }
  return hands.map((hand) => hand.tests.sort((a, b) => a.at - b.at).map(({ line }) => line));
}
