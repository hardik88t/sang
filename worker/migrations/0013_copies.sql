-- Copies of films in Sang's own storage (an R2 bucket): see src/copies.js.
CREATE TABLE copies (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,                      -- in its address; only people who may play the film get it
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,   -- who it was made for
  title TEXT NOT NULL,
  kind TEXT NOT NULL,                     -- drive_file or link: where it comes from now
  ref TEXT NOT NULL,
  state TEXT NOT NULL,                    -- copying, converting, ready, part (stopped partway, plays up to `duration`), failed
  why TEXT NOT NULL,                      -- people, expires, limited, unplayable or asked
  size INTEGER NOT NULL DEFAULT 0,        -- the whole film's bytes, 0 when its site doesn't say
  got INTEGER NOT NULL DEFAULT 0,         -- bytes copied so far
  pct INTEGER NOT NULL DEFAULT 0,         -- how far along it is, making the MP4 included
  space INTEGER NOT NULL DEFAULT 0,       -- what it counts for in the bucket: set aside while it's made, then what it takes
  file TEXT,                              -- the object that plays, when there is one
  file_size INTEGER NOT NULL DEFAULT 0,
  type TEXT,
  duration REAL,
  print TEXT,                             -- the same for the same file, whatever its link
  error TEXT,
  job TEXT,                               -- what the converter may read and write now (see copyWork)
  keep TEXT NOT NULL DEFAULT 'auto',      -- auto, week, month or forever
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  used_at INTEGER NOT NULL,               -- last played
  expires_at INTEGER                      -- NULL: never, or not made yet
);
CREATE INDEX copies_print ON copies(print);

-- Every link a copy stands in for. The same film added twice is one copy.
CREATE TABLE copy_links (
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  copy_id TEXT NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  PRIMARY KEY (kind, ref)
);
CREATE INDEX copy_links_copy ON copy_links(copy_id);

-- Copies made for a trusted person stay a week, other people's a day.
ALTER TABLE users ADD COLUMN trusted INTEGER NOT NULL DEFAULT 0;
