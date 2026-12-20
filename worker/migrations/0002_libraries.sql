-- Libraries: a name over shared Google Drive folders. Rooms pick the ones
-- they use (rooms.libraries: a JSON list of ids, or NULL for all of them).
CREATE TABLE libraries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sources TEXT NOT NULL DEFAULT '[]',     -- [{ "drive": "<folder id>" }]
  hidden TEXT NOT NULL DEFAULT '[]',      -- films not shown in rooms ("drive:<file id>")
  created_at INTEGER NOT NULL
);

-- What's in each shared Drive folder, as last listed.
CREATE TABLE drive_folders (
  id TEXT PRIMARY KEY,                    -- the Drive folder's id
  name TEXT NOT NULL,
  files TEXT NOT NULL,                    -- [{ id, name, rel, size, type, version, duration }]
  listed_at INTEGER NOT NULL
);

ALTER TABLE rooms ADD COLUMN libraries TEXT;
