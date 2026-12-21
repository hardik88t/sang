-- Media items and the libraries that hold them.
-- A media item is anything you can add: a shared Drive folder (a collection
-- of videos), one Drive video, a YouTube video or a plain video link. An item
-- in no library is private to whoever added it. A library holds items in
-- order, and the same item can sit in several libraries.
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                     -- drive_folder, drive_file, youtube, link
  ref TEXT NOT NULL,                      -- folder id, file id, video id or the link
  title TEXT NOT NULL,
  info TEXT NOT NULL DEFAULT '{}',        -- { size, version } for a Drive video
  created_at INTEGER NOT NULL
);
CREATE INDEX media_owner ON media(owner_id, created_at DESC);

CREATE TABLE library_items (
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (library_id, media_id)
);
CREATE INDEX library_items_media ON library_items(media_id);

-- The Drive folders libraries already had become items in those libraries.
INSERT INTO media (id, owner_id, kind, ref, title, info, created_at)
  SELECT 'm-' || l.id || '-' || j.key, l.owner_id, 'drive_folder', json_extract(j.value, '$.drive'),
         COALESCE((SELECT d.name FROM drive_folders d WHERE d.id = json_extract(j.value, '$.drive')), 'Drive folder'),
         '{}', l.created_at
  FROM libraries l, json_each(l.sources) j
  WHERE json_extract(j.value, '$.drive') IS NOT NULL;

INSERT INTO library_items (library_id, media_id, position, added_at)
  SELECT l.id, 'm-' || l.id || '-' || j.key, j.key, l.created_at
  FROM libraries l, json_each(l.sources) j
  WHERE json_extract(j.value, '$.drive') IS NOT NULL;
