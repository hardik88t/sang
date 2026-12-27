-- Links the admin makes to sign someone in without their password. Each works
-- once; using it deletes the row.
CREATE TABLE login_links (
  token_hash TEXT PRIMARY KEY,            -- SHA-256 of the word in the link; the word itself is never stored
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX login_links_user ON login_links(user_id);
