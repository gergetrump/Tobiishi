# Terraform CI and frontend dependencies

Date: 2026-11-28
Owner: Codex

## Summary
- Add credential-free checks for the deployed Cognito and hosting Terraform stacks.
- Pin browser libraries and fonts for local Vite bundling.

## Files
- `.github/workflows/validate-terraform.yml`
- `frontend/package.json`, `frontend/package-lock.json`, and `frontend/README.md`

## Checks
- Confirmed the demo HTML, vendor directories, Python servers, and course files are absent from this checkout.

## Decisions and follow-up
- Keep Terraform apply with the state owner. Importing the demo and deploying its services will require their source and data locations.

## Verification before publishing
- Terraform formatting and validation passed for Cognito and hosting. The workflow YAML parsed.
- npm installed the pinned packages under Node 22 and reported no vulnerabilities. The app built successfully.
- A temporary Vite fixture built the documented imports and emitted the PDF worker, KaTeX assets, and all three font families. Vite warned about the size of the fixture's combined bundle.
- `git diff --check` passed.

## GitHub verification
- Published commit `f35f031` to `testing`. Terraform validation run 46165364520 and frontend deployment run 46165364494 both succeeded.
- The demo source, private course data and legacy servers remain pending source handoff. The production branch is available for promotion through the existing PR workflow.
