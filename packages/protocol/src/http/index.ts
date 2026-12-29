import { admin } from './admin.ts';
import { auth } from './auth.ts';
import { films } from './films.ts';
import { kept } from './kept.ts';
import { library, playlists } from './library.ts';
import { rooms } from './rooms.ts';
import { sounds } from './sounds.ts';
import { storage } from './storage.ts';

export * from './admin.ts';
export * from './auth.ts';
export * from './errors.ts';
export * from './films.ts';
export * from './kept.ts';
export * from './library.ts';
export * from './rooms.ts';
export * from './route.ts';
export * from './sounds.ts';
export * from './storage.ts';

/** Every route there is. Tests walk through it: one without an access case fails. */
export const routes = { admin, auth, films, kept, library, playlists, rooms, sounds, storage };
