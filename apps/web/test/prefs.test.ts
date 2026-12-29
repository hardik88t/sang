import { expect, it } from 'vitest';
import { readPrefs } from '../src/app/prefs.ts';

it('has the cleanup of films nobody watched for a week on, until someone turns it off [Q-370]', () => {
  expect(readPrefs(null).tidy).toBe(true);
  expect(readPrefs('{"tidy":false}').tidy).toBe(false);
});

it('keeps what was picked, and goes back to the first value where what’s kept is odd', () => {
  const first = readPrefs(null);
  expect(readPrefs('{"theme":"dark","noise":"original"}')).toEqual({ ...first, theme: 'dark', noise: 'original' });
  expect(readPrefs('{"theme":"pink","noise":3,"tidy":"no","wifiOnly":null,"other":1}')).toEqual(first);
  for (const broken of ['', 'null', '{', '[]', '7']) expect(readPrefs(broken)).toEqual(first);
});
