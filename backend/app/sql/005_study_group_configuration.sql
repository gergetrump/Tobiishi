ALTER TABLE study_groups
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN topics jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(topics) = 'array'),
    ADD COLUMN configuration_revision bigint NOT NULL DEFAULT 1;

GRANT UPDATE (name, description, topics, configuration_revision) ON study_groups TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (5);
