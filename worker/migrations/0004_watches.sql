-- Ephemeral Watches + live room summary cache (0 Durable Object wakeups on Home load)
-- and cross-device per-user Continue Watching progress.
ALTER TABLE rooms ADD COLUMN pinned INTEGER NOT NULL DEFAULT 1;
ALTER TABLE rooms ADD COLUMN active_people INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN active_names TEXT NOT NULL DEFAULT '[]';
ALTER TABLE rooms ADD COLUMN watching TEXT;
ALTER TABLE rooms ADD COLUMN watching_thumb TEXT;
ALTER TABLE rooms ADD COLUMN playing INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS watch_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_key TEXT NOT NULL,
  title TEXT NOT NULL,
  position INTEGER NOT NULL,
  duration INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, media_key)
);
CREATE INDEX IF NOT EXISTS watch_progress_recent ON watch_progress(user_id, updated_at DESC);
