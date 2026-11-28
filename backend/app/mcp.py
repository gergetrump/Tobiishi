"""Stateless, read-only MCP over HTTP, using the shared published graph queries."""
import base64
import binascii
import json
from typing import Annotated, Literal
from uuid import UUID

import psycopg
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from starlette.concurrency import run_in_threadpool

from app.bedrock import Budget, LimitReached
from app.db import connect
from app.mcp_auth import METADATA_PATH, check_origin, config, mcp_claims
from app.services import queries

router = APIRouter()
MODERN_VERSION = "2026-07-28"
LEGACY_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26")
SUPPORTED_VERSIONS = (MODERN_VERSION, *LEGACY_VERSIONS)
SERVER_INFO = {"name": "tobiishi-course-knowledge", "version": "0.1.0"}
META_PREFIX = "io.modelcontextprotocol/"
MAX_REQUEST_BYTES = 32768
MAX_RESULT_BYTES = 524288


class CourseInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    group_id: UUID
    course_id: UUID


class SearchInput(CourseInput):
    query: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    limit: int = Field(default=10, ge=1, le=20, strict=True)


class ItemInput(CourseInput):
    item_id: UUID


class RelationshipsInput(ItemInput):
    link_type: Literal["requires", "related_to"] | None = None
    direction: Literal["both", "outgoing", "incoming"] = "both"
    limit: int = Field(default=20, ge=1, le=40, strict=True)


class SourceInput(CourseInput):
    source_id: UUID


TOOLS = {
    "search_knowledge": (SearchInput, "Search published knowledge items in a course with keyword and semantic search."),
    "get_knowledge_item": (ItemInput, "Read a published item with original-document citations and graph links."),
    "get_relationships": (RelationshipsInput, "Read the incoming or outgoing relationships of a published item."),
    "search_sources": (SearchInput, "Search indexed uploaded course passages, including material without a published knowledge item."),
    "get_source": (SourceInput, "Read an uploaded course passage with its document, page, and origin."),
}


def tool_definitions():
    return [{"name": name, "description": description, "inputSchema": model.model_json_schema(),
             "annotations": {"readOnlyHint": True, "destructiveHint": False,
                             "idempotentHint": True, "openWorldHint": False}}
            for name, (model, description) in TOOLS.items()]


def call_tool(name, arguments, sub):
    data = TOOLS[name][0].model_validate(arguments)
    if name in ("search_knowledge", "search_sources"):
        return {"results": queries.hybrid_search(
            data.group_id, data.course_id, sub, data.query, limit=data.limit,
            sources=name == "search_sources", budget=Budget(seconds=8, calls=1, tokens=12000),
        )}
    with connect() as conn:
        conn.execute("SET TRANSACTION READ ONLY")
        conn.execute("SET LOCAL statement_timeout = '4000ms'")
        queries.require_course(conn, data.group_id, data.course_id, sub)
        if name == "get_knowledge_item":
            return queries.get_item(conn, data.group_id, data.course_id, data.item_id)
        if name == "get_relationships":
            return {"relationships": queries.neighbors(
                conn, data.group_id, data.course_id, data.item_id,
                link_type=data.link_type, direction=data.direction, limit=data.limit,
            )}
        return queries.get_source(conn, data.group_id, data.course_id, data.source_id)


def rpc_error(request_id, code, message, status=400, data=None):
    error = {"code": code, "message": message}
    if data is not None:
        error["data"] = data
    body = {"jsonrpc": "2.0", "error": error}
    if request_id is not None:
        body["id"] = request_id
    return JSONResponse(body, status_code=status, headers={"Cache-Control": "no-store"})


def rpc_result(request_id, result, version, *, cacheable=False):
    if version == MODERN_VERSION:
        result = {"resultType": "complete", **result,
                  "_meta": {META_PREFIX + "serverInfo": SERVER_INFO}}
        if cacheable:
            result.update(ttlMs=0, cacheScope="private")
    return JSONResponse(jsonable_encoder({"jsonrpc": "2.0", "id": request_id, "result": result}),
                        headers={"Cache-Control": "no-store", "MCP-Protocol-Version": version})


def decoded_name(value):
    if value is None:
        return None
    if value.startswith("=?base64?") and value.endswith("?="):
        return base64.b64decode(value[9:-2], validate=True).decode("utf-8")
    if value != value.strip() or any(ord(c) < 32 or ord(c) > 126 for c in value):
        raise ValueError("Invalid header value")
    return value


def protocol_error(request, message):
    """Validate the supported protocol revision before dispatching a method."""
    request_id = message.get("id")
    params = message.get("params", {})
    meta = params.get("_meta", {})
    if not isinstance(meta, dict):
        return rpc_error(request_id, -32602, "Invalid request metadata."), None
    version = request.headers.get("mcp-protocol-version")
    modern = version == MODERN_VERSION or META_PREFIX + "protocolVersion" in meta
    if modern:
        body_version = meta.get(META_PREFIX + "protocolVersion")
        if not isinstance(body_version, str):
            return rpc_error(request_id, -32602, "Protocol version metadata is required."), None
        if (not version or len(request.headers.getlist("mcp-protocol-version")) != 1
                or len(request.headers.getlist("mcp-method")) != 1
                or body_version != version or request.headers.get("mcp-method") != message["method"]):
            return rpc_error(request_id, -32020, "Required protocol headers are missing or do not match the request."), None
        if message["method"] in ("tools/call", "resources/read", "prompts/get"):
            expected = params.get("name") if message["method"] != "resources/read" else params.get("uri")
            try:
                header_name = decoded_name(request.headers.get("mcp-name"))
            except (ValueError, UnicodeError, binascii.Error):
                header_name = None
            if (not isinstance(expected, str) or len(request.headers.getlist("mcp-name")) != 1
                    or header_name != expected):
                return rpc_error(request_id, -32020, "Mcp-Name must match the request."), None
        if body_version != MODERN_VERSION:
            return rpc_error(request_id, -32022, "Unsupported protocol version.", data={
                "supported": list(SUPPORTED_VERSIONS), "requested": body_version}), None
        if not isinstance(meta.get(META_PREFIX + "clientCapabilities"), dict):
            return rpc_error(request_id, -32602, "Client capabilities metadata is required."), None
        return None, MODERN_VERSION
    # Legacy transport's default when a client omits the version header.
    version = version or "2025-03-26"
    if version not in LEGACY_VERSIONS:
        return rpc_error(request_id, -32022, "Unsupported protocol version.", data={
            "supported": list(SUPPORTED_VERSIONS), "requested": version}), None
    return None, version


