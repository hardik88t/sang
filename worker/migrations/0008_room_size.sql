-- How many people a room holds, chosen by whoever made it. NULL: no limit of
-- its own, so only the site's (maxPeople) counts. 2 is a couple's room.
ALTER TABLE rooms ADD COLUMN max_people INTEGER;
