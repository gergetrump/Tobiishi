CREATE TABLE study_group_invite_links (
    token_hash text PRIMARY KEY,
    group_id uuid NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    invited_email text,
    expires_at timestamptz NOT NULL,
    redeemed_by text
);

GRANT SELECT, INSERT ON study_group_invite_links TO tobiishi_app;
GRANT UPDATE (redeemed_by) ON study_group_invite_links TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (4);
