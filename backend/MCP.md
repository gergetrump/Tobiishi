# Optional remote MCP access

`POST /api/mcp` provides five read-only tools: `search_knowledge`,
`get_knowledge_item`, `get_relationships`, `search_sources`, and `get_source`.
Each call requires explicit `group_id` and `course_id` UUIDs and checks current
PostgreSQL membership. Item tools read published knowledge; source tools can
also read indexed uploaded passages that have no published item. Citations keep
the original document, page, and origin. Proposals are never queried. No tool
can publish, edit the graph, search the web, or fetch a caller-supplied URL.

The transport returns JSON and keeps no MCP sessions. It supports
`2026-07-28` (`server/discover`, per-request `_meta`, `Mcp-Method`, and `Mcp-Name`)
and `2025-11-25`, `2025-06-18`, `2025-03-26` (`initialize` followed by
`notifications/initialized`). Clients must send `Accept: application/json,
text/event-stream` and `Content-Type: application/json`; subsequent legacy
requests carry `MCP-Protocol-Version`. GET and DELETE return 405 after
authentication. There is no standalone SSE stream, subscription, or session ID.
These choices follow the [modern transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
and [legacy transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

Requests are limited to 32 KiB, search queries to 2,000 characters and 20 hits,
relationship reads to 40 edges, and returned evidence to 512 KiB before its
JSON/text representations. Search uses one bounded embedding call. Database
reads use statement timeouts; a result exceeding a limit is an explicit tool
error, not evidence that the course contains no answer. Reads use the existing
30-second HTTP API path; long research remains the app chat's separate workflow.

## Deployment configuration

MCP is disabled with HTTP 503 until its required settings are provided:

| Environment variable | Value |
| --- | --- |
| `MCP_RESOURCE_URI` | Exact public HTTPS URI, e.g. `https://courses.example.org/api/mcp`. This is the required access-token `aud`. |
| `MCP_AUTHORIZATION_SERVER` | Existing Cognito pool issuer, e.g. `https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ImaKPs6Jl`. |
| `MCP_READ_SCOPE` | Pool resource-server custom scope, e.g. `tobiishi-mcp/read`. |
| `MCP_TRUSTED_JWKS` | Vetted public JWKS JSON obtained from the configured pool's `/.well-known/jwks.json`. |
| `MCP_JWKS_FETCH_ENABLED` | Default `false`. Set `true` only in a deployment with explicit HTTPS egress to the configured issuer. |
| `MCP_ALLOWED_ORIGINS` | Optional comma-separated browser origins. The resource origin is always allowed; native clients may omit `Origin`. |

The existing private API subnets have no internet egress. Terraform therefore
uses `mcp_trusted_jwks` and keeps live fetching disabled. Validate the public
keys against the pool issuer during deployment. Monitor Cognito signing-key
rotation and replace the trusted JWKS/redeploy before clients use new keys;
unknown keys fail closed with 401. An unavailable verifier returns 503.
Alternatively, deliberately provision an appropriate egress path and enable
issuer-fixed live fetching (five-minute JWKS cache, three-second fetch timeout).
This implementation adds no NAT or identity provider.

API Gateway must leave GET/POST/DELETE `/api/mcp` and GET
`/api/.well-known/oauth-protected-resource` at authorization type `NONE`.
The application verifies every MCP bearer token itself so the 401 challenge
survives the gateway. Existing API routes retain their JWT authorizer.
CloudFront must forward `/api/*`, `Authorization`, `Origin`, `Content-Type`,
`Accept`, `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` without caching
authenticated responses. Browser CORS is not enabled by this adapter; native or
server-side MCP clients are the supported integration path.

## Cognito and client setup

The teammate maintaining the existing Cognito stack must configure its domain,
a custom resource-server `read` scope, and an OAuth app client permitting that
scope. A pre-registered public client uses authorization code with PKCE S256,
an exact registered callback URI, and no client secret. Request both the read
scope and `resource=<MCP_RESOURCE_URI>` at authorization. Exchange the code at
the discovered token endpoint with its PKCE verifier. Refresh through Cognito;
do not forward the MCP token to other APIs. Cognito's [resource binding](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html)
sets the access token's `aud`; ordinary app/SRP access tokens lacking it are
rejected. Machine-to-machine client credentials do not represent a group member.

On 401, read `WWW-Authenticate: Bearer resource_metadata="…", scope="…"`.
That URL returns public [protected-resource metadata](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
with `authorization_servers` pointing to the configured Cognito issuer. The
external client retrieves `<issuer>/.well-known/openid-configuration` for the
real domain's authorization endpoint (`/oauth2/authorize`) and token endpoint
(`/oauth2/token`). The adapter never fabricates authorization-server metadata
or discovers keys from untrusted token `iss`/`jku` fields. It verifies RS256,
issuer, signature, expiry, issue time, `token_use=access`, exact resource audience,
subject, client identity, and required scope. Offline JWT checks do not detect
token revocation; use short Cognito access-token lifetimes. PostgreSQL membership
revocations take effect on subsequent reads. [Cognito verification guidance](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html)

The existing web clients currently allow only `openid`/`email`; they do not
provide this custom scope automatically. Clients supporting pre-registered OAuth
client IDs can use the setup above. Cognito now supports [dynamic registration](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-dynamic-client-registration.html)
on Essentials/Plus when explicitly enabled, with a discovery-advertised
registration endpoint. This branch does not enable it or change the shared pool.
Clients requiring automatic registration or client ID metadata documents need
their matching provider setup verified before use. No universal client
compatibility is claimed.

## Verification

Run `python -m unittest tests.test_mcp_access` from `backend/`. Signed synthetic
RSA tokens exercise the actual verifier, discovery/challenges, both protocol
eras, read-only tool schemas, malformed requests, scope/audience/signature
rejection, origin checks, and explicit offline/live JWKS behavior. Set
`TOBIISHI_TEST_DATABASE_URL` to a disposable database named `tobiishi_test` with
pgvector to additionally check real reads, citations, unpublished-proposal
exclusion, course isolation, outsiders, and membership revocation. Only the
embedding provider is mocked for those database searches. No live AWS calls
or private course documents are needed.

Local verification on 28 November 2026 also used the official Python MCP SDK
2.3.0 against a loopback HTTP server with signed fixture tokens. Its automatic
mode negotiated `2026-07-28`; legacy mode negotiated `2025-11-25`. Both listed
five tools and completed a tool call. Only the graph query was replaced with
synthetic data for this transport check; it did not test a live Cognito client.
The full backend suite passed all 60 tests without skips on Python 3.12 in CI
and host Python 3.13 with disposable PostgreSQL 16 and pgvector, including both MCP database tests.
Deployment packaging and CI target Python 3.12; no AWS deployment was performed.
