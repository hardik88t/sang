// Before the app is there, and Sang as an app on the home screen.
import { expect, test } from '../kit/test.ts';

test('an app that never arrives leaves a way out, not an empty page', async ({ person }) => {
  const asha = await person('asha');
  const code = '**/assets/index-*.js';
  await asha.page.route(code, (route) => route.abort());
  await asha.open('/');
  const again = asha.page.getByRole('button', { name: 'Try again' });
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
