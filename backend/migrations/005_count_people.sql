-- What max_views limits:
--   opens     every open
--   browsers  each browser once, no login needed
--   accounts  each confirmed account once
ALTER TABLE links ADD COLUMN count_by VARCHAR(10) NOT NULL DEFAULT 'opens' CHECK (count_by IN ('opens', 'browsers', 'accounts'));
ALTER TABLE links ADD COLUMN viewer_count INTEGER NOT NULL DEFAULT 0;
-- A last line of defence: even a bug in the code cannot let in one person too many.
ALTER TABLE links ADD CONSTRAINT within_people_limit CHECK (count_by = 'opens' OR max_views IS NULL OR viewer_count <= max_views);

-- viewer is a hash that differs for every link, so these rows cannot show that one person opened two links.
CREATE TABLE link_viewers (
    link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    viewer CHAR(64) NOT NULL,
    PRIMARY KEY (link_id, viewer)
);
