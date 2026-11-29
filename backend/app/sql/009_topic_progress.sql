CREATE TABLE study_group_topic_progress (
    group_id uuid NOT NULL,
    user_sub text NOT NULL,
    topic_id uuid NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (group_id, user_sub, topic_id),
    FOREIGN KEY (group_id, user_sub)
        REFERENCES study_group_members(group_id, user_sub) ON DELETE CASCADE
);

GRANT SELECT, INSERT ON study_group_topic_progress TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (9);
