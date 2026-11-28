#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p .build
bundle="$(mktemp -d)"
trap 'rm -rf "$bundle"' EXIT
python3 -m pip install --target "$bundle" \
  --platform manylinux2014_x86_64 --platform manylinux_2_28_x86_64 \
  --implementation cp --python-version 3.12 --only-binary=:all: .
curl -fsS --retry 3 https://truststore.pki.rds.amazonaws.com/eu-west-1/eu-west-1-bundle.pem -o "$bundle/app/rds-ca.pem"
archive="$PWD/.build/api.zip"
python3 - "$bundle" "$archive" <<'PY'
import sys
import json
import gzip
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(sys.argv[1])
# The full SDK contains hundreds of unused service descriptions. Retain the
# clients this backend uses so native PDF dependencies fit direct Lambda upload.
services = {"s3", "rds", "secretsmanager", "bedrock-runtime", "bedrock-agentcore"}
for directory in (root / "botocore/data").iterdir():
    if directory.is_dir() and directory.name not in services:
        shutil.rmtree(directory)
# Catch accidental SDK downgrades and a host-native PDF wheel before uploading.
model_path = next((root / "botocore/data/bedrock-agentcore").glob("*/service-2.json.gz"))
assert "InvokeWebSearch" in json.loads(gzip.decompress(model_path.read_bytes()))["operations"]
assert any((root / "pymupdf").glob("*.so")), "Missing Lambda Linux PDF renderer"
assert not list(root.rglob("*.dylib")), "Host-native macOS libraries entered the Lambda ZIP"
assert (root / "app/prompts/knowledge_extraction.md").is_file()
total_size = sum(path.stat().st_size for path in root.rglob("*") if path.is_file())
assert total_size < 250 * 1024 * 1024, "Lambda ZIP exceeds its uncompressed limit"
with ZipFile(sys.argv[2], "w", ZIP_DEFLATED) as archive:
    for path in sorted(root.rglob("*")):
        if path.is_file() and "__pycache__" not in path.parts:
            archive.write(path, path.relative_to(root))
assert Path(sys.argv[2]).stat().st_size <= 50 * 1024 * 1024, "Lambda ZIP exceeds its direct-upload limit"
PY
