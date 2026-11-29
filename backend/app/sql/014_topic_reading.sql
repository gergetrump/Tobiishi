-- Per-chapter reading progress (percent of sections read), independent of completion.
CREATE TABLE IF NOT EXISTS study_group_topic_reading (
    group_id uuid NOT NULL,
    user_sub text NOT NULL,
    topic_id uuid NOT NULL,
    percent smallint NOT NULL CHECK (percent BETWEEN 0 AND 100),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (group_id, user_sub, topic_id),
    FOREIGN KEY (group_id, user_sub)
        REFERENCES study_group_members(group_id, user_sub) ON DELETE CASCADE
);

-- The upsert only ever rewrites these two columns.
GRANT SELECT, INSERT ON study_group_topic_reading TO tobiishi_app;
GRANT UPDATE (percent, updated_at) ON study_group_topic_reading TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (14) ON CONFLICT DO NOTHING;
