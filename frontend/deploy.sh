#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  testing|production) target="$1" ;;
  *) echo 'Usage: deploy.sh testing|production' >&2; exit 2 ;;
esac

account=216740421823
actual_account="$(aws sts get-caller-identity --region eu-west-1 --query Account --output text)"
if [[ "$actual_account" != "$account" ]]; then
  echo 'AWS account does not match the team account.' >&2
  exit 1
fi

cd "$(dirname "$0")"
test -s dist/index.html
bucket="s3://team15-tobiishi-$target-$account"

# Upload assets first and retain older hashed bundles for open browser tabs.
aws s3 cp dist/ "$bucket/" --recursive --exclude index.html --region eu-west-1 --only-show-errors
aws s3 cp dist/index.html "$bucket/index.html" --cache-control no-store --region eu-west-1 --only-show-errors
