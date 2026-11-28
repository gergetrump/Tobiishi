# Main promotion

Date: 2026-11-28
Owner: Codex

## Summary
- Commit the outstanding workspace changes and integrate the testing deployment into main.

## Files
- Includes the frontend, workflows, infrastructure configuration and project work logs.

## Checks
- Git whitespace and common credential-pattern checks passed. Existing Git ignore rules exclude local environment settings, Terraform state and plans, and generated frontend files.

## Decisions and follow-up
- Preserve the existing main and testing commits when integrating the local work. Verify the production deployment after pushing.
