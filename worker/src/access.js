// Who may see what on the hosted Sang. Rooms, libraries and media items each
// have an owner and a level:
//
//   public    listed for every signed-in account
//   unlisted  not listed; whoever has the link can open it, and it then stays
//             on their own pages (the `opened` table)
//   private   only the owner. Not even the admin: running the site doesn't
//             open other people's things
//
// A private library is still shared in one way: its owner can put it in a room
// of their own, and the people in that room see it there (see libraries.js).
export const LEVELS = ['public', 'unlisted', 'private'];
export const isLevel = (v) => LEVELS.includes(v);

// Can this account open it, having its id or link? Anything but a known open
// level counts as private.
export const canOpen = (user, row) => Boolean(user && row
  && (row.owner_id === user.id || row.visibility === 'public' || row.visibility === 'unlisted'));

// The same question for a list: an SQL condition on table alias `t`, with the
// account's id as parameter number `n`. An unlisted thing is listed only for
// those who have opened it.
export const listedFor = (t, kind, n = 1) => `(${t}.owner_id = ?${n} OR ${t}.visibility = 'public' OR (${t}.visibility = 'unlisted'`
  + ` AND EXISTS (SELECT 1 FROM opened op WHERE op.user_id = ?${n} AND op.kind = '${kind}' AND op.item_id = ${t}.id)))`;

export const remember = (env, user, kind, id) => env.DB.prepare(
  'INSERT INTO opened (user_id, kind, item_id, opened_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, kind, item_id) DO UPDATE SET opened_at = excluded.opened_at',
).bind(user.id, kind, id, Date.now()).run();

// One account's note of it, or (no account given) everyone's, once it's gone.
export const forget = (env, kind, id, user = null) => (user
  ? env.DB.prepare('DELETE FROM opened WHERE kind = ? AND item_id = ? AND user_id = ?').bind(kind, id, user.id)
  : env.DB.prepare('DELETE FROM opened WHERE kind = ? AND item_id = ?').bind(kind, id)).run();

export const newShareKey = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const SHARE_KEY = /^[a-f0-9]{24}$/;
