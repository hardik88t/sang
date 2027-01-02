// The room inside the Android app: what the page asks the phone for, and what it does with what the phone says.
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { Phone } from '../kit/phone.ts';
import { expect, test } from '../kit/test.ts';
import { plays, putOn, second } from '../kit/watching.ts';

test('a call in the app: the phone knows of it, its buttons work, and leaving the app leaves only the faces', async ({
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const phone = await Phone.around(asha.page);
  const { id } = await asha.makeRoom('Film night');
  await Promise.all([asha.open(`/r/${id}`), ravi.open(`/r/${id}`)]);
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  const faces = asha.page.getByRole('region', { name: 'In the call' }).locator('[data-call-circle]');
  await expect(faces).toHaveCount(2);

  await expect.poll(() => phone.asked('call.start')).toMatchObject({ title: 'Film night' });
  await expect.poll(() => phone.asked('pip.configure')).toMatchObject({ auto: true });
  // The microphone opens a moment after the call has begun.
  const told = async () => (await phone.asked('call.update')) ?? (await phone.asked('call.start'));
  await expect.poll(told).toMatchObject({ mic: true });
  await phone.tell('call.button', { do: 'mic' });
  await expect.poll(told).toEqual({ mic: false, camera: false });

  // The app's window becomes small, and says so. The one they had just tapped is as plain there as the other.
  await faces.last().getByRole('button').first().click();
  await expect(faces.last()).toHaveAttribute('data-picked');
  const usual = asha.page.viewportSize();
  await asha.page.setViewportSize({ width: 228, height: 128 });
  await phone.tell('pip', { on: true, w: 228, h: 128 });
  await expect(asha.page.getByRole('log', { name: 'Chat' })).toBeHidden();
  await expect(asha.page.getByRole('button', { name: 'Leave the call' })).toHaveCount(0);
  await expect(faces.getByRole('button')).toHaveCount(2);
  for (const face of await faces.all()) {
    const box = await face.boundingBox();
    expect(box?.width).toBeGreaterThan(80);
    expect(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 228 && box.y + box.height <= 128).toBe(true);
  }
  await asha.page.screenshot({ path: 'test-results/small-window.png' });

  if (usual) await asha.page.setViewportSize(usual);
  await phone.tell('pip', { on: false, w: 0, h: 0 });
  await expect(faces.getByRole('button')).toHaveCount(2);
  await asha.page.getByRole('button', { name: 'Leave the call' }).click();
  await expect.poll(() => phone.asked('call.end')).toEqual({});
  await expect.poll(() => phone.asked('pip.configure')).toMatchObject({ auto: false });
});

test('a phone that can’t take the film’s echo away: the person is told of headphones when a call begins', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await Phone.around(page, { 'call.start': { out: 'speaker', mics: ['phone'], callMode: false, echoes: true } });
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, world.films.add('Harbour.mp4', makeFilm('one minute').file));
  await expect.poll(() => plays(page)).toBe(true);
  await page.getByRole('button', { name: 'Start a call' }).click();
  await expect(page.getByText('With headphones your friends won’t hear the film twice')).toBeVisible();
  await page.screenshot({ path: 'test-results/headphones.png' });
});

test('a film watched alone goes on in the small window, and nothing else is in it', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const links = [world.films.add('asha/Harbour.mp4', makeFilm('one minute').file)];
  const { videos } = await asha.call(routes.library.add, { links });
  const phone = await Phone.around(page);
  await asha.open(`/watch/${videos[0]?.key}`);
  await expect.poll(() => plays(page)).toBe(true);
  // From where the film is, so that it shrinks from there.
  const stage = await page.locator('[data-stage]').boundingBox();
  await expect.poll(() => phone.asked('pip.configure')).toMatchObject({ auto: true });
  expect((await phone.asked('pip.configure'))?.rect).toMatchObject({ w: Math.round(stage?.width ?? 0) });

  const whole = page.viewportSize() ?? { width: 0, height: 0 };
  const small = { width: 240, height: 135 };
  await page.setViewportSize(small);
  await phone.tell('pip', { on: true, w: small.width, h: small.height });
  const film = page.locator('[data-stage]');
  await expect.poll(() => film.boundingBox()).toEqual({ x: 0, y: 0, ...small });
  await expect(page.getByRole('button').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText('The film is in the small window')).toHaveCount(0);
  const then = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(then + 0.5);

  await page.setViewportSize(whole);
  await phone.tell('pip', { on: false, w: 0, h: 0 });
  await expect.poll(async () => (await film.boundingBox())?.width).toBe(stage?.width);
});

test('an app that is too old says so until its update is pressed', async ({ person }) => {
  const asha = await person('asha');
  const loading = { state: 'loading', version: '2', required: true };
  const phone = await Phone.around(asha.page, {
    'update.check': { state: 'found', version: '2', required: true },
    'update.install': loading,
  });
  await asha.open('/');
  const update = asha.page.getByRole('button', { name: 'Update', exact: true });
  await expect(asha.page.getByText('This version is too old for Sang')).toBeVisible();
  await update.click();
  await expect.poll(() => phone.asked('update.install')).toEqual({});
  await expect(update).toHaveCount(0);
  await phone.tell('update', { ...loading, state: 'failed' });
  // Not by its role: a bad message is read out from another place than where it is seen.
  await expect(asha.page.getByText('Try again').filter({ visible: true })).toBeVisible();
});

test('You says where to get the app, on an Android phone and once there is one', async ({ person, isMobile }) => {
  const asha = await person('asha');
  const { page } = asha;
  await page.route('**/app/latest.json', (route) => route.fulfill({ json: { version: '2', bytes: 15_200_000 } }));
  await asha.open('/you');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Get Sang for Android.*15 MB/ })).toHaveCount(isMobile ? 1 : 0);
});

test('in the app, You says which one it is and how to keep it going, and Settings has neither', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const phone = await Phone.around(page);
  await asha.open('/you');
  await expect(page.getByRole('button', { name: /^Sang for Android/ })).toBeVisible();
  await page.getByRole('button', { name: /^Stops with the screen off/ }).click();
  await expect.poll(() => phone.asked('system.openSettings')).toEqual({ page: 'battery' });
  await asha.open('/you/settings');
  await expect(page.getByRole('switch', { name: 'Chat pop-ups' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Sang for Android/ })).toHaveCount(0);
});

test('the app’s own texts are in the language of the page', async ({ person }) => {
  const asha = await person('asha', { language: 'gu-IN' });
  const phone = await Phone.around(asha.page);
  await asha.open('/you/settings');
  await expect.poll(() => phone.asked('system.language')).toEqual({ to: 'gu-IN' });
  await asha.page.getByRole('radio', { name: 'English' }).click();
  await expect.poll(() => phone.asked('system.language')).toEqual({ to: 'en' });
});
