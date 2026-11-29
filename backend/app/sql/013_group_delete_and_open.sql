-- Owners can delete their groups and open or close them.
GRANT DELETE ON study_groups TO tobiishi_app;
GRANT UPDATE (open_join) ON study_groups TO tobiishi_app;

-- Deleting a group must not stop at a foreign key without a cascade. Rebuild every
-- NO ACTION foreign key that points at the group-owned tables with ON DELETE CASCADE
-- (idempotent: constraints that already cascade are skipped).
DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT c.conname, c.conrelid::regclass AS child, pg_get_constraintdef(c.oid) AS def
        FROM pg_constraint c
        WHERE c.contype = 'f' AND c.confdeltype = 'a'
          AND c.confrelid IN (
              'study_groups'::regclass, 'courses'::regclass, 'materials'::regclass,
              'source_chunks'::regclass, 'proposal_batches'::regclass, 'knowledge_items'::regclass)
    LOOP
        EXECUTE 'ALTER TABLE ' || r.child || ' DROP CONSTRAINT ' || quote_ident(r.conname);
        EXECUTE 'ALTER TABLE ' || r.child || ' ADD CONSTRAINT ' || quote_ident(r.conname) || ' ' || r.def || ' ON DELETE CASCADE';
    END LOOP;
END $$;
INSERT INTO schema_revisions (revision) VALUES (13);
