// Coming into a room, and staying the same person in it through everything a connection can do.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { enter, people, row, showPeople } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { choose, runsPast } from '../kit/watching.ts';

/** Everything the page is told about the people from now on, so that a blink is seen as well. */
async function writeDownPeople(page: Page): Promise<() => Promise<string[]>> {
  await page.getByRole('list', { name: 'People here' }).evaluate((list) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => seen.push(list.textContent ?? '')).observe(list, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  return () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
}

test('makes a room, sends its link, and a friend signs in and lands in it', async ({ person }) => {
  const asha = await person('asha');
  const ravi = await person('ravi', { signedOut: true });
  await asha.open('/');
  await asha.page.getByRole('button', { name: 'New room' }).first().click();
  await asha.page.getByRole('textbox', { name: 'Name' }).fill('Monsoon night');
  await asha.page.getByRole('button', { name: 'Make the room' }).click();
  await expect(asha.page.getByRole('heading', { name: 'Monsoon night' })).toBeVisible();

  await ravi.page.goto(asha.page.url());
  await ravi.page.getByRole('textbox', { name: 'Username' }).fill(ravi.name);
  await ravi.page.getByRole('textbox', { name: 'Password' }).fill(ravi.password);
  await ravi.page.getByRole('button', { name: 'Sign in' }).click();
  await expect(ravi.page.getByRole('heading', { name: 'Monsoon night' })).toBeVisible();
  for (const { page } of [asha, ravi]) {
    await showPeople(page, 'Monsoon night');
    await expect(people(page)).toHaveCount(2);
  }
});

test('until the room has said what’s on, nobody hears that nothing is, and a film that can’t be put on yet isn’t lost', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  let letIn = () => {};
  const isIn = new Promise<void>((done) => {
    letIn = done;
  });
  await page.routeWebSocket(/\/ws\/rooms\//, (socket) => {
    const room = socket.connectToServer();
    room.onMessage(async (said) => {
      await isIn;
      socket.send(said);
    });
  });
  const { id } = await asha.makeRoom('Monsoon night');
  await asha.open(`/r/${id}`);
  await expect(page.getByRole('heading', { name: 'Monsoon night' })).toBeVisible();
  const nothing = page.getByText('What are we watching?');

  await page.getByRole('main').getByRole('button', { name: /^More/ }).first().click();
  await choose(page, 'Add videos to the queue');
  const link = page.getByRole('searchbox', { name: 'Search, or paste a link' });
  const pasted = world.films.add('asha/Harbour.mp4', makeFilm('one minute').file);
  await link.fill(pasted);
  const play = page.getByRole('button', { name: 'Play it now for everyone' });
  await play.click();
  await expect(page.getByText('That didn’t get through').first()).toBeVisible();
  await expect(link).toHaveValue(pasted);
  await expect(nothing).toBeHidden();

  letIn();
  await expect(nothing).toBeVisible();
  await play.click();
  await runsPast(0, page);
});

test('a connection that breaks comes back as the same person [Q-144]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  const seen = await writeDownPeople(asha.page);

  ravi.line.set('cut');
  await expect(row(asha.page, ravi)).toContainText('Lost the connection');
  await expect(ravi.page.getByText('Connection lost')).toBeVisible();
  ravi.line.set('open');
  await expect(ravi.page.getByText('Connection lost')).toBeHidden({ timeout: 12_000 });
  await expect(row(asha.page, ravi)).not.toContainText('Lost the connection');
  // In between nobody saw Ravi leave.
  for (const list of await seen()) expect(list).toContain(ravi.name);
});

test('loading the page again keeps the place', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  const seen = await writeDownPeople(asha.page);
  await ravi.page.reload();
  await showPeople(ravi.page);
  await expect(people(ravi.page)).toHaveCount(2);
  await expect(row(asha.page, ravi)).not.toContainText('Lost the connection');
  for (const list of await seen()) expect(list).toContain(ravi.name);
});

test('leaving is seen at once [Q-144]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  await ravi.page.getByRole('main').getByRole('button', { name: /^More/ }).first().click();
  // A menu beside the button on a laptop, a sheet with buttons on a phone.
  const leave = { name: 'Leave the room' };
  await ravi.page.getByRole('menuitem', leave).or(ravi.page.getByRole('button', leave)).click();
  await expect(people(asha.page)).toHaveCount(1, { timeout: 2_000 });
});

test('a room that slept knows everybody when they speak again', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  await world.beta.sleep(id);
  const mina = await person('mina');
  await enter(mina, id);
  for (const { page } of [asha, ravi, mina]) await expect(people(page)).toHaveCount(3);
});
