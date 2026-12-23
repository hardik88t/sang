-- Every video is a media item in its owner's Library, and a playlist (the
-- libraries table) is a collection of them.
-- The YouTube and Drive videos people had already watched become items of
-- their own, private like any new item. This only adds: nothing that exists is
-- changed. Left out are those they already have, alone or inside one of their
-- Drive folders. (Plain links are kept by a room's own short id there, which no
-- longer says where the video is.)
INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key)
  SELECT lower(hex(randomblob(8))), w.user_id, w.kind, w.ref, w.title, '{}', w.updated_at, 'private', lower(hex(randomblob(12)))
  FROM (
    SELECT user_id, title, updated_at,
           CASE WHEN media_key LIKE 'yt:%' THEN 'youtube' ELSE 'drive_file' END AS kind,
           substr(media_key, instr(media_key, ':') + 1) AS ref
    FROM watch_progress
    WHERE (media_key LIKE 'yt:%' AND length(media_key) = 14) OR (media_key LIKE 'drive:%' AND length(media_key) >= 26)
  ) w
  WHERE w.ref NOT GLOB '*[^A-Za-z0-9_-]*'
    AND NOT EXISTS (SELECT 1 FROM media m WHERE m.owner_id = w.user_id AND m.kind = w.kind AND m.ref = w.ref)
    AND NOT (w.kind = 'drive_file' AND EXISTS (
      SELECT 1 FROM media m JOIN drive_folders d ON d.id = m.ref
      WHERE m.owner_id = w.user_id AND m.kind = 'drive_folder' AND instr(d.files, '"' || w.ref || '"') > 0));
