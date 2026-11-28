# Database migrations

Ordered SQL scripts live in `backend/app/sql/` and are packaged with the Lambda. `app.db.migrate` runs missing revisions under a PostgreSQL advisory transaction lock using the existing administrator secret. Application requests use `tobiishi_app` with explicit grants; they cannot create schema or extensions.

Revision 005 enables RDS's `vector` extension and adds the shared knowledge workflow. It preserves existing courses/materials and never guesses their course or source labels. Inspect groups with more than one existing course before enabling the one-course-per-group UI. Legacy raw materials remain readable but workers skip them until a member explicitly assigns a course/document type/origin.

Use a fresh disposable `tobiishi_test` database with pgvector installed (`pgvector/pgvector:pg16`) for tests. The test bootstrap applies missing revisions; integration tests also exercise the application role. Do not run test setup against a shared or production database. Deployment invocation and rollback instructions are in [backend README](../README.md).
