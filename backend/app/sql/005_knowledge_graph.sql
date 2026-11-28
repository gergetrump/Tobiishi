CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE courses ADD COLUMN graph_revision integer NOT NULL DEFAULT 0;
ALTER TABLE courses ADD CONSTRAINT courses_scope UNIQUE (id, group_id);
ALTER TABLE materials ADD COLUMN course_id uuid;
ALTER TABLE materials ADD COLUMN document_type text NOT NULL DEFAULT 'other'
    CHECK (document_type IN ('lecture', 'exercise_sheet', 'past_exam', 'summary', 'other'));
ALTER TABLE materials ADD COLUMN origin text NOT NULL DEFAULT 'supplementary'
    CHECK (origin IN ('official', 'supplementary'));
ALTER TABLE materials ADD COLUMN filename text NOT NULL DEFAULT 'document.pdf';
ALTER TABLE materials ADD COLUMN byte_size bigint CHECK (byte_size BETWEEN 1 AND 52428800);
ALTER TABLE materials ADD CONSTRAINT materials_course_scope FOREIGN KEY (course_id, group_id) REFERENCES courses(id, group_id);
ALTER TABLE materials ADD CONSTRAINT materials_full_scope UNIQUE (id, course_id, group_id);
ALTER TABLE processing_jobs DROP CONSTRAINT processing_jobs_status_check;
ALTER TABLE processing_jobs ADD CONSTRAINT processing_jobs_status_check
    CHECK (status IN ('awaiting_upload', 'queued', 'processing', 'succeeded', 'failed', 'cancelled'));
ALTER TABLE processing_jobs ADD COLUMN next_page integer NOT NULL DEFAULT 1;
ALTER TABLE processing_jobs ADD COLUMN total_pages integer;
ALTER TABLE processing_jobs ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE processing_jobs ADD COLUMN lease_id uuid;
ALTER TABLE processing_jobs ADD COLUMN lease_until timestamptz;
ALTER TABLE processing_jobs ADD COLUMN available_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE processing_jobs ADD COLUMN error text;
ALTER TABLE processing_jobs ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE source_chunks (
    id uuid PRIMARY KEY,
    material_id uuid NOT NULL,
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    page integer NOT NULL CHECK (page > 0),
    text text NOT NULL,
    extraction text NOT NULL CHECK (extraction IN ('native', 'visual')),
    notices jsonb NOT NULL DEFAULT '[]',
    embedding vector(1024),
    search tsvector GENERATED ALWAYS AS (to_tsvector('simple', text)) STORED,
    UNIQUE (material_id, page),
    UNIQUE (id, course_id, group_id),
    FOREIGN KEY (material_id, course_id, group_id) REFERENCES materials(id, course_id, group_id)
);
CREATE INDEX source_search ON source_chunks USING gin(search);
CREATE INDEX source_scope ON source_chunks(course_id, group_id);

CREATE TABLE proposal_batches (
    id uuid PRIMARY KEY,
    material_id uuid NOT NULL UNIQUE,
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'generating' CHECK (status IN ('generating', 'review', 'published', 'rejected')),
    revision integer NOT NULL DEFAULT 1,
    base_graph_revision integer NOT NULL,
    dedup_index integer NOT NULL DEFAULT 0,
    proposal jsonb NOT NULL DEFAULT '{"items":[],"links":[],"notices":[]}',
    published_by text,
    published_at timestamptz,
    FOREIGN KEY (material_id, course_id, group_id) REFERENCES materials(id, course_id, group_id),
    UNIQUE (id, course_id, group_id)
);
CREATE TABLE knowledge_items (
    id uuid PRIMARY KEY,
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('definition','theorem','method','claim','example','exercise')),
    title text NOT NULL,
    content text NOT NULL,
    solution text,
    revision integer NOT NULL DEFAULT 1,
    conflicts jsonb NOT NULL DEFAULT '[]',
    embedding vector(1024) NOT NULL,
    search tsvector GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || content)) STORED,
    FOREIGN KEY (course_id, group_id) REFERENCES courses(id, group_id),
    UNIQUE (id, course_id, group_id)
);
CREATE INDEX item_search ON knowledge_items USING gin(search);
CREATE INDEX item_scope ON knowledge_items(course_id, group_id);
CREATE TABLE item_citations (
    item_id uuid NOT NULL,
    source_id uuid NOT NULL,
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    quote text NOT NULL DEFAULT '',
    region jsonb,
    fingerprint text NOT NULL,
    PRIMARY KEY (item_id, fingerprint),
    FOREIGN KEY (item_id, course_id, group_id) REFERENCES knowledge_items(id, course_id, group_id),
    FOREIGN KEY (source_id, course_id, group_id) REFERENCES source_chunks(id, course_id, group_id)
);
CREATE TABLE knowledge_links (
    source_id uuid NOT NULL,
    target_id uuid NOT NULL,
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    type text NOT NULL CHECK (type IN ('requires', 'related_to')),
    inferred boolean NOT NULL,
    rationale text NOT NULL,
    citations jsonb NOT NULL,
    PRIMARY KEY (source_id, target_id, type),
    CHECK (source_id <> target_id),
    FOREIGN KEY (source_id, course_id, group_id) REFERENCES knowledge_items(id, course_id, group_id),
    FOREIGN KEY (target_id, course_id, group_id) REFERENCES knowledge_items(id, course_id, group_id)
);
CREATE INDEX link_incoming ON knowledge_links(course_id, group_id, target_id, type);
CREATE TABLE proposal_embeddings (
    batch_id uuid NOT NULL REFERENCES proposal_batches(id),
    item_id uuid NOT NULL,
    content_hash text NOT NULL,
    embedding vector(1024) NOT NULL,
    PRIMARY KEY (batch_id, item_id, content_hash)
);
CREATE TABLE publications (
    batch_id uuid PRIMARY KEY REFERENCES proposal_batches(id),
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    graph_revision integer NOT NULL,
    actor_sub text NOT NULL,
    proposal jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (course_id, group_id) REFERENCES courses(id, group_id),
    UNIQUE (course_id, graph_revision)
);
CREATE TABLE research_jobs (
    id uuid PRIMARY KEY,
    course_id uuid NOT NULL,
    group_id uuid NOT NULL,
    requester_sub text NOT NULL,
    request jsonb NOT NULL,
    request_hash text NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT now()+interval '1 hour',
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','succeeded','failed')),
    result jsonb,
    attempts integer NOT NULL DEFAULT 0,
    lease_id uuid,
    lease_until timestamptz,
    available_at timestamptz NOT NULL DEFAULT now(),
    error text,
    FOREIGN KEY (course_id, group_id) REFERENCES courses(id, group_id)
);
GRANT SELECT, INSERT, UPDATE ON materials, processing_jobs, source_chunks, proposal_batches,
    knowledge_items, item_citations, knowledge_links, proposal_embeddings, publications, research_jobs TO tobiishi_app;
GRANT DELETE ON research_jobs, item_citations, knowledge_links TO tobiishi_app;
GRANT UPDATE (graph_revision) ON courses TO tobiishi_app;
INSERT INTO schema_revisions (revision) VALUES (5);
