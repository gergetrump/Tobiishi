ALTER TABLE materials
    ADD COLUMN filename text NOT NULL DEFAULT 'document.pdf',
    ADD COLUMN kind text NOT NULL DEFAULT 'lecture'
        CHECK (kind IN ('lecture', 'exercise', 'exam')),
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN deleted_at timestamptz;

CREATE INDEX materials_active_group_idx
    ON materials (group_id, created_at DESC, id)
    WHERE deleted_at IS NULL;

GRANT UPDATE (deleted_at) ON materials TO tobiishi_app;
ALTER TABLE processing_jobs DROP CONSTRAINT processing_jobs_status_check;
ALTER TABLE processing_jobs ADD CHECK (status IN ('queued', 'processing', 'succeeded', 'failed', 'cancelled'));
GRANT UPDATE (status) ON processing_jobs TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (6);
