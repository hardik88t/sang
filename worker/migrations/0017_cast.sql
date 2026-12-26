-- Links a TV plays a film by (src/cast.js). A TV isn't signed in, so each one is
-- good for one film, for a while, and only as long as its owner may play it.
CREATE TABLE cast_links (
  token_hash TEXT PRIMARY KEY,            -- the link's token is never stored
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                     -- copy, zip or drive
  ref TEXT NOT NULL,                      -- its path on Sang, or the Drive file's id
  expires_at INTEGER NOT NULL
);
CREATE INDEX cast_links_user ON cast_links(user_id);
