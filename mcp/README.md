# Tobiishi MCP (prototype)

A local stdio MCP server that lets any MCP client (Claude Code, Claude Desktop, ...) work with the study
platform as the signed-in member. It wraps the existing REST API, so the backend still enforces membership
on every call; the server adds no rules or privileges of its own.

This is separate from the read-only remote endpoint in [`backend/MCP.md`](../backend/MCP.md). That endpoint
is for hosted clients and needs Cognito OAuth setup. This one is for the person's own machine and covers
writes and the app's AI.

## Tools (22)

| Area | Tools |
| --- | --- |
| Discover | `list_groups`, `list_courses` |
| Study graph (read / download) | `get_graph` (`save_as` writes JSON to the workspace), `search_knowledge`, `get_knowledge_item`, `get_neighbors`, `search_sources`, `get_source` |
| Materials | `upload_material` (local PDF), `list_materials`, `get_material`, `download_material` |
| Update the shared graph | `list_batches`, `get_batch`, `edit_batch`, `publish_batch`, `reject_batch` |
| Personal documents | `get_my_document`, `put_my_document` (`profile`, `learning-personality`, `knowledge-graph`; revision-checked) |
| The app's AI | `ask_course_ai` (source-grounded research), `explain_lesson_section` (lesson tutor) |
| Adapt to me | `adapt_to_me` tool and prompt |

`adapt_to_me` does not call the platform's model. It returns the user's learning personality and profile,
the published item with citations, and its prerequisites, plus instructions. The client's own model writes
the adaptation. That works in every client (no MCP sampling needed) and keeps Bedrock cost at zero.

Safety defaults: uploads accept only real `.pdf` files up to 50 MiB; downloads and exports are written only
inside `TOBIISHI_MCP_DIR` (default `~/tobiishi-mcp`); `publish_batch` and `reject_batch` are marked
destructive so clients ask first; a stale revision is reported as a conflict, never overwritten.

## Run

```sh
cd mcp && python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
export TOBIISHI_ACCESS_TOKEN=<Cognito access token>   # or TOBIISHI_TOKEN_FILE=path
claude mcp add tobiishi -e TOBIISHI_TOKEN_FILE=~/.tobiishi-token -- "$PWD/.venv/bin/tobiishi-mcp"
```

`TOBIISHI_API_URL` defaults to the testing site's `/api`. Cognito access tokens last about an hour; the
token file is re-read on every call, so replacing it is enough.

## Test

`.venv/bin/python -m pytest` (7 tests: backend mocked with `httpx.MockTransport`; upload flow, adapt bundle,
path confinement, conflict reporting, missing token). The server was also started over real stdio and listed
all tools through the official client.

## Not done yet

- Sign-in: the token is pasted in. The web app uses SRP, so a `login` command (or the OAuth remote
  endpoint once Cognito has the MCP scope) is the next step.
- Not run against the live testing site: that needs a signed-in token.
- No tool for creating groups/courses, invites, or deleting materials. Deliberately left out of the prototype.
