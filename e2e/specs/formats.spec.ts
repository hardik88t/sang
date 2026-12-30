// Films a browser can't play by itself. It plays their picture without a sound, shows black, or nothing at all, and
// rarely says so: Sang looks inside the film and hands it over in another way, or says what's wrong.
import { readFile, stat } from 'node:fs/promises';
import { type FilmName, makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import { apart, film, filmProblems, openAdd, pressLine, putOn, runsPast, second, wake } from '../kit/watching.ts';

const TYPES = { mp4: 'video/mp4', mkv: 'video/x-matroska', ts: 'video/mp2t' };
const link = (world: World, name: FilmName) => {
  const { file, box = 'mp4' } = makeFilm(name);
  return world.films.add(`Night-ferry.${box}`, file, TYPES[box]);
};

async function roomWith(people: Person[], address: string) {
  const [first] = people;
  if (!first) throw new Error('Nobody');
  const { id } = await first.makeRoom();
  await Promise.all(people.map((who) => who.open(`/r/${id}`)));
  await putOn(first, address);
}
const heard = async ({ page }: Person) => (await film(page)).sound;

for (const name of ['MKV with AC-3', 'MKV with DTS', 'MP4 with AC-3', 'TS file'] satisfies FilmName[])
  test(`${name}: plays with its sound, together, also after a jump [Q-489]`, async ({ world, person }) => {
    const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
    await roomWith([asha, ravi], link(world, name));
    await runsPast(1, asha.page, ravi.page);
    for (const who of [asha, ravi]) await expect.poll(() => heard(who)).toBeGreaterThan(0);
    await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);

    await wake(ravi.page);
    await pressLine(ravi.page, 0.6);
    const { seconds } = makeFilm(name);
    for (const { page } of [asha, ravi]) await expect.poll(() => second(page)).toBeGreaterThan(seconds * 0.6);
    const before = await heard(asha);
    await expect.poll(() => heard(asha)).toBeGreaterThan(before);
    await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
  });

// Without a device that saves the film, the player asks its site itself.
test('back near its beginning, once all of its end is here', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { seconds } = makeFilm('MKV with AC-3');
  await roomWith([asha], link(world, 'MKV with AC-3'));
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await wake(page);
  await pressLine(page, 0.8);
  const missing = () =>
    page.locator('[data-film] video').evaluate((el) => {
      const { buffered, duration } = el as HTMLVideoElement;
      return buffered.length ? duration - buffered.end(buffered.length - 1) : duration;
    });
  await expect.poll(() => second(page)).toBeGreaterThan(seconds * 0.8);
  await expect.poll(missing).toBeLessThan(0.5);

  await wake(page);
  await pressLine(page, 0.1);
  await expect.poll(() => second(page)).toBeLessThan(seconds / 2);
  await expect.poll(() => second(page)).toBeGreaterThan(seconds * 0.1 + 1);
});

test('no part of such a film is fetched twice', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const asked: number[][] = [];
  asha.page.on('request', (request) => {
    const range = /bytes=(\d+)-(\d+)/.exec(request.headers().range ?? '');
    if (request.url().includes('Night-ferry') && range) asked.push([Number(range[1]), Number(range[2])]);
  });
  await roomWith([asha], link(world, 'MKV with AC-3'));
  await expect.poll(() => second(asha.page)).toBeGreaterThan(5);
  asked.sort(([a = 0], [b = 0]) => a - b);
  expect(asked.length).toBeGreaterThan(1);
  for (const [i, [from = 0]] of asked.entries()) if (i) expect(from).toBeGreaterThan(asked[i - 1]?.[1] ?? 0);
});

