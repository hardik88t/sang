// Every page: usable by everybody, in the dark and in the light, and light to load.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { problemsOn } from '../kit/access.ts';
import { SLOW_4G } from '../kit/line.ts';
import type { Person } from '../kit/person.ts';
import { expect, test } from '../kit/test.ts';
import { settled } from '../kit/watching.ts';
import { measureLoad } from '../measure/load.ts';

interface Place {
  name: string;
  signedOut?: boolean;
  role?: 'admin';
  path: (visitor: Person) => string | Promise<string>;
  /** What makes the page usable. */
  ready: (page: Page) => Promise<unknown>;
  /** Kilobytes of script it may ask for before that, zipped. */
  script: number;
  /** A film starts with it, and the worker that saves films with the film: on a slow phone that can be just before the page
      is up. No other page starts one that early. */
  film?: boolean;
}

/** A Library with something in it. The film itself isn't there: these pages show it anyway. */
async function stock(visitor: Person) {
  const { videos } = await visitor.call(routes.library.add, { links: [FILM], title: 'Harbour', anyway: true });
  const keys = videos.map((video) => video.key);
  const { id } = await visitor.call(routes.playlists.create, { name: 'Evenings', keys });
  return { video: keys[0], playlist: id };
}
const FILM = 'https://films.test/harbour.mp4';

const PLACES: Place[] = [
  {
    name: 'Sign in',
    signedOut: true,
    path: () => '/signin',
    ready: (page) => page.getByRole('button', { name: 'Sign in' }).waitFor(),
    // Set at 120 before the design and passwords were in. React and the router alone are 90.
    script: 140,
  },
  {
    name: 'Home',
    path: () => '/',
    ready: (page) => page.getByRole('button', { name: 'New room' }).waitFor(),
    script: 160,
  },
  {
    name: 'Rooms',
    path: async (visitor) => (await visitor.makeRoom()) && '/rooms',
    ready: (page) => page.getByRole('main').getByText('Film night').first().waitFor(),
    script: 150,
  },
  {
    name: 'A room’s details',
    path: async (visitor) => `/rooms/${(await visitor.makeRoom()).id}`,
    ready: (page) => page.getByRole('heading', { name: 'Film night' }).waitFor(),
    script: 165,
  },
  {
    name: 'You',
    path: () => '/you',
    ready: (page) => page.getByRole('button', { name: 'Sign out' }).waitFor(),
    script: 160,
  },
  {
    name: 'Settings',
    path: () => '/you/settings',
    ready: (page) => page.getByRole('heading', { name: 'Settings' }).waitFor(),
    script: 175,
  },
  {
    name: 'Downloads',
    path: () => '/you/downloads',
    ready: (page) => page.getByRole('link', { name: 'Pick a film' }).waitFor(),
    // The part that looks at what's on the device is 45 of these. It isn't waited for on any other page.
    script: 210,
  },
  {
    name: 'Library',
    path: async (visitor) => {
      await stock(visitor);
      return '/library?tab=videos';
    },
    ready: (page) => page.getByRole('link', { name: 'Harbour' }).waitFor(),
    script: 165,
  },
  {
    name: 'A playlist',
    path: async (visitor) => `/playlist/${(await stock(visitor)).playlist}`,
    ready: (page) => page.getByRole('button', { name: 'Play all' }).waitFor(),
    script: 165,
  },
  {
    name: 'A video',
    path: async (visitor) => `/video/${(await stock(visitor)).video}`,
    ready: (page) => page.getByRole('button', { name: 'Watch in a room' }).waitFor(),
    script: 175,
  },
  {
    name: 'A room',
    path: async (visitor) => `/r/${(await visitor.makeRoom()).id}`,
    ready: (page) => page.getByRole('heading', { name: 'Film night' }).waitFor(),
    script: 225,
  },
  {
    name: 'Watching alone',
    path: async (visitor) => `/watch/${(await stock(visitor)).video}`,
    ready: (page) => page.getByRole('heading', { name: 'Harbour', level: 1 }).waitFor(),
    // The page is the room here, so it checks what's said in it as the server does.
    script: 215,
    film: true,
  },
  {
    name: 'Account',
    path: () => '/you/account',
    ready: (page) => page.getByText('This device').waitFor(),
    script: 165,
  },
  {
    name: 'Admin',
    role: 'admin',
    path: () => '/admin',
    ready: (page) => page.getByRole('button', { name: 'Invite', exact: true }).waitFor(),
    script: 170,
  },
  {
    name: 'What admins did',
    role: 'admin',
    path: async (admin) => {
      await admin.call(routes.admin.invite, {});
      return '/admin/log';
    },
    ready: (page) => page.getByText('made an invite link').first().waitFor(),
    script: 165,
  },
  {
    name: 'Storage',
    role: 'admin',
    path: () => '/admin/storage',
    ready: (page) => page.getByRole('button', { name: 'Clean up' }).waitFor(),
    script: 170,
  },
  {
    name: 'A page that isn’t there',
    path: () => '/nowhere',
    ready: (page) => page.getByRole('heading').first().waitFor(),
    script: 130,
  },
];

for (const { name, signedOut, role, path, ready, script, film } of PLACES) {
  test(`${name}: everybody can use it, in the light and in the dark`, async ({ person }) => {
    const asha = await person('asha', { signedOut, ...(role && { role }) });
    const { page } = asha;
    await page.emulateMedia({ colorScheme: 'light' });
    await asha.open(await path(asha));
    await ready(page);
    for (const colorScheme of ['light', 'dark'] as const) {
      // The page follows the device while it's open.
      await page.emulateMedia({ colorScheme });
      await expect(page.locator(`html[data-theme=${colorScheme}]`)).toBeAttached();
      await settled(page);
      expect(await problemsOn(page), `in the ${colorScheme}`).toEqual([]);
    }
  });

  test(`${name}: comes up fast on a slow phone`, async ({ person, isMobile }, info) => {
    test.skip(!isMobile, 'Phones are where it hurts');
    const asha = await person('asha', { signedOut, ...(role && { role }) });
    const address = `https://sang.test${await path(asha)}`;
    asha.line.shape = SLOW_4G;
    const load = await measureLoad(asha.context, address, ready);
    info.annotations.push({ type: 'load', description: JSON.stringify(load) });
    console.info(name, JSON.stringify(load));
    expect(load.up, 'the page says when it is up').toBeGreaterThan(0);
    expect(load.late, 'asked for one after the other: see apps/web/vite/firstLoad.ts').toEqual([]);
    if (!film) expect(load.workers, 'workers started before the page was up').toEqual([]);
    expect(load.script, 'kB of script').toBeLessThanOrEqual(script);
    expect(load.shift, 'things jumping about').toBeLessThanOrEqual(0.05);
  });
}

test('an address below a page that is there says so inside Sang’s own frame', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/library/nowhere');
  await page.getByRole('main').getByRole('link', { name: 'Go home' }).waitFor();
  expect(await problemsOn(page)).toEqual([]);
});
