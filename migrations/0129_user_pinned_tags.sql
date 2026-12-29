-- JSON array of tag names in sidebar order. NULL means this account has never synced pins.
ALTER TABLE users ADD COLUMN pinned_tags TEXT;