test('its site hangs up halfway: the film goes on', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const address = link(world, 'MKV with AC-3');
  let cuts = 0;
  world.films.trouble = ({ from }) => (from > 200_000 && cuts++ < 2 ? { kind: 'breaks', after: 50_000 } : undefined);
  await roomWith([asha], address);
  await expect.poll(() => second(asha.page)).toBeGreaterThan(1);
  await wake(asha.page);
  await pressLine(asha.page, 0.7);
  await expect.poll(() => second(asha.page)).toBeGreaterThan(44);
  expect(cuts).toBeGreaterThan(1);
});

test('starts with the first seconds of its sound, on a slow connection too', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const { file } = makeFilm('heavy MKV with five channels');
  const { size } = await stat(file);
  // Its first four seconds come and then nothing more. Where its parts are is said at its end.
  const come = size / 5;
  world.films.trouble = ({ from }) =>
    from < size / 2 ? { kind: 'stops', after: Math.max(0, Math.round(come - from)) } : undefined;
  await roomWith([asha], link(world, 'heavy MKV with five channels'));
  await expect.poll(() => second(asha.page)).toBeGreaterThan(1);
  expect(await heard(asha)).toBeGreaterThan(0);
});

test('a jump gives up what is still on its way from the old place', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  const { file, seconds } = makeFilm('heavy MKV with five channels');
  const { size } = await stat(file);
  const come = size / 5;
  world.films.trouble = ({ from }) =>
    from < size / 3 ? { kind: 'stops', after: Math.max(0, Math.round(come - from)) } : undefined;
  await roomWith([asha], link(world, 'heavy MKV with five channels'));
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await wake(page);
  // Sooner than a silent connection is given up by itself.
  const givenUp = page.waitForEvent('requestfailed', {
    predicate: (request) => /Night-ferry/.test(request.url()),
    timeout: 3_000,
  });
  await pressLine(page, 0.6);
  await givenUp;
  await expect.poll(() => second(page)).toBeGreaterThan(seconds * 0.6);
  expect(await heard(asha)).toBeGreaterThan(0);
});

test('a picture nothing here can show: says what it is, and lets them pick another', async ({ world, person }) => {
  const asha = await person('asha');
  await roomWith([asha], link(world, 'MKV with HEVC'));
  await expect(asha.page.getByText(/This film’s picture is H\.265 \(HEVC\)/)).toBeVisible();
  await expect(asha.page.getByRole('button', { name: 'Pick another' })).toBeVisible();
  expect(await filmProblems(asha.page)).toEqual([]);
});

test('a sound nothing here can play: the picture plays, and Sang says why it’s quiet', async ({ world, person }) => {
  const asha = await person('asha');
  await roomWith([asha], link(world, 'MKV with TrueHD'));
  await expect(asha.page.getByText('can’t play this film’s sound: it’s Dolby TrueHD')).toBeVisible();
  await expect.poll(() => second(asha.page)).toBeGreaterThan(1);
});

test('on a site that lets only players in, a film starts soon, and Sang says that its sound is missing', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  world.films.trouble = () => ({ kind: 'shut' });
  await roomWith([asha], link(world, 'MKV with AC-3'));
  await expect(asha.page.getByText('There’s no sound. This film may have none')).toBeVisible();
  await expect.poll(() => second(asha.page)).toBeGreaterThan(1);
});

test('an MKV from this device reaches a friend', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((who) => who.open(`/r/${id}`)));
  await openAdd(asha.page);
  await asha.page.getByLabel('A film from this device').setInputFiles({
    name: 'Holiday.mkv',
    mimeType: TYPES.mkv,
    buffer: await readFile(makeFilm('MKV with AC-3').file),
  });
  await expect.poll(async () => (await film(ravi.page)).width, { timeout: 15_000 }).toBeGreaterThan(100);
  await expect.poll(() => heard(asha)).toBeGreaterThan(0);
  const sound = () =>
    ravi.page.evaluate(() => {
      const { srcObject } = document.querySelector<HTMLVideoElement>('[data-film] video') ?? {};
      return (
        srcObject instanceof MediaStream && srcObject.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted)
      );
    });
  await expect.poll(sound).toBe(true);
});
