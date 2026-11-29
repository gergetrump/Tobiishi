"""Thin async client for the Tobiishi REST API. The MCP server adds no rules of its own:
every call is authorised by the backend as the signed-in member."""
import base64
import hashlib
import os
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5

import httpx
from mcp.server.mcpserver.exceptions import ToolError

DEFAULT_API = "https://d2trqxtvcco5u3.cloudfront.net/api"
MAX_UPLOAD_BYTES = 50 * 1024 * 1024


class ApiError(ToolError):
    """An anticipated failure; ToolError makes the SDK show this text to the model."""


def workspace() -> Path:
    """The only local folder the server writes to (downloads and exports)."""
    path = Path(os.environ.get("TOBIISHI_MCP_DIR", "~/tobiishi-mcp")).expanduser()
    path.mkdir(parents=True, exist_ok=True)
    return path


def inside_workspace(name: str) -> Path:
    target = (workspace() / name).resolve()
    if not target.is_relative_to(workspace().resolve()):
        raise ApiError("Files can only be written inside the Tobiishi workspace folder.")
    target.parent.mkdir(parents=True, exist_ok=True)
    return target


def access_token() -> str:
    """Read per call so a refreshed token file takes effect without restarting the server."""
    token = os.environ.get("TOBIISHI_ACCESS_TOKEN", "").strip()
    token_file = os.environ.get("TOBIISHI_TOKEN_FILE")
    if not token and token_file:
        token = Path(token_file).expanduser().read_text().strip()
    if not token:
        raise ApiError("No Cognito access token: set TOBIISHI_ACCESS_TOKEN or TOBIISHI_TOKEN_FILE.")
    return token


class Tobiishi:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None):
        self.base = os.environ.get("TOBIISHI_API_URL", DEFAULT_API).rstrip("/")
        self.http = httpx.AsyncClient(transport=transport, timeout=60, follow_redirects=False)

    async def call(self, method: str, path: str, *, params: dict | None = None,
                   body: Any = None, headers: dict | None = None) -> Any:
        response = await self.http.request(
            method, f"{self.base}{path}", params={k: v for k, v in (params or {}).items() if v is not None},
            json=body, headers={"Authorization": f"Bearer {access_token()}", **(headers or {})})
        if response.status_code >= 400:
            try:
                detail = response.json().get("detail", response.text)
            except ValueError:
                detail = response.text
            raise ApiError(f"{method} {path} failed with {response.status_code}: {detail}")
        return response.json() if response.content else None

    async def upload_pdf(self, group_id: str, course_id: str, path: Path, document_type: str, origin: str) -> dict:
        if path.suffix.lower() != ".pdf":
            raise ApiError("Only .pdf files can be uploaded.")
        size = path.stat().st_size
        if not 0 < size <= MAX_UPLOAD_BYTES:
            raise ApiError("The PDF must be non-empty and at most 50 MiB.")
        data = path.read_bytes()
        if not data.startswith(b"%PDF-"):
            raise ApiError("That file is not a PDF.")
        checksum = base64.b64encode(hashlib.sha256(data).digest()).decode()
        # Idempotent by content: retrying the same file in the same course reuses one upload.
        key = str(uuid5(NAMESPACE_URL, f"{course_id}/{checksum}/{document_type}/{origin}"))
        base = f"/groups/{group_id}/courses/{course_id}/materials"
        start = await self.call("POST", f"{base}/uploads", headers={"Idempotency-Key": key}, body={
            "document_type": document_type, "origin": origin, "filename": path.name[:240],
            "byte_size": size, "sha256": checksum})
        put = await self.http.put(start["upload_url"], content=data, headers=start["headers"])
        if put.status_code not in (200, 412):  # 412: the identical object is already stored
            raise ApiError(f"Storage rejected the upload ({put.status_code}).")
        done = await self.call("POST", f"{base}/{start['id']}/complete")
        return {"material_id": start["id"], "status": done["status"], "bytes": size}

    async def download(self, url: str, target: Path) -> int:
        async with self.http.stream("GET", url) as response:
            if response.status_code != 200:
                raise ApiError(f"Storage download failed ({response.status_code}).")
            total = 0
            with target.open("wb") as out:
                async for chunk in response.aiter_bytes():
                    total += len(chunk)
                    out.write(chunk)
        return total