@router.get(METADATA_PATH)
def protected_resource_metadata(request: Request):
    settings = config()
    check_origin(request, settings)
    return JSONResponse({
        "resource": settings.resource, "authorization_servers": [settings.issuer],
        "scopes_supported": [settings.read_scope], "bearer_methods_supported": ["header"],
        "resource_name": "Tobiishi course knowledge",
    }, headers={"Cache-Control": "no-store"})


@router.api_route("/api/mcp", methods=["GET", "DELETE"])
def no_stream_or_session(claims: Annotated[dict, Depends(mcp_claims)]):
    return Response(status_code=405, headers={"Allow": "POST", "Cache-Control": "no-store"})


@router.post("/api/mcp")
async def mcp_endpoint(request: Request, claims: Annotated[dict, Depends(mcp_claims)]):
    accept = request.headers.get("accept", "")
    accepted = {part.split(";", 1)[0].strip().lower() for part in accept.split(",")}
    if not {"application/json", "text/event-stream"}.issubset(accepted):
        return rpc_error(None, -32600, "Accept must include application/json and text/event-stream.", 406)
    if request.headers.get("content-type", "").split(";", 1)[0].lower() != "application/json":
        return rpc_error(None, -32600, "Content-Type must be application/json.", 415)
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > MAX_REQUEST_BYTES:
            return rpc_error(None, -32600, "Request is too large.", 413)
    try:
        message = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeError):
        return rpc_error(None, -32700, "Parse error.")
    if (not isinstance(message, dict) or message.get("jsonrpc") != "2.0"
            or not isinstance(message.get("method"), str)
            or not isinstance(message.get("params", {}), dict)
            or ("id" in message and (type(message["id"]) not in (int, str)))):
        return rpc_error(None, -32600, "Invalid JSON-RPC request.")
    error, version = protocol_error(request, message)
    if error is not None:
        return error
    method, request_id, params = message["method"], message.get("id"), message.get("params", {})
    if "id" not in message:
        # A notification must never execute a tool, even with a tools/call body.
        if version in LEGACY_VERSIONS and method in ("notifications/initialized", "notifications/cancelled"):
            return Response(status_code=202)
        return rpc_error(None, -32600, "Unsupported notification.")
    if method == "initialize" and version in LEGACY_VERSIONS:
        proposed = params.get("protocolVersion")
        client = params.get("clientInfo")
        if (not isinstance(proposed, str) or not isinstance(params.get("capabilities"), dict)
                or not isinstance(client, dict) or not isinstance(client.get("name"), str)
                or not isinstance(client.get("version"), str)):
            return rpc_error(request_id, -32602, "Invalid initialization parameters.")
        version = proposed if proposed in LEGACY_VERSIONS else LEGACY_VERSIONS[0]
        return rpc_result(request_id, {"protocolVersion": version, "capabilities": {"tools": {}},
                                       "serverInfo": SERVER_INFO}, version)
    if method == "server/discover" and version == MODERN_VERSION:
        return rpc_result(request_id, {"supportedVersions": list(SUPPORTED_VERSIONS),
                                       "capabilities": {"tools": {}}}, version, cacheable=True)
    if method == "ping":
        return rpc_result(request_id, {}, version)
    if method == "tools/list":
        if params.get("cursor") is not None:
            return rpc_error(request_id, -32602, "This tool list has no pagination cursor.")
        return rpc_result(request_id, {"tools": tool_definitions()}, version, cacheable=True)
    if method != "tools/call":
        return rpc_error(request_id, -32601, "Method not found.", 404 if version == MODERN_VERSION else 200)
    name = params.get("name")
    if not isinstance(name, str) or name not in TOOLS or not isinstance(params.get("arguments", {}), dict):
        return rpc_error(request_id, -32602, "Unknown tool or invalid arguments.")
    try:
        data = await run_in_threadpool(call_tool, name, params.get("arguments", {}), claims["sub"])
        data = jsonable_encoder(data)
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        if len(text.encode("utf-8")) > MAX_RESULT_BYTES:
            raise LimitReached("Result exceeds the response limit; narrow the request.")
        result = {"content": [{"type": "text", "text": text}], "structuredContent": data, "isError": False}
    except ValidationError:
        return rpc_error(request_id, -32602, "Tool arguments do not match the input schema.")
    except HTTPException as exc:
        if exc.status_code not in (403, 404):
            raise
        result = {"content": [{"type": "text", "text": "Course content is unavailable or access is not permitted."}], "isError": True}
    except (LimitReached, KeyError, ValueError, TimeoutError, psycopg.Error, BotoCoreError, ClientError):
        result = {"content": [{"type": "text", "text": "The bounded course read could not complete. Narrow the request or retry later."}], "isError": True}
    return rpc_result(request_id, result, version)
