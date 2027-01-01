// What the list of people says of how the film goes with each of them, and why the room waits for someone.
import type { Page } from '@playwright/test';
import { problemsOn } from '../kit/access.ts';
import { makeFilm } from '../kit/film.ts';
import { people, row, showPeople } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { plays, putOn, runsPast } from '../kit/watching.ts';

/** Another app over this one, or back from it. The browsers of the tests never go out of sight by themselves. */
const setSight = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((now) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

test('the list says how much of the film each of them has, and who is away from Sang', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { keeps: false })]);
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((who) => who.open(`/r/${id}`)));
  await showPeople(page);
  const theirs = row(page, ravi);
  const mine = people(page).filter({ hasText: 'You' });
  await expect(mine).not.toContainText('%');
  await putOn(asha, world.films.add('Tide-table.mp4', makeFilm('one minute').file));
  await runsPast(0.5, page, ravi.page);
  // Saved while it plays, where the browser keeps anything. The other one's keeps nothing.
  await expect(mine).toContainText('100% of the film is saved on their device', { timeout: 20_000 });
  await expect(theirs).not.toContainText('%');

  await setSight(ravi.page, 'hidden');
  await expect(theirs).toContainText('Away from Sang');
  await expect(mine).not.toContainText('Away from Sang');
  expect(await problemsOn(page)).toEqual([]);
  await setSight(ravi.page, 'visible');
  await expect(theirs).not.toContainText('Away from Sang');
});

test('someone whose internet is too slow for the film has a sign, and the room says why it waits', async ({
  world,
  person,
}) => {
  test.setTimeout(75_000); // a line is watched for a while before it is called weak
  const way = { delay: 20, jitter: 10 };
  const line = { up: { ...way, kbps: 5_000 }, down: { ...way, kbps: 8_000 } };
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { keeps: false, line })]);
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((who) => who.open(`/r/${id}`)));
  await showPeople(page); // while the room's name is there: over a film it goes with the controls
  await putOn(asha, world.films.add('Long-river.mp4', makeFilm('two heavy minutes').file));
  await runsPast(0.5, page, ravi.page);
  ravi.line.shape = { ...line, down: { ...way, kbps: 900 } };
  await expect(row(page, ravi)).toContainText('Weak internet', { timeout: 45_000 });
  await expect(page.getByText(`Waiting for ${ravi.name}: weak internet`)).toBeVisible({ timeout: 20_000 });
  expect(await plays(page)).toBe(false);
  await expect(page.getByRole('button', { name: 'Play anyway' })).toBeVisible();
});
