import { auth } from './auth.ts';
import { films } from './films.ts';
import { library, playlists } from './library.ts';
import { rooms } from './rooms.ts';

export * from './auth.ts';
export * from './errors.ts';
export * from './films.ts';
export * from './library.ts';
export * from './rooms.ts';
export * from './route.ts';

/** Every route there is. Tests walk through it: one without an access case fails. */
export const routes = { auth, films, library, playlists, rooms };
