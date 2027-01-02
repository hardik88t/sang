// Before the app is there, and Sang as an app on the home screen.
import type { Person } from '../kit/person.ts';
import { box } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

test('an app that never arrives leaves a way out, not an empty page', async ({ person }) => {
  const asha = await person('asha');
  const code = '**/assets/index-*.js';
  await asha.page.route(code, (route) => route.abort());
  await asha.open('/');
  const again = asha.page.getByRole('button', { name: 'Try again' });
  // In the very middle, where the app's own opening screen has it just before.
  const { width, height } = asha.page.viewportSize() ?? { width: 0, height: 0 };
  const { cx, cy } = await box(asha.page.locator('.hello svg'));
  expect([cx, cy]).toEqual([width / 2, height / 2]);
  await expect(again).toBeHidden(); // only the mark at first: most of the time the app is a moment away
  await asha.page.evaluate(() => {
    for (const animation of document.getAnimations()) animation.finish();
  });
  await expect(asha.page.getByText('Sang is taking long to open')).toBeVisible();
  await asha.page.unroute(code);
  await again.click();
  await expect(asha.page.getByRole('button', { name: 'New room' }).filter({ visible: true })).toBeVisible();
  await expect(again).toBeHidden();
});

test('a browser finds everything it needs to install Sang', async ({ person }) => {
  const asha = await person('asha');
  await asha.open('/');
  const chrome = await asha.context.newCDPSession(asha.page);
  const { errors } = await chrome.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const { installabilityErrors } = await chrome.send('Page.getInstallabilityErrors');
  // Every test has a private window, and those can't install anything.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
});

test('You offers to install Sang while the browser can', async ({ person }) => {
  const asha = await person('asha');
  await asha.open('/you');
  const offer = asha.page.getByRole('button', { name: /^Install Sang/ });
  await expect(
    asha.page
      .getByRole('link', { name: /^Settings/ })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(offer).toBeHidden();
  const answer = asha.page.evaluate(
    () =>
      new Promise((done) => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        window.dispatchEvent(Object.assign(event, { prompt: () => done(event.defaultPrevented) }));
      }),
  );
  await offer.click();
  expect(await answer, 'the browser’s own bar stays away').toBe(true);
  await expect(offer).toBeHidden();
});

test('what another app shares goes where it would if it were pasted, and Back is Home [Q-495]', async ({ person }) => {
  const asha = await person('asha');
  const link = 'https://films.test/copper-moon.mp4';
  await asha.open(`/share?title=Copper%20Moon&text=${encodeURIComponent(`Look at this ${link}`)}`);
  const add = asha.page.getByRole('dialog', { name: 'Play or add' }).getByRole('textbox', { name: /^A link/ });
  await expect(add).toHaveValue(link);
  await expect(asha.page).toHaveURL(/test\/$/);
  await asha.page.keyboard.press('Escape');
  await expect(add).toBeHidden();

  await asha.open('/share?text=copper%20moon');
  const box = asha.page.getByRole('dialog', { name: 'Search' }).getByRole('searchbox');
  await expect(box).toHaveValue('copper moon');
  await asha.page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  // The next time it opens it is empty again.
  await asha.page
    .getByRole('button', { name: /^Search/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(box).toHaveValue('');

  const { id } = await asha.makeRoom();
  await asha.open(`/share?url=${encodeURIComponent(`https://sang.test/r/${id}`)}`);
  await expect(asha.page).toHaveURL(new RegExp(`/r/${id}$`));
});

test.describe('pulling the page down to load it again', () => {
  const may = (who: Person) =>
    who.page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY === 'auto');

  test('works where nothing is lost by it [Q-380]', async ({ person }) => {
    const asha = await person('asha');
    for (const path of ['/', '/rooms', '/you', '/you/settings']) {
      await asha.open(path);
      await asha.page.getByRole('heading').first().waitFor();
      expect(await may(asha), path).toBe(true);
    }
  });

  test('is off in a room, also a small one, in a sheet, and while signing in [Q-381]', async ({ person }) => {
    const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { signedOut: true })]);
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    const small = asha.page.getByRole('button', { name: 'Keep watching in a corner' });
    await small.waitFor();
    expect(await may(asha), 'a room').toBe(false);
    await small.click();
    await expect(asha.page).toHaveURL(/test\/$/);
    expect(await may(asha), 'a small room').toBe(false);
    await ravi.open('/signin');
    await ravi.page.getByRole('button', { name: 'Sign in' }).waitFor();
    expect(await may(ravi), 'signing in').toBe(false);
    const mina = await person('mina');
    await mina.open('/');
    await mina.page.getByRole('button', { name: 'New room' }).filter({ visible: true }).first().click();
    await mina.page.getByRole('dialog').waitFor();
    expect(await may(mina), 'a sheet').toBe(false);
  });
});
