-- What a zip link holds (src/zips.js): its videos, listed from the end of the file and kept here.
CREATE TABLE zips (
  id TEXT PRIMARY KEY,                    -- the first bytes of the link's hash, so the same link is one zip
  url TEXT NOT NULL,
  name TEXT NOT NULL,
  files TEXT NOT NULL,                    -- JSON: [{ n, name, size, csize, method, offset, nl }]
  listed_at INTEGER NOT NULL
);
CREATE INDEX zips_url ON zips(url);
