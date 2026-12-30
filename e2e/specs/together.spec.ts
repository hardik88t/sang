// What people do beside the film: the call, the chat, reactions, and a second device of their own.
// The cameras and microphones are made up, so how it sounds is not checked here.
import type { Page } from '@playwright/test';
import { problemsOn } from '../kit/access.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

const call = (page: Page) => page.getByRole('region', { name: 'In the call' });
const circle = (page: Page, name: string, how = 'mic') =>
  call(page).getByRole('button', { name: new RegExp(`^${name}: .*${how}`) });
const chat = (page: Page) => page.getByRole('log', { name: 'Chat' });
const write = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Chat message' }).fill(text);
  await page.getByRole('textbox', { name: 'Chat message' }).press('Enter');
};
test('a call: who is muted for everyone comes back by their own press only [Q-100, Q-101]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  await ravi.page.getByRole('button', { name: 'Join the call (1 in it)' }).click();
  await expect(circle(asha.page, ravi.name, 'mic on, camera off$')).toBeVisible();
  await expect(circle(ravi.page, asha.name, 'mic on, camera off$')).toBeVisible();

  await circle(asha.page, ravi.name).click();
  await call(asha.page)
    .getByRole('button', { name: `Mute ${ravi.name} for everyone` })
    .click();
  await expect(ravi.page.getByText(`${asha.name} muted you`)).toBeVisible();
  await expect(circle(asha.page, ravi.name, 'mic off')).toBeVisible();
  await expect(call(asha.page).getByRole('button', { name: `${ravi.name}’s mic is off` })).toBeDisabled();
  await circle(ravi.page, 'You').click();
  await call(ravi.page).getByRole('button', { name: 'Turn your mic on' }).click();
  await expect(circle(asha.page, ravi.name, 'mic on')).toBeVisible();

  await ravi.page.getByRole('button', { name: 'Leave the call' }).click();
  await expect(circle(asha.page, ravi.name)).toHaveCount(0);
  await expect(call(ravi.page)).toHaveCount(0);
});

test('a tap on a circle only brings its buttons, and never presses the one that comes under the finger', async ({
  person,
  isMobile,
}) => {
  test.skip(!isMobile, 'With a finger');
  const asha = await person('asha');
  const { page } = asha;
  await asha.open(`/r/${(await asha.makeRoom()).id}`);
  await page.getByRole('button', { name: 'Start a call' }).click();
  const mine = circle(page, 'You');
  const size = (await mine.boundingBox())?.width ?? 0;
  // Where the mic’s button comes, and the camera’s.
  for (const position of [
    { x: 8, y: size - 14 },
    { x: size - 14, y: 8 },
  ]) {
    await mine.tap({ position });
    await expect(mine).toHaveAttribute('aria-expanded', 'true');
    await mine.tap();
    await expect(mine).toHaveAttribute('aria-expanded', 'false');
    await expect(mine).toHaveAccessibleName('You: mic on, camera off');
  }
});

test('the call goes on over the other pages, and after coming in again', async ({ person, isMobile }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  // Beside the room's name, where it can be seen while the film's own buttons are away.
  const join = ravi.page.getByRole('button', { name: `Join ${asha.name} in the call` });
  await join.click();
  await expect(join).toHaveCount(0);
  await asha.page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  await expect(asha.page).toHaveURL(/\/$/);
  await expect(circle(asha.page, ravi.name)).toBeVisible();
  // Over the page's content, not over its buttons.
  if (isMobile) {
    const top = await circle(asha.page, ravi.name).boundingBox();
    expect(top?.y).toBeGreaterThan(300);
    await asha.page.getByRole('button', { name: 'Search' }).click({ trial: true });
  }
  await ravi.page.reload();
  await expect(circle(asha.page, ravi.name)).toHaveCount(0);
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  await expect(circle(asha.page, ravi.name, 'mic on, camera off$')).toBeVisible();
});

