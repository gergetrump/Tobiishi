CREATE TABLE materials (
    id uuid PRIMARY KEY,
    group_id uuid NOT NULL REFERENCES study_groups(id),
    uploader_sub text NOT NULL,
    object_key text NOT NULL UNIQUE,
    sha256 text NOT NULL,
    UNIQUE (id, group_id)
);

CREATE TABLE processing_jobs (
    material_id uuid PRIMARY KEY REFERENCES materials(id),
    status text NOT NULL CHECK (status IN ('queued', 'processing', 'succeeded', 'failed'))
);

GRANT SELECT, INSERT ON materials, processing_jobs TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (3);
