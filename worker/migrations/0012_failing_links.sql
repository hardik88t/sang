-- How many times in a row a video's link didn't open, for the note in the Library.
ALTER TABLE media ADD COLUMN fails INTEGER NOT NULL DEFAULT 0;
ALTER TABLE media ADD COLUMN failed_at INTEGER NOT NULL DEFAULT 0;
