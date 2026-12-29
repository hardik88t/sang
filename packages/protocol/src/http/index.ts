import { admin } from './admin.ts';
import { auth } from './auth.ts';
import { rooms } from './rooms.ts';

export * from './admin.ts';
export * from './auth.ts';
export * from './errors.ts';
export * from './rooms.ts';
export * from './route.ts';

/** Every route there is. Tests walk through it: one without an access case fails. */
export const routes = { auth, admin, rooms };
