#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p .build
bundle="$(mktemp -d)"
trap 'rm -rf "$bundle"' EXIT
python3 -m pip install --target "$bundle" --platform manylinux2014_x86_64 \
  --implementation cp --python-version 3.12 --only-binary=:all: .
curl -fsS --retry 3 https://truststore.pki.rds.amazonaws.com/eu-west-1/eu-west-1-bundle.pem -o "$bundle/app/rds-ca.pem"
archive="$PWD/.build/api.zip"
python3 - "$bundle" "$archive" <<'PY'
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(sys.argv[1])
with ZipFile(sys.argv[2], "w", ZIP_DEFLATED) as archive:
    for path in sorted(root.rglob("*")):
        if path.is_file() and "__pycache__" not in path.parts:
            archive.write(path, path.relative_to(root))
PY
