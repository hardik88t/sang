-- The zip's own size, for the limit on what Sang copies (src/zips.js).
ALTER TABLE zips ADD COLUMN size INTEGER NOT NULL DEFAULT 0;
