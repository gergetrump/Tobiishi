"""Tobiishi MCP server (stdio). Tools wrap the member-authenticated REST API."""
import json
import re
from pathlib import Path
from typing import Annotated, Literal

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations
from pydantic import Field

from .client import ApiError, Tobiishi, inside_workspace

api = Tobiishi()
mcp = MCPServer(
    "tobiishi",
    instructions=(
        "Study platform for groups. Start with list_groups, then list_courses, to get the group_id and "
        "course_id every other tool needs. Published knowledge is the shared graph; proposal batches are "
        "unpublished drafts that a member reviews. Personal documents (profile, learning-personality, "
        "knowledge-graph) belong to the signed-in user. For personalised teaching call adapt_to_me and "
        "write the adapted explanation yourself from its bundle."),
)

READ = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
WRITE = ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False)
PUBLISH = ToolAnnotations(readOnlyHint=False, destructiveHint=True, openWorldHint=False)

Group = Annotated[str, Field(description="Study group UUID from list_groups")]
Course = Annotated[str, Field(description="Course UUID from list_courses")]
Kind = Literal["profile", "learning-personality", "knowledge-graph"]


def course_path(group_id: str, course_id: str) -> str:
    return f"/groups/{group_id}/courses/{course_id}"


# ── Discover ────────────────────────────────────────────────────────────────

@mcp.tool(annotations=READ)
async def list_groups() -> list[dict]:
    """Study groups the signed-in user belongs to."""
    return await api.call("GET", "/groups")


@mcp.tool(annotations=READ)
async def list_courses(group_id: Group) -> list[dict]:
    """Courses of a study group."""
    return await api.call("GET", f"/groups/{group_id}/courses")


# ── Study graph: read, search, download ─────────────────────────────────────

@mcp.tool(annotations=READ)
async def get_graph(group_id: Group, course_id: Course, save_as: Annotated[
        str | None, Field(description="Optional file name; saves the full graph JSON in the workspace folder instead of returning it")] = None) -> dict:
    """The published knowledge graph of a course (items and relationships). Use save_as to download it."""
    graph = await api.call("GET", f"{course_path(group_id, course_id)}/knowledge/graph")
    if save_as:
        target = inside_workspace(re.sub(r"[^\w.\- ]", "_", save_as))
        target.write_text(json.dumps(graph, indent=2, ensure_ascii=False))
        return {"saved_to": str(target), "revision": graph.get("revision")}
    return graph


@mcp.tool(annotations=READ)
async def search_knowledge(group_id: Group, course_id: Course, query: str, limit: int = 10) -> dict:
    """Hybrid search over published knowledge items."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/knowledge/search",
                          params={"q": query, "limit": limit})


@mcp.tool(annotations=READ)
async def get_knowledge_item(group_id: Group, course_id: Course, item_id: str) -> dict:
    """One published knowledge item with its citations."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/knowledge/{item_id}")


@mcp.tool(annotations=READ)
async def get_neighbors(group_id: Group, course_id: Course, item_id: str,
                        type: Literal["requires", "related_to"] | None = None,
                        direction: Literal["both", "incoming", "outgoing"] = "both") -> dict:
    """Items linked to one item by requires / related_to edges."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/knowledge/{item_id}/neighbors",
                          params={"type": type, "direction": direction})


@mcp.tool(annotations=READ)
async def search_sources(group_id: Group, course_id: Course, query: str, limit: int = 10) -> dict:
    """Search original uploaded passages (including ones with no published item yet)."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/sources/search",
                          params={"q": query, "limit": limit})


