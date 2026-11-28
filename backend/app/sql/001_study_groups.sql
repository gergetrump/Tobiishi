CREATE TABLE study_groups (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    owner_sub text NOT NULL
);

CREATE TABLE study_group_members (
    group_id uuid REFERENCES study_groups(id) ON DELETE CASCADE,
    user_sub text NOT NULL,
    PRIMARY KEY (group_id, user_sub)
);

CREATE TABLE study_group_invites (
    group_id uuid REFERENCES study_groups(id) ON DELETE CASCADE,
    user_sub text NOT NULL,
    PRIMARY KEY (group_id, user_sub)
);

CREATE TABLE courses (
    id uuid PRIMARY KEY,
    group_id uuid NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    name text NOT NULL
);
CREATE INDEX courses_group_idx ON courses(group_id);

GRANT SELECT, INSERT ON study_groups, study_group_members, courses TO tobiishi_app;
GRANT UPDATE (id) ON study_groups TO tobiishi_app;
GRANT DELETE ON study_group_members TO tobiishi_app;
GRANT SELECT, INSERT, DELETE ON study_group_invites TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (1);
