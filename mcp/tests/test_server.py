import asyncio
import json
from uuid import uuid4

import httpx
import pytest

from tobiishi_mcp import server
from tobiishi_mcp.client import ApiError, Tobiishi

G, C, I = str(uuid4()), str(uuid4()), str(uuid4())
calls: list[tuple[str, str]] = []


def backend(request: httpx.Request) -> httpx.Response:
    assert request.headers.get("authorization", "").startswith("Bearer ") or request.url.host == "s3.test"
    path = request.url.path.removeprefix("/api")
    calls.append((request.method, path))
    if path == "/me/documents/learning-personality":
        return httpx.Response(200, json={"revision": 2, "document": {"style": "visual, short steps"}})
    if path == "/me/documents/profile":
        return httpx.Response(200, json={"revision": 0, "document": {}})
    if path.endswith("/knowledge/search"):
        return httpx.Response(200, json={"items": [{"id": I, "title": "Kalman gain"}]})
    if path.endswith(f"/knowledge/{I}"):
        return httpx.Response(200, json={"id": I, "title": "Kalman gain", "citations": [{"page": 4}]})
    if path.endswith("/neighbors"):
        return httpx.Response(200, json={"links": [{"type": "requires", "id": "x"}], "truncated": False})
    if path.endswith("/materials/uploads"):
        body = json.loads(request.content)
        assert body["byte_size"] == len(PDF) and len(body["sha256"]) == 44
        assert request.headers["idempotency-key"]
        return httpx.Response(201, json={"id": "m1", "status": "awaiting_upload", "upload_url": "https://s3.test/put",
                                         "headers": {"Content-Type": "application/pdf"}})
    if request.url.host == "s3.test" and request.method == "PUT":
        assert request.content == PDF
        return httpx.Response(200)
    if path.endswith("/materials/m1/complete"):
        return httpx.Response(202, json={"id": "m1", "status": "queued"})
    if path.endswith("/materials/m1"):
        return httpx.Response(200, json={"id": "m1", "filename": "../evil/l1.pdf", "download_url": "https://s3.test/get"})
    if request.url.host == "s3.test" and request.method == "GET":
        return httpx.Response(200, content=PDF)
    if path == "/me/documents/knowledge-graph" and request.method == "PUT":
        return httpx.Response(409, json={"detail": "The document changed. Reload before saving."})
    return httpx.Response(404, json={"detail": "nope"})


PDF = b"%PDF-1.7 tiny"


@pytest.fixture(autouse=True)
def wired(monkeypatch, tmp_path):
    monkeypatch.setenv("TOBIISHI_ACCESS_TOKEN", "t")
    monkeypatch.setenv("TOBIISHI_MCP_DIR", str(tmp_path / "ws"))
    server.api = Tobiishi(transport=httpx.MockTransport(backend))
    calls.clear()


def run(coro):
    return asyncio.run(coro)


def test_tool_surface():
    names = {t.name for t in run(server.mcp.list_tools())}
    assert {"list_groups", "get_graph", "upload_material", "download_material", "edit_batch", "publish_batch",
            "get_my_document", "put_my_document", "ask_course_ai", "explain_lesson_section", "adapt_to_me"} <= names
    assert {p.name for p in run(server.mcp.list_prompts())} == {"adapt_to_me"}


def test_adapt_bundle_combines_learner_and_material():
    out = run(server.adapt_to_me(G, C, "kalman gain"))
    assert out["learner"]["learning_personality"] == {"style": "visual, short steps"}
    assert out["material"]["item"]["citations"] == [{"page": 4}]
    assert out["material"]["linked_items"][0]["type"] == "requires"
    assert not any(m != "GET" for m, _ in calls)  # read-only: nothing mutated


def test_upload_flow_and_pdf_checks(tmp_path):
    pdf = tmp_path / "lec1.pdf"
    pdf.write_bytes(PDF)
    out = run(server.upload_material(G, C, str(pdf)))
    assert out == {"material_id": "m1", "status": "queued", "bytes": len(PDF)}
    fake = tmp_path / "notes.pdf"
    fake.write_bytes(b"not a pdf")
    with pytest.raises(ApiError, match="not a PDF"):
        run(server.upload_material(G, C, str(fake)))
    txt = tmp_path / "a.txt"
    txt.write_bytes(PDF)
    with pytest.raises(ApiError, match="Only .pdf"):
        run(server.upload_material(G, C, str(txt)))


def test_download_stays_in_workspace(tmp_path):
    out = run(server.download_material(G, C, "m1"))
    assert out["saved_to"].startswith(str((tmp_path / "ws").resolve()))
    assert open(out["saved_to"], "rb").read() == PDF  # hostile filename was neutralised


def test_workspace_rejects_escape():
    with pytest.raises(ApiError, match="workspace"):
        server.inside_workspace("../../escape.json")


def test_conflict_is_reported_not_swallowed():
    with pytest.raises(ApiError, match="409.*changed"):
        run(server.put_my_document("knowledge-graph", 1, {"nodes": [], "edges": []}))


def test_missing_token(monkeypatch):
    monkeypatch.delenv("TOBIISHI_ACCESS_TOKEN")
    with pytest.raises(ApiError, match="No Cognito access token"):
        run(server.list_groups())
