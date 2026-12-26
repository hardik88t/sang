-- A room's own rules, within the admin's switches: a small JSON object, e.g.
-- {"chat":false,"callMax":2}. NULL: it follows the site.
ALTER TABLE rooms ADD COLUMN rules TEXT;
