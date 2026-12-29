// Films Sang keeps itself: they play when their link doesn't.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { ownFilm } from '../kit/film.ts';
import { expect, test, type World } from '../kit/test.ts';
import { second } from '../kit/watching.ts';

const { kept, library, storage } = routes;

/** A film of theirs, at an address no other test has. */
const filmOf = (world: World, name: string) =>
  world.films.add(`${name}/harbour.mp4`, ownFilm('one minute', test.info().outputPath(`${name}.mp4`)));
/** Its site stops sending it. */
function linkDies(world: World, link: string) {
  const { pathname } = new URL(link);
  const before = world.films.trouble;
  world.films.trouble = (asked) => (asked.path === pathname ? { kind: 'refuses', status: 404 } : before(asked));
}
const row = (page: Page) => page.getByText('In Sang', { exact: true }).locator('xpath=ancestor::*[.//button][1]');

test('kept in Sang with one tap, a film plays for a whole room when its link is dead [Q-186, Q-176]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha'), await person('ravi')];
  const link = filmOf(world, asha.name);
  const { videos } = await asha.call(library.add, { links: [link] });
  const key = videos[0]?.key ?? '';
  const { id } = await asha.makeRoom();
  const { page } = asha;
  await asha.open(`/video/${key}`);
  await expect(row(page)).toContainText('Sang’s own copy, so it plays even if the link stops');
  await page.getByRole('button', { name: 'Keep a copy' }).click();
  await expect(row(page)).toContainText('deleted by itself in 24 hours');

  linkDies(world, link);
  await page.getByRole('button', { name: 'Watch in a room' }).click();
  // By its address: another test's public room can have the same name.
  await page.getByRole('dialog').locator(`a[href^="/r/${id}"]`).click();
  await ravi.open(`/r/${id}`);
  for (const who of [asha, ravi]) await expect.poll(() => second(who.page), { timeout: 15_000 }).toBeGreaterThan(1);

  await asha.open(`/video/${key}`);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Keep a copy' })).toBeVisible();
});

test('goes on by itself when the address of a kept film has ended', async ({ world, person }) => {
  const asha = await person('asha');
  const { videos } = await asha.call(library.add, { links: [filmOf(world, asha.name)] });
  const key = videos[0]?.key ?? '';
  await asha.call(kept.keep, { key });
  await expect.poll(async () => (await asha.call(kept.get, { key })).state).toBe('ready');
  // Whatever it was given first has ended, until its page asks for another.
  let hasEnded = true;
  asha.page.on('request', (request) => {
    if (new URL(request.url()).pathname === `/api/films/${key}/address`) hasEnded = false;
  });
  await asha.context.route('**/media/**', (route) =>
    hasEnded ? route.fulfill({ status: 410, body: 'This address has ended' }) : route.continue(),
  );
  await asha.open(`/watch/${key}`);
  await expect.poll(() => second(asha.page), { timeout: 15_000 }).toBeGreaterThan(1);
  expect(hasEnded).toBe(false);
});

test('the admin sees what the copies take, keeps one for good, and deletes one with its film [Q-228, Q-230]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha', { role: 'admin' }), await person('ravi')];
  for (const name of ['one', 'two']) {
    const { videos } = await ravi.call(library.add, {
      links: [filmOf(world, `${ravi.name}-${name}`)],
      visibility: name === 'one' ? 'public' : 'private',
    });
    const key = videos[0]?.key ?? '';
    await ravi.call(kept.keep, { key });
    await expect.poll(async () => (await ravi.call(kept.get, { key })).state).toBe('ready');
  }
  const { page } = asha;
  await asha.open('/admin/storage');
  // Other tests' films share the server.
  await page.getByRole('combobox', { name: 'Added by' }).selectOption(ravi.name);
  await expect(page.getByText('Goes in 24 hours')).toHaveCount(2);
  const choose = async (name: string | RegExp, what: string) => {
    // The one before fades out, and has the same things in it.
    await expect(page.getByRole('menu').or(page.getByRole('dialog'))).toHaveCount(0);
    await page.getByRole('button', { name }).click();
    const action = { name: new RegExp(`^${what}`) };
    await page.getByRole('menuitem', action).or(page.getByRole('dialog').getByRole('button', action)).click();
  };
  await choose('More for harbour', 'Keep for good');
  await expect(page.getByText('Kept for good')).toBeVisible();

  // Someone's private film: whose it is, and not which.
  const hidden = `Private to ${ravi.name}`;
  await expect(page.getByText(hidden)).toBeVisible();
  await choose(`More for ${hidden}`, 'Delete the film');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(hidden)).toHaveCount(0);
  expect((await ravi.call(library.videos, { in: 'mine' })).videos).toHaveLength(1);
  expect((await asha.call(storage.look, { by: ravi.name })).films).toMatchObject([{ keep: 'forever' }]);
});
