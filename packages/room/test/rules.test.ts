import { expect, it } from 'vitest';
import { roomRules, SITE_RULES } from '../src/rules.ts';

const site = { ...SITE_RULES, callMax: 6, maxPeople: 8 };

it('a room can only have less than the site allows [Q-123] [Q-133]', () => {
  expect(roomRules(site, {}, null)).toEqual(site);
  expect(roomRules(site, { calls: false, callMax: 3 }, 4)).toEqual({
    calls: false,
    chat: true,
    callMax: 3,
    maxPeople: 4,
  });
  expect(roomRules(site, { callMax: 8 }, 50)).toEqual(site);
  expect(roomRules({ ...site, calls: false, chat: false }, { calls: true, chat: true }, null)).toMatchObject({
    calls: false,
    chat: false,
  });
});
