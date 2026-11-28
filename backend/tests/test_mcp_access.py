"""Real signed-token authentication, HTTP transport, and scoped PostgreSQL reads."""
import base64
import json
import os
import time
from pathlib import Path
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import uuid4

import jwt
import psycopg
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm

from app import mcp
from app.mcp_auth import jwks_client, trusted_keys


class SignedMCPTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.jwk = {**RSAAlgorithm.to_jwk(cls.key.public_key(), as_dict=True),
                   "kid": "synthetic-cognito-key", "alg": "RS256", "use": "sig"}
        cls.issuer = "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_TestPool"
        cls.resource = "https://courses.example.invalid/api/mcp"
        cls.scope = "tobiishi-mcp/read"
        cls.settings = {
            "MCP_RESOURCE_URI": cls.resource, "MCP_AUTHORIZATION_SERVER": cls.issuer,
            "MCP_READ_SCOPE": cls.scope, "MCP_TRUSTED_JWKS": json.dumps({"keys": [cls.jwk]}),
            "MCP_JWKS_FETCH_ENABLED": "false", "MCP_ALLOWED_ORIGINS": "",
        }
        cls.vector = "[" + ",".join(["0.1"] * 1024) + "]"

    def setUp(self):
        self.environment = patch.dict(os.environ, self.settings)
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.app = FastAPI()
        self.app.include_router(mcp.router)
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.sub = str(uuid4())

    def token(self, overrides=None, remove=(), key=None, headers=None):
        claims = {"sub": self.sub, "iss": self.issuer, "aud": self.resource, "client_id": "registered-mcp-client",
                  "token_use": "access", "scope": self.scope, "iat": int(time.time()), "exp": int(time.time()) + 300}
        claims.update(overrides or {})
        for name in remove:
            claims.pop(name, None)
        return jwt.encode(claims, key or self.key, algorithm="RS256", headers=headers or {"kid": self.jwk["kid"]})

    def post(self, method="tools/list", params=None, *, modern=False, token=None, headers=None, request_id=1):
        params = dict(params or {})
        request_headers = {"Authorization": "Bearer " + (token or self.token()),
                           "Accept": "application/json, text/event-stream"}
        if modern:
            params["_meta"] = {mcp.META_PREFIX + "protocolVersion": mcp.MODERN_VERSION,
                               mcp.META_PREFIX + "clientCapabilities": {}}
            request_headers.update({"MCP-Protocol-Version": mcp.MODERN_VERSION, "Mcp-Method": method})
            if method == "tools/call":
                request_headers["Mcp-Name"] = params.get("name", "")
        else:
            request_headers["MCP-Protocol-Version"] = "2025-11-25"
        request_headers.update(headers or {})
        message = {"jsonrpc": "2.0", "method": method, "params": params}
        if request_id is not None:
            message["id"] = request_id
        return self.client.post("/api/mcp", json=message, headers=request_headers)


