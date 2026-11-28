# Profile and study-group demo

Date: 2026-11-28
Owner: Codex

## Summary
- Add an editable profile, private photo upload and preview, and a list of group memberships.
- Add group creation, invitations addressed to a Cognito user ID, shareable links and invitation acceptance.

## Files
- `frontend/src/Profile.tsx`, `frontend/src/features/groups/Groups.tsx`, and the authenticated frontend API client and account screen.
- `frontend/README.md` documents the two-account test.

## Checks
- The Vite production build and whitespace checks passed.
- A simulated DOM test verified authenticated requests, profile edits, picture save and reload, group creation, invite link generation and invitation acceptance.

## Decisions and follow-up
- Reuse the testing APIs and store a small JPEG in the private profile JSON. The owner shares the invitation link directly.
