-- Groups flagged open can be discovered and joined by any signed-in user.
-- The table-level SELECT from 001 already covers this column. No UPDATE is granted
-- to the app role: publishing a group is an administrator action.
ALTER TABLE study_groups ADD COLUMN IF NOT EXISTS open_join boolean NOT NULL DEFAULT false;
INSERT INTO schema_revisions (revision) VALUES (11);
