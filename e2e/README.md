# Browser tests

What people do with Sang, in real browsers, against the built page and the real Worker (rooms, database and storage
included). Several people share a room, on a phone's or a laptop's screen, on a good line, a far one or none.

```
pnpm build                                   the page the tests open
pnpm test:browser                            everything, both screens
pnpm test:browser room --project phone       one file, one screen
pnpm test:browser room --headed --debug      watch it
node e2e/part.ts phone 2/7                   the second of the seven parts GitHub makes of the phone's tests
```

Needs `ffmpeg` and `openssl`, and Chrome. Films and a certificate are made on first use and kept in `e2e/.cache`.
A test picks one of the films in `kit/film.ts`; add one there only when none will do.

## Writing one

```ts
import { FAR } from '../kit/line.ts';
import { expect, test } from '../kit/test.ts';

test('a friend far away sees who is here [Q-000]', async ({ world, person }) => {
  const asha = await person('asha');
  const ravi = await person('ravi', { line: FAR, on: 'phone' });
  const { id } = await asha.makeRoom();
  await ravi.open(`/r/${id}`);
  ravi.line.set('cut'); // 'silent' keeps the connection open and says nothing; 'open' brings it back
  await world.beta.sleep(id); // the room forgets everything it didn't write down
```

- **Say which behaviour it holds**: put the id from `docs/behaviours.json` in the title. `pnpm behaviours` lists the ones
  no test holds yet.
- **Find things as people do**: by role and name. A control that can't be found that way needs a name, not a test id.
- **Wait for what should happen**, never for time.
- **Everybody has their own name in every test**, and tests share one server. Look for your people, not for "nobody else".
- A rule of a room, a calculation or a route belongs in the faster tests: `packages/*/test`, `apps/server/test`.

## The internet of a test

Nothing leaves the machine. `kit/internet.ts` answers for every address, over https as live, so secure cookies, the service
worker, the camera and the content policy behave as they do for people. A test that asked for an address no stand-in knows
fails, and says which.

| | |
| --- | --- |
| `world.films` | a film site. `add('a.mp4', makeFilm('one minute').file)` gives the address; `trouble` makes it stop, break or refuse |
| `world.drive` | Google Drive: folders, files, a tired quota, removed files |
| `world.youtube` | YouTube: its player, its data, a spent quota |
| `kit/tv.ts` | a TV for casting |
| `kit/zip.ts` | zip files |
| `person('asha', { keeps: false })` | a browser that keeps nothing. For a test that answers requests with `page.route`: it doesn't see those of the service worker |
| `person.line` | their connection: `GOOD`, `FAR` (200 ms there and back), `SLOW_4G` |

## Measuring

`measure/instep.ts` writes down which picture each browser shows at which moment, and says how far apart two people are.
`measure/load.ts` says how a page comes up on a slow phone. `kit/access.ts` finds what keeps someone from using a page:
names, contrast, order, and controls too small for a thumb.

Every new page gets a line in `specs/pages.spec.ts`. That checks it in the dark and in the light, and holds its script to a
size. A limit is not raised to make a test pass. A page's code and the answers it starts with are asked for while the main
script is still on its way: they stand in `apps/web/vite/firstLoad.ts`, and the build says so when a page is missing there.

What these can't tell: a real camera and microphone, echo, a real TV, Safari, and how a real phone feels.
