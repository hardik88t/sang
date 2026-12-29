import type { UpdateState } from '@sang/bridge';
import { expect, it } from 'vitest';
import { updateWords } from '../src/features/phone/words.ts';

it('has words for every state of an update, and a press only where one helps', () => {
  const words = (state: UpdateState['state'], required = false) =>
    updateWords({ state, version: '2026.12.31.2', required });
  expect(words('none')).toEqual({ note: 'The newest version' });
  expect(words('found')).toEqual({ note: 'Version 2026.12.31.2 is here', press: 'Update' });
  expect(words('found', true).note).toContain('too old');
  expect(words('loading').press).toBeUndefined();
  expect(words('needs-permission').press).toBe('Allow');
  expect(words('failed').press).toBe('Try again');
});