class MCPTransportTests(SignedMCPTests):
    def test_gateway_claims_do_not_replace_resource_server_verification(self):
        @self.app.middleware("http")
        async def gateway_context(request, call_next):
            request.scope["aws.event"] = {"requestContext": {"authorizer": {"jwt": {"claims": {
                "sub": self.sub, "token_use": "access", "scope": self.scope,
            }}}}}
            return await call_next(request)
        self.assertEqual(self.client.post("/api/mcp", json={}).status_code, 401)

    def test_metadata_and_unauthenticated_oauth_challenge(self):
        metadata = self.client.get("/api/.well-known/oauth-protected-resource")
        self.assertEqual(metadata.status_code, 200)
        self.assertEqual(metadata.json()["resource"], self.resource)
        self.assertEqual(metadata.json()["authorization_servers"], [self.issuer])
        self.assertEqual(metadata.json()["scopes_supported"], [self.scope])
        denied = self.client.post("/api/mcp", json={})
        self.assertEqual(denied.status_code, 401)
        self.assertIn('resource_metadata="https://courses.example.invalid/api/.well-known/oauth-protected-resource"',
                      denied.headers["www-authenticate"])
        self.assertIn(f'scope="{self.scope}"', denied.headers["www-authenticate"])

    def test_missing_configuration_is_unavailable_and_cannot_disable_auth(self):
        for setting in ("MCP_RESOURCE_URI", "MCP_AUTHORIZATION_SERVER", "MCP_READ_SCOPE"):
            with self.subTest(setting=setting), patch.dict(os.environ, {setting: ""}):
                self.assertEqual(self.post().status_code, 503)
                self.assertEqual(self.client.get("/api/.well-known/oauth-protected-resource").status_code, 503)
        with patch.dict(os.environ, {"MCP_TRUSTED_JWKS": ""}):
            self.assertEqual(self.post().status_code, 503)
        with patch.dict(os.environ, {"MCP_AUTHORIZATION_SERVER": "https://attacker.example/keys"}):
            self.assertEqual(self.post().status_code, 503)

    def test_rejects_invalid_signature_claims_and_unrelated_tokens(self):
        outsider_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cases = [
            self.token({"exp": int(time.time()) - 1}), self.token({"iat": int(time.time()) + 600}),
            self.token({"iss": "https://another.example/issuer"}), self.token({"aud": "other-api"}),
            self.token(remove=("aud",)), self.token({"aud": [self.resource, "another-resource"]}),
            self.token({"token_use": "id"}), self.token(remove=("exp",)), self.token(remove=("client_id",)),
            self.token(key=outsider_key), self.token(headers={"kid": "untrusted-key", "jku": "https://attacker.example/keys"}),
            jwt.encode({"sub": self.sub}, "synthetic-hmac-key-at-least-32-bytes", algorithm="HS256", headers={"kid": self.jwk["kid"]}),
            "not.a.valid-token",
        ]
        with patch("app.mcp_auth.jwks_client") as fetch:
            for token in cases:
                with self.subTest(token_case=cases.index(token)):
                    response = self.post(token=token)
                    self.assertEqual(response.status_code, 401)
                    self.assertIn('error="invalid_token"', response.headers["www-authenticate"])
            fetch.assert_not_called()
        with patch("app.mcp_auth.jwks_client") as fetch:
            trusted = self.post(token=self.token(headers={"kid": self.jwk["kid"], "jku": "https://attacker.example/keys"}))
            self.assertEqual(trusted.status_code, 200)
            fetch.assert_not_called()
        missing_scope = self.post(token=self.token({"scope": "openid unrelated/read"}))
        self.assertEqual(missing_scope.status_code, 403)
        self.assertIn('error="insufficient_scope"', missing_scope.headers["www-authenticate"])

    def test_live_fetch_is_explicit_and_fixed_to_configured_issuer(self):
        key = jwt.PyJWK.from_dict(self.jwk)
        with patch.dict(os.environ, {"MCP_TRUSTED_JWKS": "", "MCP_JWKS_FETCH_ENABLED": "true"}), \
                patch("app.mcp_auth.jwks_client") as fetch:
            fetch.return_value.get_signing_key_from_jwt.return_value = key
            self.assertEqual(self.post().status_code, 200)
            fetch.assert_called_once_with(self.issuer)
            fetch.return_value.get_signing_key_from_jwt.side_effect = jwt.PyJWKClientConnectionError("offline")
            self.assertEqual(self.post().status_code, 503)
        jwks_client.cache_clear()
        with patch("app.mcp_auth.jwt.PyJWKClient") as constructor:
            jwks_client(self.issuer)
            constructor.assert_called_once_with(self.issuer + "/.well-known/jwks.json", lifespan=300, timeout=3)
        jwks_client.cache_clear()

    def test_trusted_keys_reject_bad_configuration_and_rotation_fails_closed(self):
        for encoded in ("not-json", '{"keys": []}', json.dumps({"keys": [self.jwk, self.jwk]})):
            with self.subTest(encoded=encoded), patch.dict(os.environ, {"MCP_TRUSTED_JWKS": encoded}):
                self.assertEqual(self.post().status_code, 503)
        with patch.dict(os.environ, {"MCP_TRUSTED_JWKS": json.dumps({"keys": [{**self.jwk, "kid": "rotated"}]})}):
            self.assertEqual(self.post().status_code, 401)
        trusted_keys.cache_clear()

    def test_origin_validation_and_transport_methods(self):
        self.assertEqual(self.post(headers={"Origin": "https://attacker.example"}).status_code, 403)
        self.assertEqual(self.post(headers={"Origin": "https://courses.example.invalid"}).status_code, 200)
        self.assertEqual(self.client.get("/api/mcp").status_code, 401)
        for method in (self.client.get, self.client.delete):
            response = method("/api/mcp", headers={"Authorization": "Bearer " + self.token()})
            self.assertEqual(response.status_code, 405)
            self.assertEqual(response.headers["allow"], "POST")

    def test_legacy_initialization_and_notifications(self):
        for version in mcp.LEGACY_VERSIONS:
            response = self.post("initialize", {"protocolVersion": version, "capabilities": {},
                                                "clientInfo": {"name": "fixture", "version": "1"}},
                                 headers={"MCP-Protocol-Version": version})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["result"]["protocolVersion"], version)
            self.assertEqual(response.json()["result"]["capabilities"], {"tools": {}})
            self.assertNotIn("mcp-session-id", response.headers)
        notification = self.post("notifications/initialized", request_id=None)
        self.assertEqual(notification.status_code, 202)
        self.assertEqual(notification.content, b"")
        with patch("app.mcp.call_tool") as execute:
            self.assertEqual(self.post("tools/call", {"name": "get_source", "arguments": {}}, request_id=None).status_code, 400)
            execute.assert_not_called()

    def test_current_discovery_listing_and_header_validation(self):
        discovery = self.post("server/discover", modern=True).json()["result"]
        self.assertEqual(discovery["resultType"], "complete")
        self.assertEqual(discovery["supportedVersions"], list(mcp.SUPPORTED_VERSIONS))
        self.assertEqual((discovery["ttlMs"], discovery["cacheScope"]), (0, "private"))
        response = self.post(modern=True)
        self.assertEqual(response.status_code, 200)
        tools = response.json()["result"]["tools"]
        self.assertEqual([tool["name"] for tool in tools], list(mcp.TOOLS))
        self.assertTrue(all(tool["annotations"]["readOnlyHint"] for tool in tools))
        for overrides in ({"MCP-Protocol-Version": ""}, {"Mcp-Method": "tools/call"}):
            mismatch = self.post(modern=True, headers=overrides)
            self.assertEqual(mismatch.status_code, 400)
            self.assertEqual(mismatch.json()["error"]["code"], -32020)
        mismatch = self.post("tools/call", {"name": "get_source"}, modern=True, headers={"Mcp-Name": "search_sources"})
        self.assertEqual(mismatch.json()["error"]["code"], -32020)
        encoded_name = "=?base64?" + base64.b64encode(b"get_source").decode() + "?="
        decoded = self.post("tools/call", {"name": "get_source", "arguments": {}}, modern=True,
                            headers={"Mcp-Name": encoded_name})
        self.assertEqual(decoded.json()["error"]["code"], -32602)
        unsupported = self.post(headers={"MCP-Protocol-Version": "2099-01-01"})
        self.assertEqual(unsupported.status_code, 400)
        self.assertEqual(unsupported.json()["error"]["code"], -32022)
        self.assertEqual(unsupported.json()["error"]["data"]["supported"], list(mcp.SUPPORTED_VERSIONS))
        self.assertEqual(self.post("write_graph", modern=True).status_code, 404)

    def test_tool_validation_and_bounded_result(self):
        args = {"group_id": str(uuid4()), "course_id": str(uuid4()), "query": "Bayes"}
        for invalid in ({**args, "limit": 21}, {**args, "limit": True}, {**args, "url": "https://example.invalid"},
                        {**args, "group_id": "not-a-uuid"}, {**args, "query": " "}):
            response = self.post("tools/call", {"name": "search_knowledge", "arguments": invalid})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json()["error"]["code"], -32602)
        with patch("app.mcp.queries.hybrid_search", return_value=[{"content": "x" * mcp.MAX_RESULT_BYTES}]):
            result = self.post("tools/call", {"name": "search_knowledge", "arguments": args}).json()["result"]
            self.assertTrue(result["isError"])
            self.assertNotIn("structuredContent", result)
        self.assertEqual(self.post("tools/call", {"name": "web_search", "arguments": args}).status_code, 400)

    def test_jsonrpc_and_http_validation(self):
        headers = {"Authorization": "Bearer " + self.token(), "Accept": "application/json, text/event-stream",
                   "Content-Type": "application/json"}
        self.assertEqual(self.client.post("/api/mcp", content="{", headers=headers).json()["error"]["code"], -32700)
        for payload in ([], {"jsonrpc": "2.0", "method": "tools/list", "id": None},
                        {"jsonrpc": "2.0", "method": "tools/list", "id": True}):
            self.assertEqual(self.client.post("/api/mcp", json=payload, headers=headers).json()["error"]["code"], -32600)
        self.assertEqual(self.post(headers={"Accept": "application/json"}).status_code, 406)
        self.assertEqual(self.post(headers={"Content-Type": "text/plain"}).status_code, 415)
        self.assertEqual(self.client.post("/api/mcp", content="x" * (mcp.MAX_REQUEST_BYTES + 1), headers=headers).status_code, 413)

    def test_modern_metadata_is_required(self):
        headers = {"Authorization": "Bearer " + self.token(), "Accept": "application/json, text/event-stream",
                   "MCP-Protocol-Version": mcp.MODERN_VERSION, "Mcp-Method": "tools/list"}
        for meta in ({}, {mcp.META_PREFIX + "protocolVersion": mcp.MODERN_VERSION}):
            response = self.client.post("/api/mcp", headers=headers,
                                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {"_meta": meta}})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json()["error"]["code"], -32602)


