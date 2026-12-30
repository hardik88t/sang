// What a browser test starts from:
//
//   test('two people see the same second [Q-512]', async ({ world, person }) => {
//     const film = world.films.add('a.mp4', makeFilm('one minute').file);
//     const asha = await person('asha');
//     const ravi = await person('ravi', { line: FAR });
//
// Everybody gets a name of their own in each test, so tests share one server and don't meet.
import { test as base, devices, expect } from '@playwright/test';
import { type Beta, SANG, startBeta } from './beta.ts';
import { Drive } from './drive.ts';
import { FilmSite } from './films.ts';
import { Internet } from './internet.ts';
import { GOOD, Line, type LineShape } from './line.ts';
import { Person } from './person.ts';
import { addTv } from './tv.ts';
import { YouTube } from './youtube.ts';

export { expect };

export interface World {
  internet: Internet;
  beta: Beta;
  /** A site any page may play from. */
  films: FilmSite;
  drive: Drive;
  youtube: YouTube;
}

export interface PersonOptions {
  /** How good their connection is. */
  line?: LineShape;
  /** The size of their screen, when it isn't the one the test runs for. */
  on?: 'phone' | 'laptop';
  role?: 'admin' | 'user';
  /** False: nothing stays on their device, as in some private windows. Every request then leaves the page itself, where
      `page.route` can answer it. */
  keeps?: boolean;
  /** Has an account, and isn't signed in: `person.password`. */
  signedOut?: boolean;
  /** What their browser asks for, `gu-IN`. English when nothing is said. */
  language?: string;
}

export const PHONE = devices['Pixel 7'];
export const LAPTOP = devices['Desktop Chrome'];

let count = 0;

export const test = base.extend<
  { person: (name: string, options?: PersonOptions) => Promise<Person> },
  { world: World }
>({
  world: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads what a fixture needs from its first argument.
    async ({}, use) => {
      const internet = new Internet();
      const films = new FilmSite('films.test');
      internet.site(films.host, films.answer);
      const drive = new Drive(internet, SANG);
      const youtube = new YouTube(internet);
      addTv(internet);
      const beta = await startBeta(internet, { DRIVE_KEY: drive.key, YOUTUBE_KEY: youtube.key });
      await use({ internet, beta, films, drive, youtube });
      await beta.close();
      internet.close();
    },
    { scope: 'worker' },
  ],

  person: async (
    { browser, world, contextOptions, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor },
    use,
    info,
  ) => {
    const people: Person[] = [];
    await use(async (name, { line: shape = GOOD, on, role, keeps = true, signedOut, language } = {}) => {
      const line = await new Line(() => world.internet.connect(), shape).open();
      const screen = on
        ? deviceOptions(on === 'phone' ? PHONE : LAPTOP)
        : { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor };
      const context = await browser.newContext({
        ...contextOptions,
        ...screen,
        proxy: line.proxy,
        ignoreHTTPSErrors: true,
        serviceWorkers: keeps ? 'allow' : 'block',
        ...(language && { locale: language }),
      });
      const person = new Person(`${name}${++count}w${info.workerIndex}`, context, await context.newPage(), line);
      people.push(person);
      if (signedOut) await person.signUp();
      else await person.signIn(role);
      return person;
    });
    for (const { context, line } of people) {
      await context.close();
      await line.close();
    }
    world.films.reset();
    const strangers = [...world.internet.strangers];
    world.internet.strangers.clear();
    // Something in Sang asks for an address of the real internet, which a test has to answer: `internet.site`.
    expect(strangers, 'addresses no test answers for').toEqual([]);
  },
});

function deviceOptions({
  viewport,
  userAgent,
  isMobile,
  hasTouch,
  deviceScaleFactor,
}: (typeof devices)[string] & object) {
  return { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor };
}
