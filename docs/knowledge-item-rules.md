# Knowledge item rules

Uploaded course PDFs are the only sources eligible for graph generation. Web research may answer chat questions but never changes published knowledge. Original PDFs are retained; sources preserve course/group, document type, official/supplementary label, page, extracted passage and image-region references.

- An item is one independently useful definition, theorem, method, factual claim, example or exercise task. Stable UUIDs are assigned by the backend. Renaming preserves links.
- Repeated concepts enrich one item with citations. Full-text and actual embedding similarity propose candidates; a source-only model content comparison and member review decide merges. Separately assigned exercise statements retain their identities, including multiple tasks on the same page.
- Preserve original exercise task statements. Store a solution only when uploaded material supplies it, with separate supporting solution citations. Chat derivations are labelled calculations and cite methods; they are never stored as source solutions.
- Each item and relationship needs an existing source passage in the same course/group, with an exact supporting quote and/or normalized image region. Inferred `requires` or `related_to` links additionally explain the inference. Model-selected unknown UUIDs, unresolved temporary IDs, ungrounded quotes, cross-course sources and self links are rejected.
- Official material takes precedence over supplementary statements; conflicting content, including official disagreements, is flagged in the proposal and retained for review. Model confidence is not publication permission.
- Process every PDF page, classify administrative/unreadable content, and report uncertain equations/diagrams or omitted/truncated content. Dense or ambiguous pages require review; a model truncation is a failed unit, not complete coverage.
- Members may inspect/edit/reject proposals, including their own uploads. Publication validates the complete accepted batch and commits all items, deduplicated citations, links and publication history atomically. No draft appears as published knowledge. Original page passage retrieval remains available for evidence missing from items.
- Batch, target-item and course-graph revisions prevent stale overwrite and dedup races. Multiple mutations of one published target must first become one reviewed proposal. Replaying a published batch preserves its original result.

The frontend teammate owns the review experience; the backend API contract is in [backend README](../backend/README.md). Tests use synthetic material and mocked AWS responses; representative PDF quality and live deployment checks remain required before production use.
