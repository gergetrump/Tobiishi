CREATE TABLE user_documents (
    user_sub text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('profile', 'learning-personality', 'knowledge-graph')),
    revision bigint NOT NULL CHECK (revision > 0),
    document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
    PRIMARY KEY (user_sub, kind)
);

GRANT SELECT, INSERT, UPDATE ON user_documents TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (2);
