-- A playlist is one of two things: someone's own list of videos, or a copy that
-- follows one source (a shared Drive folder or a YouTube playlist). Which one it
-- is shows in what it holds: a playlist whose only item is a source follows it.
-- So a playlist that already held just one Drive folder needs no change, and
-- one that held a folder among videos keeps both.

-- What's in each YouTube playlist, as last listed.
CREATE TABLE youtube_playlists (
  id TEXT PRIMARY KEY,                    -- the YouTube playlist's id
  name TEXT NOT NULL,
  videos TEXT NOT NULL,                   -- [{ id, title }]
  partial TEXT,                           -- why only the newest are listed (sources.js), or NULL
  listed_at INTEGER NOT NULL
);

-- A Drive folder that sat in someone's Library outside any playlist becomes a
-- playlist of its own, for the same people as before: same owner, same level,
-- same link, and still on the pages of whoever had opened it.
CREATE TABLE moving AS
  SELECT m.id AS media_id, 'folder-' || lower(hex(randomblob(6))) AS library_id
  FROM media m
  WHERE m.kind = 'drive_folder' AND NOT EXISTS (SELECT 1 FROM library_items li WHERE li.media_id = m.id);

INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at, visibility, share_key)
  SELECT v.library_id, COALESCE(NULLIF(trim(substr(m.title, 1, 40)), ''), 'Drive folder'), m.owner_id, '[]', '[]', m.created_at, m.visibility,
         COALESCE(m.share_key, lower(hex(randomblob(12))))
  FROM moving v JOIN media m ON m.id = v.media_id;

INSERT INTO library_items (library_id, media_id, position, added_at)
  SELECT v.library_id, m.id, 0, m.created_at FROM moving v JOIN media m ON m.id = v.media_id;

UPDATE opened SET kind = 'library', item_id = (SELECT library_id FROM moving WHERE media_id = opened.item_id)
  WHERE kind = 'media' AND item_id IN (SELECT media_id FROM moving);

UPDATE media SET visibility = 'private' WHERE id IN (SELECT media_id FROM moving);

DROP TABLE moving;
