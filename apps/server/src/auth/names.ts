// What a new name and a new password may be. Signing in takes whatever was chosen before.

import type { Said } from '@sang/words';

const NEW_NAME = /^[a-z0-9][a-z0-9_.-]{1,23}$/;
// Names that would read as the site itself speaking.
const RESERVED = new Set(
  'admin administrator moderator official root sang sang-beta sang-stable support system'.split(' '),
);

/** Why this can't be a new account's name, or null. */
export function nameProblem(username: string): Said | null {
  if (!NEW_NAME.test(username)) return 'Start the username with a letter or a number';
  return RESERVED.has(username) ? 'That name is kept for Sang itself. Choose another' : null;
}

const SHORTEST = 8;
const LONGEST = 200;
// The first guesses anyone makes, long enough to pass the length rule.
const COMMON = new Set(
  (
    '12345678 123456789 1234567890 87654321 11223344 1q2w3e4r 1qaz2wsx abcd1234 abc12345 asdfghjk football iloveyou ' +
    'password password1 password12 password123 passw0rd princess qwerty12 qwerty123 qwertyui qwertyuiop sunshine ' +
    'superman welcome1 zaq12wsx'
  ).split(' '),
);

/** Why this can't be a new password, or null. */
export function passwordProblem(password: string, username: string): Said | null {
  if (password.length < SHORTEST) return `Use at least ${SHORTEST} characters`;
  if (password.length > LONGEST) return `Use at most ${LONGEST} characters`;
  const plain = password.toLowerCase();
  const easy = COMMON.has(plain) || plain === username || new Set(plain).size < 3;
  return easy ? 'That one is too easy to guess. Choose another' : null;
}