@mcp.tool(annotations=READ)
async def get_source(group_id: Group, course_id: Course, source_id: str) -> dict:
    """One original passage with document, page and origin."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/sources/{source_id}")


# ── Materials: upload, list, download ───────────────────────────────────────

@mcp.tool(annotations=WRITE)
async def upload_material(group_id: Group, course_id: Course,
                          file_path: Annotated[str, Field(description="Absolute path of a local PDF (max 50 MiB)")],
                          document_type: Literal["lecture", "exercise_sheet", "past_exam", "summary", "other"] = "lecture",
                          origin: Literal["official", "supplementary"] = "official") -> dict:
    """Upload a local PDF to a course. The server then extracts it and drafts a proposal batch for review;
    it is not published until a member publishes it. Re-uploading the same file is safe."""
    return await api.upload_pdf(group_id, course_id, Path(file_path).expanduser(), document_type, origin)


@mcp.tool(annotations=READ)
async def list_materials(group_id: Group, course_id: Course) -> dict:
    """Uploaded materials with processing status (awaiting_upload, queued, ... )."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/materials")


@mcp.tool(annotations=READ)
async def get_material(group_id: Group, course_id: Course, material_id: str) -> dict:
    """Processing status and the proposal batch (if any) of one material."""
    material = await api.call("GET", f"{course_path(group_id, course_id)}/materials/{material_id}")
    material.pop("download_url", None)
    return material


@mcp.tool(annotations=READ)
async def download_material(group_id: Group, course_id: Course, material_id: str) -> dict:
    """Download the original PDF into the workspace folder."""
    material = await api.call("GET", f"{course_path(group_id, course_id)}/materials/{material_id}")
    name = re.sub(r"[^\w.\- ]", "_", material["filename"])
    target = inside_workspace(f"materials/{material_id}-{name}")
    size = await api.download(material["download_url"], target)
    return {"saved_to": str(target), "bytes": size}


# ── Review and update the shared graph ──────────────────────────────────────

@mcp.tool(annotations=READ)
async def list_batches(group_id: Group, course_id: Course) -> dict:
    """Proposal batches (drafts from uploads) and their status."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/batches")


@mcp.tool(annotations=READ)
async def get_batch(group_id: Group, course_id: Course, batch_id: str) -> dict:
    """A draft proposal: items, relationships, lesson level, with citations."""
    return await api.call("GET", f"{course_path(group_id, course_id)}/batches/{batch_id}")


@mcp.tool(annotations=WRITE)
async def edit_batch(group_id: Group, course_id: Course, batch_id: str, revision: int,
                     base_graph_revision: int, proposal: dict) -> dict:
    """Replace a draft's proposal (keep the server-assigned item ids). Pass the batch's current
    revision and the course's current graph revision; stale values are rejected."""
    return await api.call("PUT", f"{course_path(group_id, course_id)}/batches/{batch_id}", body={
        "revision": revision, "base_graph_revision": base_graph_revision, "proposal": proposal})


@mcp.tool(annotations=PUBLISH)
async def publish_batch(group_id: Group, course_id: Course, batch_id: str, revision: int) -> dict:
    """Publish a reviewed draft into the SHARED graph for the whole group. Only call after the user
    has seen the batch (get_batch) and said to publish."""
    return await api.call("POST", f"{course_path(group_id, course_id)}/batches/{batch_id}/publish",
                          body={"revision": revision})


@mcp.tool(annotations=PUBLISH)
async def reject_batch(group_id: Group, course_id: Course, batch_id: str, revision: int) -> dict:
    """Reject a draft so it can never be published."""
    return await api.call("POST", f"{course_path(group_id, course_id)}/batches/{batch_id}/reject",
                          body={"revision": revision})


# ── Personal documents (profile, learning personality, personal graph) ──────

@mcp.tool(annotations=READ)
async def get_my_document(kind: Kind, save_as: str | None = None) -> dict:
    """The signed-in user's own document: profile, learning-personality or knowledge-graph.
    Returns {revision, document}; keep the revision for put_my_document."""
    doc = await api.call("GET", f"/me/documents/{kind}")
    if save_as:
        target = inside_workspace(re.sub(r"[^\w.\- ]", "_", save_as))
        target.write_text(json.dumps(doc, indent=2, ensure_ascii=False))
        return {"saved_to": str(target), "revision": doc["revision"]}
    return doc


