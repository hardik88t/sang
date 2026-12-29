import { integer, text } from 'drizzle-orm/sqlite-core';

/** Milliseconds since 1970. */
export const at = (name: string) => integer(name, { mode: 'number' });
export const level = () => text('visibility', { enum: ['public', 'unlisted', 'private'] }).notNull();