@skipUnless(os.getenv("TOBIISHI_TEST_DATABASE_URL"), "requires disposable PostgreSQL")
class MCPDatabaseTests(SignedMCPTests):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.database_url = os.environ["TOBIISHI_TEST_DATABASE_URL"]
        with psycopg.connect(cls.database_url) as conn:
            if conn.execute("SELECT current_database()").fetchone()[0] != "tobiishi_test":
                raise RuntimeError("Use a disposable database named tobiishi_test.")
            conn.execute("DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='tobiishi_app') THEN CREATE ROLE tobiishi_app; END IF; END $$")
            conn.execute("CREATE TABLE IF NOT EXISTS schema_revisions (revision integer PRIMARY KEY)")
            revisions = {row[0] for row in conn.execute("SELECT revision FROM schema_revisions").fetchall()}
            for script in sorted(Path(__file__).parents[1].joinpath("app/sql").glob("*.sql")):
                if int(script.name.split("_", 1)[0]) not in revisions:
                    conn.execute(script.read_text())

    def setUp(self):
        super().setUp()
        self.database_env = patch.dict(os.environ, {"DATABASE_URL": self.database_url})
        self.database_env.start()
        self.addCleanup(self.database_env.stop)
        self.group, self.course, self.item, self.source, self.material, self.proposal, self.related = [uuid4() for _ in range(7)]
        with psycopg.connect(self.database_url) as conn:
            conn.execute("INSERT INTO study_groups(id,name,owner_sub) VALUES (%s,'MCP fixture',%s)", (self.group, self.sub))
            conn.execute("INSERT INTO study_group_members(group_id,user_sub) VALUES (%s,%s)", (self.group, self.sub))
            conn.execute("INSERT INTO courses(id,group_id,name) VALUES (%s,%s,'Synthetic course')", (self.course, self.group))
            conn.execute("INSERT INTO materials(id,group_id,uploader_sub,filename,object_key,sha256,course_id,document_type,origin) VALUES (%s,%s,%s,'fixture.pdf',%s,'synthetic',%s,'lecture','official')",
                         (self.material, self.group, self.sub, str(self.material), self.course))
            conn.execute("INSERT INTO source_chunks(id,material_id,group_id,course_id,page,text,extraction) VALUES (%s,%s,%s,%s,2,'Bayes synthetic source passage','native')",
                         (self.source, self.material, self.group, self.course))
            conn.execute("INSERT INTO knowledge_items(id,group_id,course_id,kind,title,content,embedding) VALUES (%s,%s,%s,'definition','Bayes synthetic','Published synthetic knowledge',%s::vector)",
                         (self.item, self.group, self.course, self.vector))
            conn.execute("INSERT INTO knowledge_items(id,group_id,course_id,kind,title,content,embedding) VALUES (%s,%s,%s,'definition','Conditional probability','A related definition',%s::vector)",
                         (self.related, self.group, self.course, self.vector))
            conn.execute("INSERT INTO knowledge_links(group_id,course_id,source_id,target_id,type,inferred,rationale,citations) VALUES (%s,%s,%s,%s,'requires',false,'Source relationship','[]')",
                         (self.group, self.course, self.item, self.related))
            conn.execute("INSERT INTO item_citations(group_id,course_id,item_id,source_id,quote,fingerprint) VALUES (%s,%s,%s,%s,'Bayes synthetic source passage','synthetic-citation')",
                         (self.group, self.course, self.item, self.source))
            conn.execute("INSERT INTO proposal_batches(id,material_id,group_id,course_id,status,base_graph_revision,proposal) VALUES (%s,%s,%s,%s,'review',0,%s::jsonb)",
                         (self.proposal, self.material, self.group, self.course,
                          json.dumps({"items": [{"id": str(uuid4()), "title": "Bayes UNPUBLISHED_PROPOSAL", "content": "UNPUBLISHED_PROPOSAL"}], "links": [], "notices": []})))

    def call(self, name, extra, *, token=None):
        args = {"group_id": str(self.group), "course_id": str(self.course), **extra}
        response = self.post("tools/call", {"name": name, "arguments": args}, modern=True, token=token)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["result"]

    def test_real_reads_citations_search_and_membership_revocation(self):
        item = self.call("get_knowledge_item", {"item_id": str(self.item)})
        self.assertFalse(item["isError"])
        self.assertEqual(item["structuredContent"]["id"], str(self.item))
        self.assertEqual(item["structuredContent"]["citations"][0]["source_id"], str(self.source))
        relationship = self.call("get_relationships", {"item_id": str(self.item), "direction": "outgoing"})
        self.assertEqual(relationship["structuredContent"]["relationships"][0]["target_id"], str(self.related))
        self.assertEqual(self.call("get_source", {"source_id": str(self.source)})["structuredContent"]["origin"], "official")
        with patch("app.services.queries.embed", return_value=[0.1] * 1024):
            for name in ("search_knowledge", "search_sources"):
                result = self.call(name, {"query": "Bayes"})
                self.assertFalse(result["isError"])
                self.assertTrue(result["structuredContent"]["results"])
                self.assertNotIn("UNPUBLISHED_PROPOSAL", json.dumps(result))
        outsider = self.token({"sub": str(uuid4())})
        for name, extra in (("get_knowledge_item", {"item_id": str(self.item)}),
                            ("get_source", {"source_id": str(self.source)}),
                            ("get_relationships", {"item_id": str(self.item)}),
                            ("search_knowledge", {"query": "Bayes"}), ("search_sources", {"query": "Bayes"})):
            denied = self.call(name, extra, token=outsider)
            self.assertTrue(denied["isError"])
            self.assertNotIn("structuredContent", denied)
        with psycopg.connect(self.database_url) as conn:
            conn.execute("DELETE FROM study_group_members WHERE group_id=%s AND user_sub=%s", (self.group, self.sub))
        self.assertTrue(self.call("get_source", {"source_id": str(self.source)})["isError"])

    def test_ids_cannot_cross_course_scope(self):
        other_course, other_item, other_source, other_material = uuid4(), uuid4(), uuid4(), uuid4()
        with psycopg.connect(self.database_url) as conn:
            conn.execute("INSERT INTO courses(id,group_id,name) VALUES (%s,%s,'Other course')", (other_course, self.group))
            conn.execute("INSERT INTO knowledge_items(id,group_id,course_id,kind,title,content,embedding) VALUES (%s,%s,%s,'definition','Private other course','Must not leak',%s::vector)",
                         (other_item, self.group, other_course, self.vector))
            conn.execute("INSERT INTO materials(id,group_id,uploader_sub,object_key,sha256,course_id) VALUES (%s,%s,%s,%s,'synthetic',%s)",
                         (other_material, self.group, self.sub, str(other_material), other_course))
            conn.execute("INSERT INTO source_chunks(id,material_id,group_id,course_id,page,text,extraction) VALUES (%s,%s,%s,%s,3,'Other course source','native')",
                         (other_source, other_material, self.group, other_course))
        self.assertTrue(self.call("get_knowledge_item", {"item_id": str(other_item)})["isError"])
        self.assertTrue(self.call("get_source", {"source_id": str(other_source)})["isError"])
        self.assertEqual(self.call("get_relationships", {"item_id": str(other_item)})["structuredContent"]["relationships"], [])
