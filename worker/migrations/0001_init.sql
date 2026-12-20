-- Accounts, sessions and rooms for the hosted Sang. A room's live state
-- (film, clock, chat, people) lives in its Durable Object, not here.
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,          -- lowercase
  pass_hash TEXT NOT NULL,                -- PBKDF2-SHA-256, base64
  salt TEXT NOT NULL,                     -- 16 random bytes, base64
  iterations INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',      -- 'admin' or 'user'
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie's token; the token itself is never stored
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE rooms (
  id TEXT PRIMARY KEY,                    -- the slug in /r/<id>; random enough to be the invite
  name TEXT NOT NULL,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);

-- Wrong passwords, per username and per address, to slow down guessing.
CREATE TABLE login_fails (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  until INTEGER NOT NULL
);
