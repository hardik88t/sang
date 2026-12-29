// Every page: usable by everybody, in the dark and in the light, and light to load.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { problemsOn } from '../kit/access.ts';
import { SLOW_4G } from '../kit/line.ts';
import type { Person } from '../kit/person.ts';
import { expect, test } from '../kit/test.ts';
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
}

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
    script: 150,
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
    script: 195,
  },
  {
    name: 'You',
    path: () => '/you',
    ready: (page) => page.getByRole('button', { name: 'Sign out' }).waitFor(),
    script: 165,
  },
  {
    name: 'Settings',
    path: () => '/you/settings',
    ready: (page) => page.getByRole('heading', { name: 'Settings' }).waitFor(),
    script: 165,
  },
  {
    name: 'A room',
    path: async (visitor) => `/r/${(await visitor.makeRoom()).id}`,
    ready: (page) => page.getByRole('heading', { name: 'Film night' }).waitFor(),
    script: 250,
  },
  {
    name: 'Account',
    path: () => '/you/account',
    ready: (page) => page.getByText('This device').waitFor(),
    script: 170,
  },
  {
    name: 'Admin',
    role: 'admin',
    path: () => '/admin',
    ready: (page) => page.getByRole('button', { name: 'Invite', exact: true }).waitFor(),
    script: 175,
  },
  {
    name: 'What admins did',
    role: 'admin',
    path: async (admin) => {
      await admin.call(routes.admin.invite, {});
      return '/admin/log';
    },
    ready: (page) => page.getByText('made an invite link').first().waitFor(),
    script: 170,
  },
  {
    name: 'A page that isn’t there',
    path: () => '/nowhere',
    ready: (page) => page.getByRole('heading').first().waitFor(),
    script: 135,
  },
];

for (const { name, signedOut, role, path, ready, script } of PLACES) {
  for (const colorScheme of ['dark', 'light'] as const) {
    test(`${name}, ${colorScheme}: everybody can use it`, async ({ person }) => {
      const asha = await person('asha', { signedOut, ...(role && { role }) });
      await asha.page.emulateMedia({ colorScheme });
      await asha.open(await path(asha));
      await ready(asha.page);
      expect(await problemsOn(asha.page)).toEqual([]);
    });
  }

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
    expect(load.script, 'kB of script').toBeLessThanOrEqual(script);
    expect(load.shift, 'things jumping about').toBeLessThanOrEqual(0.05);
  });
}
