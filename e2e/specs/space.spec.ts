// A device that is full, or almost: what it says, and what it gives back.
import { hasFilm, isWhole, saved, settles } from '../kit/device.ts';
import { Phone } from '../kit/phone.ts';
import { expect, test } from '../kit/test.ts';
import { plays, second } from '../kit/watching.ts';

const MB = 1024 * 1024;
const heavy = 'two heavy minutes';

test('a film that doesn’t fit says so, goes on, and comes whole once a download made room', async ({
  world,
  person,
}) => {
  test.slow(); // two long films
  const asha = await person('asha');
  const { page } = asha;
  const old = await hasFilm(asha, world, 'Meadow', heavy);
  const { key } = await hasFilm(asha, world, 'Orchard', heavy);
  await asha.open(`/video/${old.key}`);
  await settles(asha);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect.poll(() => isWhole(page), { timeout: 30_000 }).toBe(true);
  const [{ size } = { size: 0 }] = await saved(page);

  const cdp = await asha.context.newCDPSession(page);
  const { usage = 0 } = await page.evaluate(() => navigator.storage.estimate());
  // Half of the next one fits, and all of it once the first is gone.
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: usage + size / 2 });
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  await expect(page.getByText('There’s no space here to save this film whole')).toBeVisible({ timeout: 20_000 });
  const at = await second(page);
  await page.getByRole('button', { name: 'Free up space' }).click();

  const sheet = page.getByRole('dialog', { name: 'Free up space' });
  const meadow = sheet.getByRole('checkbox', { name: /^Meadow/ });
  await expect(meadow).not.toBeChecked();
  await expect(sheet.getByRole('checkbox')).toHaveCount(1); // not the one that plays
  await expect(sheet.getByRole('button', { name: /^Clear what you only watched/ })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Delete the picked ones' })).toBeDisabled();
  await sheet.getByText('Meadow').click();
  await sheet.getByRole('button', { name: /^Delete 1 video, / }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText(/ is free again$/)).toBeVisible();
  expect(await plays(page)).toBe(true);
  expect(await second(page)).toBeGreaterThan(at);
  await expect
    .poll(async () => (await saved(page)).map((film) => film.here === film.size), { timeout: 40_000 })
    .toEqual([true]);
});

test('in the app, one press clears what was only watched, and downloads stay until they’re picked', async ({
  person,
}) => {
  const asha = await person('asha');
  const { page, name } = asha;
  const film = (key: string, size: number) => ({
    ...{ key, version: '1', title: key, state: 'done', have: size, size, ranges: [[0, size]] },
  });
  const films = [film('ferry', 700 * MB), film('gale', 300 * MB), film('kept', 900 * MB), film('theirs', 800 * MB)];
  const phone = await Phone.around(page, {
    'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['save-films'] },
    'films.list': { films, free: 200 * MB },
  });
  const note = (title: string, kept: boolean, who = name) => ({
    film: { title, length: 60, poster: null, own: {} },
    ...{ version: '1', who: [who], kept, room: null, used: Date.now(), why: null },
  });
  const notes = [
    ['ferry', note('Ferry', false)],
    ['gale', note('Gale', false)],
    ['kept', note('Lighthouse', true)],
    ['theirs', note('Theirs', false, 'ravi')],
  ];
  await page.addInitScript((text) => {
    if (!localStorage.getItem('sang:phone-films')) localStorage.setItem('sang:phone-films', text);
  }, JSON.stringify(notes));
  await asha.open('/');
  await expect(page.getByText('This device is almost full')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Free up space' }).click();
  const sheet = page.getByRole('dialog', { name: 'Free up space' });
  await expect(sheet.getByText('2 videos, saved by themselves while you watched')).toBeVisible();
  await expect(sheet.getByText('Theirs')).toHaveCount(0);
  const removed = () =>
    page.evaluate(() => window.asked.filter(({ call }) => call === 'films.remove').map(({ args }) => args.key));
  await sheet.getByRole('button', { name: /^Clear what you only watched: / }).click();
  await expect(sheet.getByRole('status')).toHaveText(/ is free again$/);
  expect((await removed()).sort()).toEqual(['ferry', 'gale']);
  const own = sheet.getByRole('checkbox', { name: /^Lighthouse/ });
  await expect(own).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // Once closed it stays away: the next time Sang is opened too.
  await asha.open('/rooms');
  await expect.poll(() => phone.asked('films.list')).toBeTruthy();
  await page.waitForTimeout(3000);
  await expect(page.getByText('This device is almost full')).toHaveCount(0);
  expect(await removed()).not.toContain('kept');
});
