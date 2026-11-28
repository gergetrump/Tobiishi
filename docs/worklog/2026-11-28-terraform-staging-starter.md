# Add the Terraform staging starter

Date: 2026-11-28
Owner: Codex

## Summary

- Prepared Terraform for one EC2 staging host and a private uploads bucket in the sponsor account and region.

## Files

- `infra/terraform/`
- `infra/README.md`

## Checks

- Confirmed workspace AWS CLI is present but lists no configured profiles. Terraform is unavailable here, so provider validation and AWS planning are pending.
- Checked runbook shell syntax, relative links, and ignore rules for local variables, plans and state. The Terraform download host failed DNS resolution.

## Decisions and follow-up

- Terraform is the proposed tool for the starter. Confirm the subnet, Session Manager instance profile and designated state owner before apply. Add database, application IAM and identity in subsequent slices.
