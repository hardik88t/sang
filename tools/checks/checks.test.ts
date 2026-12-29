import { describe, expect, test } from 'vitest';
import { idsIn, mistakes } from './behaviours.ts';
import { givesAway, neverHere } from './privacy.ts';

describe('privacy', () => {
  // Put together here, so that this file doesn't trip the check itself.
  const join = (...parts: string[]) => parts.join('');
  test.each([
    ['a home folder', join('/home/', 'asha/films')],
    ['a home folder', join('/Users/', 'asha')],
    ['a tailnet name', join('desk.tail1a2b', '.ts.net')],
    ['a tailnet address', join('100.', '101.3.4')],
    ['an email address', join('asha', '@mail.org')],
    ['a Google key', join('AI', 'za', 'x'.repeat(35))],
    ['a Cloudflare id', join('"account_id": "', '0123456789abcdef'.repeat(2), '"')],
  ])('finds %s', (what, text) => {
    expect(givesAway(`fine\n${text}`)).toEqual([{ line: 2, what }]);
  });

  test.each([
    '/home/user/sang',
    "from '@/screens/home/Home.tsx'",
    '<machine>.<tailnet>.ts.net',
    'noreply@anthropic.com',
    'ann@example.com',
    'https://sang.example@elsewhere.example/x.apk',
    "['100.64.0.0', 10]",
    '100.5.3.4',
    'wrangler@4.1.0',
  ])('lets %s be', (text) => {
    expect(givesAway(text)).toEqual([]);
  });

  test('knows the files that never belong here', () => {
    expect(['.env', 'a/.env.local', 'run.log', 'a/Film.MKV', 'key.pem'].map(neverHere)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(['.env.schema', 'src/log.ts', 'film.ts'].map(neverHere)).toEqual([false, false, false]);
  });
});

describe('behaviours', () => {
  test('reads the ids in tests’ names', () => {
    expect(idsIn("test('a [Q-1]')\ntest('b [Q-2, R-30]')\nlist[0] [q-3]")).toEqual(['Q-1', 'Q-2', 'R-30']);
  });

  test('refuses an id that isn’t there or was dropped', () => {
    const list = [
      { id: 'Q-1', area: 'room', does: 'a' },
      { id: 'Q-2', area: 'room', does: 'b', dropped: 'gone' },
    ];
    expect(mistakes(list, new Set(['Q-1', 'R-7']))).toEqual([]);
    expect(mistakes(list, new Set(['Q-2', 'Q-3']))).toHaveLength(2);
  });
});
