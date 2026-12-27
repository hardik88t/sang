-- Making a finished copy smaller, when the admin asks (src/copier.js shrink).
ALTER TABLE copies ADD COLUMN shrinking INTEGER;    -- how far along it is, in percent; NULL when it isn't. It plays from its old file meanwhile
ALTER TABLE copies ADD COLUMN from_id TEXT;         -- the copy this one is a smaller copy of
ALTER TABLE copies ADD COLUMN note TEXT;            -- what didn't work last, for the admin
