-- People a room's owner added by username: they can open the room whatever its
-- level, private included, and it's on their own pages. The owner takes them
-- off again.
CREATE TABLE room_people (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX room_people_user ON room_people(user_id);
