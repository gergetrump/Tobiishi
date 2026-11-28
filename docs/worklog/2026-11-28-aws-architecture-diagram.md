# Document the AWS architecture

Date: 2026-11-28
Owner: Codex

## Summary

- Added an AWS deployment diagram and service inventory aligned with the current scaffold, including authenticated read-only MCP and reviewed publication.

## Files

- `infra/docs/AWS_ARCHITECTURE.md`
- `infra/README.md`

## Checks

- Compared services against backend and frontend placeholders and repository scope.
- Checked local links, Mermaid node references and whitespace. The diagram was not rendered locally.

## Decisions and follow-up

- The document proposes EC2 with a colocated worker and PostgreSQL jobs. Confirm sponsor permissions, HTTPS, an infrastructure tool and environment count before provisioning.
