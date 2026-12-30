// What the pages say about the rooms, and who may open them.
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { expect, test } from '../kit/test.ts';

test('a room made small is live on Home at once, with who is in it now', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await asha.open('/');
  const { id } = await asha.makeRoom('Monsoon night');
  await asha.open(`/r/${id}`);
  // The list is asked for again only every 15 seconds. What the room says can't wait for that.
  await asha.page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  const corner = asha.page.getByRole('region', { name: 'Monsoon night' });
  await expect(corner.getByText('Nothing on yet')).toBeVisible(); // and not a black box
  const pages = asha.page.getByRole('main');
  await expect(pages.getByText('Only you here')).toBeVisible({ timeout: 3_000 });
  await ravi.open(`/r/${id}`);
  // "At once" begins when Ravi is in, not when Ravi's page begins to load.
  await expect(ravi.page.getByRole('main').getByText(/^2 here/)).toBeVisible();
  await expect(pages.getByRole('link', { name: 'Go back to Monsoon night' })).toBeVisible({ timeout: 3_000 });
  await expect(pages.getByText(ravi.name).first()).toBeVisible();
});

test('Home says how films get in, until there are some', async ({ world, person }) => {
  const asha = await person('asha');
  const how = asha.page.getByRole('heading', { name: 'Bring your films' });
  await asha.open('/');
  await expect(how).toBeVisible();
  await asha.makeRoom('Monsoon night');
  await asha.open('/');
  await expect(asha.page.getByRole('main').getByRole('link', { name: /Monsoon night/ })).toBeVisible();
  await expect(how).toBeVisible();
  const { videos } = await asha.call(routes.library.add, {
    links: [world.films.add(`${asha.name}/Harbour.mp4`, makeFilm('eight seconds').file)],
  });
  await asha.open('/');
  const loose = asha.page.getByRole('heading', { name: 'Your videos' });
  await expect(loose).toBeVisible();
  await expect(how).toHaveCount(0);
  await asha.call(routes.playlists.create, { name: 'By the sea', keys: videos.map(({ key }) => key) });
  await asha.open('/');
  await expect(asha.page.getByRole('heading', { name: 'By the sea' })).toBeVisible();
  await expect(loose).toHaveCount(0);
});

test('each room says who can open it and whose it is [Q-432]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await asha.makeRoom('Just me');
  const { id } = await ravi.makeRoom('Open house');
  await ravi.call(routes.rooms.change, { id, visibility: 'public' });
  await asha.open('/rooms');
  const row = (name: string) => asha.page.getByRole('main').getByRole('listitem').filter({ hasText: name });
  await expect(row('Just me')).toContainText('Unlisted');
  await expect(row('Just me')).not.toContainText('by ');
  await expect(row('Open house').filter({ hasText: ravi.name })).toContainText(`Public · Up to 4 · by ${ravi.name}`);
});

test('who can open a room: three choices, each explained, and the one that holds is marked [Q-427]', async ({
  person,
}) => {
  const asha = await person('asha');
  const { id } = await asha.makeRoom();
  await asha.open(`/rooms/${id}`);
  await asha.page.getByRole('button', { name: /^Who can open it/ }).click();
  const sheet = asha.page.getByRole('dialog', { name: 'Who can open this room' });
  const choice = (name: RegExp) => sheet.getByRole('radio', { name });
  await expect(sheet.getByRole('radio')).toHaveCount(3);
  await expect(choice(/^Private.*only you/i)).not.toBeChecked();
  await expect(choice(/^Unlisted.*with the link/i)).toBeChecked();
  // The mark moves before the server has it, and a page that's loaded in between still shows what held before.
  const saved = asha.page.waitForResponse((answer) => answer.request().method() === 'PATCH');
  await choice(/^Public.*everyone’s Home/i).click();
  await expect(choice(/^Public/)).toBeChecked();
  await saved;
  await asha.page.reload();
  await expect(asha.page.getByRole('button', { name: /^Who can open it/ })).toContainText('Public');
});

test('a change arrives, also when they leave right after it', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  const mayOpen = () => ravi.call(routes.rooms.get, { id }).then(Boolean, () => false);
  expect(await mayOpen()).toBe(true);
  await asha.open(`/rooms/${id}`);
  await asha.page.getByRole('button', { name: /^Who can open it/ }).click();
  const choice = asha.page.getByRole('radio', { name: /^Private/ });
  await expect(choice).not.toBeChecked();
  // The device has to connect anew first, as after a quiet while, and they're gone before it has.
  asha.line.set('cut');
  asha.line.set('silent');
  await choice.click();
  await expect(choice).toBeChecked();
  await asha.page.goto('about:blank');
  asha.line.set('open');
  await expect.poll(mayOpen).toBe(false);
});
