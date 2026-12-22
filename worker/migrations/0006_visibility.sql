-- Who may see a room, a library or a media item:
--   public    every signed-in account sees it listed
--   unlisted  not listed; anyone signed in who has its link can open it
--   private   only its owner
-- Rooms that already exist keep working by their link (unlisted), and what's
-- in libraries and Your media belongs to whoever added it (private).
ALTER TABLE rooms ADD COLUMN visibility TEXT NOT NULL DEFAULT 'unlisted' CHECK (visibility IN ('public', 'unlisted', 'private'));
ALTER TABLE libraries ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'unlisted', 'private'));
ALTER TABLE media ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'unlisted', 'private'));

-- The random part of a library's or an item's link (a room's own id is random).
ALTER TABLE libraries ADD COLUMN share_key TEXT;
ALTER TABLE media ADD COLUMN share_key TEXT;
UPDATE libraries SET share_key = lower(hex(randomblob(12)));
UPDATE media SET share_key = lower(hex(randomblob(12)));
CREATE UNIQUE INDEX libraries_share ON libraries(share_key);
CREATE UNIQUE INDEX media_share ON media(share_key);

-- What each account has opened by link, so an unlisted room, library or item
-- stays on that account's own pages. It gives no access by itself: something
-- made private again is out of reach whatever is written here.
CREATE TABLE opened (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                     -- room, library, media
  item_id TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, item_id)
);

-- Whoever is in a room right now has its link already.
INSERT OR IGNORE INTO opened (user_id, kind, item_id, opened_at)
  SELECT u.id, 'room', r.id, r.last_used_at
  FROM rooms r, json_each(CASE WHEN json_valid(r.active_names) THEN r.active_names ELSE '[]' END) n
  JOIN users u ON u.username = n.value
  WHERE u.id <> r.owner_id;
