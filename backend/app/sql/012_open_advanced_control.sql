-- The pre-generated course group is joinable by everyone. Exact, case-sensitive name
-- match; touches only open_join, so re-running is harmless.
UPDATE study_groups SET open_join = true WHERE name = 'Advanced Control' AND NOT open_join;
INSERT INTO schema_revisions (revision) VALUES (12);
