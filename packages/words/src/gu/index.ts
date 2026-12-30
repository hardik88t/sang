// Sang in Gujarati. The left side is the English that stands in the code; both sides have the same holes.
// How it speaks: to તમે, in the words people use every day (રૂમ, ફિલ્મ, ડાઉનલોડ), and "Sang" stays as it's written.
import { admin } from './admin.ts';
import { copies } from './copies.ts';
import { device } from './device.ts';
import { everywhere } from './everywhere.ts';
import { film } from './film.ts';
import { links } from './heard-links.ts';
import { people } from './heard-people.ts';
import { server } from './heard-server.ts';
import { home } from './home.ts';
import { library } from './library.ts';
import { rooms } from './rooms.ts';
import { talk } from './talk.ts';
import { you } from './you.ts';

/** What the page says: `t()`. */
export const page = {
  ...everywhere,
  ...home,
  ...library,
  ...rooms,
  ...talk,
  ...film,
  ...device,
  ...you,
  ...copies,
  ...admin,
};
/** What the server, the rooms and the packages say: `heard()`. */
export const heard = { ...server, ...links, ...people };

export type Page = typeof page;
export type Heard = typeof heard;