test('a call between two devices that can’t reach each other goes through the room, as voice only', async ({
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  // No address of theirs is ever offered to the other.
  for (const { page } of [asha, ravi])
    await page.addInitScript(() => {
      const Real = RTCPeerConnection;
      globalThis.RTCPeerConnection = class extends Real {
        constructor(config?: RTCConfiguration) {
          super({ ...config, iceServers: [], iceTransportPolicy: 'relay' });
        }
      };
    });
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  for (const [here, other] of [
    [asha, ravi],
    [ravi, asha],
  ] as const) {
    await expect(circle(here.page, other.name, 'voice only$')).toBeVisible();
    await expect(circle(here.page, other.name, 'voice only$')).toHaveAttribute('data-speaking');
  }
});

test('the chat: what is said without a connection arrives once it is back, and once [Q-118]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await write(ravi.page, 'who left the kettle on');
  const line = chat(asha.page).getByRole('listitem').filter({ hasText: 'who left the kettle on' });
  await line.hover();
  const smiley = line.getByRole('button', { name: 'React to this message' });
  const choices = line.getByRole('group', { name: 'Pick a reaction' });
  await smiley.click();
  await expect(choices).toBeVisible();
  // Without a choice they go away again: by a press anywhere else, or by Escape.
  await chat(asha.page).click({ position: { x: 5, y: 5 } });
  await expect(choices).toHaveCount(0);
  await smiley.click();
  await asha.page.keyboard.press('Escape');
  await expect(choices).toHaveCount(0);
  await smiley.click();
  await choices.getByRole('button', { name: '😂' }).click();
  const laugh = chat(ravi.page).getByRole('button', { name: `😂 from ${asha.name}` });
  await expect(laugh).toBeVisible();
  await line.getByRole('button', { name: `😂 from ${asha.name}` }).click();
  await expect(laugh).toHaveCount(0);

  ravi.line.set('cut');
  await write(ravi.page, 'mine, sorry');
  await expect(chat(ravi.page).getByText('mine, sorry')).toBeVisible();
  ravi.line.set('open');
  await expect(chat(asha.page).getByText('mine, sorry')).toHaveCount(1);
  await write(asha.page, 'found it');
  await expect(chat(ravi.page).getByText('found it')).toBeVisible();
  await expect(chat(ravi.page).getByText('mine, sorry')).toHaveCount(1);
});

test('a reaction flies over everyone’s film, with the name of who sent it', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await asha.page.getByRole('button', { name: 'Reactions', exact: true }).click();
  // It's gone in a few seconds, so both are watched from before it starts.
  const seen = Promise.all(
    [asha, ravi].map(({ page }) =>
      page.locator('[data-stage]').getByText(asha.name, { exact: true }).waitFor({ state: 'visible' }),
    ),
  );
  await asha.page.locator('[data-emoji-row]').getByRole('button', { name: '😱', exact: true }).click();
  await seen;
});

test('everybody can use the room in the middle of a call and a chat', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await write(asha.page, 'the colours in this one');
  await write(ravi.page, 'NO WAY');
  await chat(asha.page).getByText('NO WAY').hover();
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  await circle(asha.page, ravi.name, 'camera off$').click();
  // A line of chat is lower than a thumb, and so is the button at the end of it.
  const problems = (await problemsOn(asha.page)).filter((one) => !one.where.includes('React to this message'));
  expect(problems).toEqual([]);
});

test('a second device is asked what it is for, and is still the same person [Q-104]', async ({ person }) => {
  const asha = await person('asha');
  await comeIn((await asha.makeRoom()).id, asha);
  // Only the one that comes second is asked.
  const phone = await asha.context.newPage();
  await phone.goto(asha.page.url());
  await phone.getByRole('button', { name: 'Companion', exact: true }).click();
  await expect(phone.getByRole('region', { name: 'Use this device as a companion' })).toHaveCount(0);
  await write(phone, 'from my other hand');
  await expect(chat(asha.page).getByText('from my other hand')).toBeVisible();
  await asha.page
    .getByRole('main')
    .getByRole('button', { name: /^Film night/ })
    .click();
  const people = asha.page.getByRole('list', { name: 'People here' }).getByRole('listitem');
  await expect(people).toHaveCount(1);
  await expect(people).toContainText('On two devices');
});
