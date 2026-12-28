-- Uploaded separate audio tracks attached to a media item (stored in R2 under audio/).
-- Works for YouTube, Drive, zip, and direct link items even when the video itself isn't copied.
CREATE TABLE media_audio_tracks (
  id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  file_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX media_audio_tracks_media ON media_audio_tracks(media_id, created_at);
CREATE INDEX media_audio_tracks_owner ON media_audio_tracks(owner_id);
