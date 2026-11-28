CREATE TABLE material_uploads (
    id uuid PRIMARY KEY,
    group_id uuid NOT NULL REFERENCES study_groups(id),
    uploader_sub text NOT NULL,
    filename text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('lecture', 'exercise', 'exam')),
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 52428800),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);

GRANT SELECT, INSERT ON material_uploads TO tobiishi_app;
GRANT UPDATE (expires_at) ON material_uploads TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (7);
