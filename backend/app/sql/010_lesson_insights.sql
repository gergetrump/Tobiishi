CREATE TABLE lesson_insights (
    id uuid PRIMARY KEY,
    group_id uuid NOT NULL,
    user_sub text NOT NULL,
    topic_id uuid NOT NULL,
    section text NOT NULL,
    quote text NOT NULL,
    mode text NOT NULL CHECK (mode IN ('explain', 'derive')),
    question text NOT NULL,
    answer jsonb NOT NULL CHECK (jsonb_typeof(answer) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (group_id, user_sub)
        REFERENCES study_group_members(group_id, user_sub) ON DELETE CASCADE
);

CREATE INDEX lesson_insights_member_topic ON lesson_insights(group_id, user_sub, topic_id, created_at DESC);
GRANT SELECT, INSERT ON lesson_insights TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (10);
