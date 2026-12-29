// Who may see what on the hosted Sang. Rooms, libraries and media items each
// have an owner and a level:
//
//   public    listed for every signed-in account
//   unlisted  not listed; whoever has the link can open it, and it then stays
//             on their own pages (the `opened` table)
//   private   only the owner. Not even the admin: running the site doesn't
//             open other people's things
//
// A room's owner can also add people by username (the `room_people` table):
// they open it and see it listed at any level, private included. Someone blocked
// from a room (`room_blocks`) can't open it or see it listed at any level.
//
// A private library is still shared in one way: its owner can put it in a room
// of their own, and the people in that room see it there (see libraries.js).
export const LEVELS = ['public', 'unlisted', 'private'];
export const isLevel = (v) => LEVELS.includes(v);

// Can this account open it, having its id or link? Anything but a known open
// level counts as private. `added` and `blocked` come with a room read for this
// account (see isAdded, isBlocked).
export const canOpen = (user, row) => Boolean(user && row && row.blocked !== 1
  && (row.owner_id === user.id || row.visibility === 'public' || row.visibility === 'unlisted' || row.added === 1));

// The account a condition below asks about: its id is parameter number `n`, or
// `n` is the column that has it.
const idOf = (n) => (typeof n === 'number' ? `?${n}` : n);

// Did a room's owner add this account? An SQL condition on rooms alias `r`.
export const isAdded = (r, n = 1) => `EXISTS (SELECT 1 FROM room_people rp WHERE rp.room_id = ${r}.id AND rp.user_id = ${idOf(n)})`;

// Is this account blocked from the room? The same kind of condition.
export const isBlocked = (r, n = 1) => `EXISTS (SELECT 1 FROM room_blocks rb WHERE rb.room_id = ${r}.id AND rb.user_id = ${idOf(n)})`;

// The same question for a list: an SQL condition on table alias `t`. An unlisted
// thing is listed only for those who have opened it, a room also for the people
// added to it and never for someone blocked from it.
export const listedFor = (t, kind, n = 1) => `(${kind === 'room' ? `NOT ${isBlocked(t, n)} AND ` : ''}(${t}.owner_id = ${idOf(n)} OR ${t}.visibility = 'public' OR (${t}.visibility = 'unlisted'`
  + ` AND EXISTS (SELECT 1 FROM opened op WHERE op.user_id = ${idOf(n)} AND op.kind = '${kind}' AND op.item_id = ${t}.id))${kind === 'room' ? ` OR ${isAdded(t, n)}` : ''}))`;

// Can this account see a media item directly, through a playlist it can see,
// or through a playlist shared in a room it has opened (and isn't blocked from)?
export const mediaVisibleFor = (m, n = 1) => `(${listedFor(m, 'media', n)} OR EXISTS (`
  + `SELECT 1 FROM library_items li JOIN libraries l ON l.id = li.library_id `
  + `WHERE li.media_id = ${m}.id AND (${listedFor('l', 'library', n)} OR EXISTS (`
  + `SELECT 1 FROM rooms r JOIN opened o ON o.kind = 'room' AND o.item_id = r.id AND o.user_id = ${idOf(n)} `
  + `WHERE (r.visibility <> 'private' OR ${isAdded('r', n)}) AND NOT ${isBlocked('r', n)} `
  + `AND (l.visibility <> 'private' OR l.owner_id = r.owner_id) `
  + `AND l.id IN (SELECT value FROM json_each(r.libraries))))))`;

export const remember = (env, user, kind, id) => env.DB.prepare(
  'INSERT INTO opened (user_id, kind, item_id, opened_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, kind, item_id) DO UPDATE SET opened_at = excluded.opened_at',
).bind(user.id, kind, id, Date.now()).run();

// One account's note of it, or (no account given) everyone's, once it's gone.
export const forget = (env, kind, id, user = null) => (user
  ? env.DB.prepare('DELETE FROM opened WHERE kind = ? AND item_id = ? AND user_id = ?').bind(kind, id, user.id)
  : env.DB.prepare('DELETE FROM opened WHERE kind = ? AND item_id = ?').bind(kind, id)).run();

export const newShareKey = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const SHARE_KEY = /^[a-f0-9]{24}$/;
