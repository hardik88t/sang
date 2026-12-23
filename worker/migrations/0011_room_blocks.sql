-- Accounts blocked from a room by its owner (or the admin): they can't open it
-- or see it listed, whatever its level, until they're unblocked.
CREATE TABLE room_blocks (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