@mcp.tool(annotations=WRITE)
async def put_my_document(kind: Kind, revision: int, document: dict) -> dict:
    """Replace the user's own document (max 256 KiB). `revision` must be the one you read (0 if none);
    a conflict means it changed, so re-read and merge instead of overwriting."""
    return await api.call("PUT", f"/me/documents/{kind}", body={"revision": revision, "document": document})


# ── The app's own AI ────────────────────────────────────────────────────────

@mcp.tool(annotations=READ)
async def ask_course_ai(group_id: Group, course_id: Course, question: str) -> dict:
    """Ask the platform's own source-grounded research AI about a course (Bedrock, cited answer).
    Limited to about 20 seconds; prefer search_knowledge for simple lookups."""
    return await api.call("POST", f"{course_path(group_id, course_id)}/chat/research",
                          body={"question": question, "max_seconds": 20})


@mcp.tool(annotations=WRITE)
async def explain_lesson_section(group_id: Group, topic_id: str, section: str, quote: str,
                                 mode: Literal["explain", "derive"] = "explain", question: str = "") -> dict:
    """The lesson tutor: explain or derive a selected passage of a published lesson section.
    The answer is saved to the user's insights for that topic. Limited to 5 requests a minute."""
    return await api.call("POST", f"/groups/{group_id}/topics/{topic_id}/insights", body={
        "section": section, "quote": quote, "mode": mode, "question": question})


ADAPT_INSTRUCTIONS = (
    "Teach the material below to this learner. Use their learning_personality and profile to choose depth, "
    "pace, analogies, and ordering; start from prerequisites they have not covered. Stay faithful to the "
    "material and its citations, say which parts are your additions, and never invent sources. If the "
    "learner documents are empty, say so and ask one question to learn their preferences instead of guessing.")


async def adaptation_bundle(group_id: str, course_id: str, topic: str, item_id: str | None) -> dict:
    base = course_path(group_id, course_id)
    personality = await api.call("GET", "/me/documents/learning-personality")
    profile = await api.call("GET", "/me/documents/profile")
    if item_id is None:
        hits = (await api.call("GET", f"{base}/knowledge/search", params={"q": topic, "limit": 3}))["items"]
        if not hits:
            raise ApiError("No published knowledge matches that topic yet.")
        item_id = str(hits[0]["id"])
    item = await api.call("GET", f"{base}/knowledge/{item_id}")
    links = await api.call("GET", f"{base}/knowledge/{item_id}/neighbors", params={"limit": 20})
    return {"instructions": ADAPT_INSTRUCTIONS,
            "learner": {"learning_personality": personality["document"], "profile": profile["document"]},
            "material": {"item": item, "linked_items": links["links"]}}


@mcp.tool(annotations=READ)
async def adapt_to_me(group_id: Group, course_id: Course,
                      topic: Annotated[str, Field(description="What to learn, e.g. 'Kalman filter update step'")],
                      item_id: Annotated[str | None, Field(description="Skip the search and use this item")] = None) -> dict:
    """Everything needed to teach a topic to THIS user: their learning personality and profile, the published
    knowledge item with citations, and its prerequisites and related items. You (the client's own model)
    write the adapted explanation from this bundle; nothing is sent to the platform's AI."""
    return await adaptation_bundle(group_id, course_id, topic, item_id)


@mcp.prompt(name="adapt_to_me", description="Explain a course topic adapted to my learning style")
def adapt_prompt(group_id: str, course_id: str, topic: str) -> str:
    return (f"Call the adapt_to_me tool with group_id={group_id}, course_id={course_id}, topic={topic!r}, "
            f"then follow the instructions in its result to explain the topic to me.")


def main() -> None:
    mcp.run("stdio")


if __name__ == "__main__":
    main()
