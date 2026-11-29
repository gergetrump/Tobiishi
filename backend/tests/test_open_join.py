# Verify discovery and joining of open groups, offline with a fake connection and against PostgreSQL when available.
import os
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import access_claims
from app.main import app


class FakeResult:
    def __init__(self, row=None, rows=()):
        self.row, self.rows = row, list(rows)

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.rows


class FakeConn:
    def __init__(self, group_row=None, rows=()):
        self.group_row, self.rows, self.calls = group_row, rows, []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=()):
        self.calls.append((" ".join(sql.split()), params))
        if sql.lstrip().startswith("SELECT open_join"):
            return FakeResult(row=self.group_row)
        return FakeResult(rows=self.rows)


class OpenJoinRouteTests(TestCase):
    def setUp(self):
        self.sub = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_public_list_is_not_shadowed_and_returns_only_the_public_shape(self):
        row = {"id": str(uuid4()), "name": "Open group", "description": None, "member_count": 3, "joined": False}
        conn = FakeConn(rows=[row])
        with patch("app.routes.groups.connect", return_value=conn):
            response = self.client.get("/api/groups/public")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [row])
        sql, params = conn.calls[0]
        self.assertNotIn("owner_sub", sql)
        self.assertIn("WHERE g.open_join", sql)
        self.assertIn("LIMIT 50", sql)
        self.assertEqual(params, (self.sub,))

    def test_join_of_missing_or_closed_group_is_404_without_inserting(self):
        for group_row in (None, {"open_join": False}):
            conn = FakeConn(group_row=group_row)
            with patch("app.routes.groups.connect", return_value=conn):
                response = self.client.post(f"/api/groups/{uuid4()}/join")
            self.assertEqual(response.status_code, 404)
            self.assertFalse(any("INSERT" in sql for sql, _ in conn.calls))

    def test_join_of_open_group_locks_and_inserts_idempotently(self):
        conn = FakeConn(group_row={"open_join": True})
        group_id = uuid4()
        with patch("app.routes.groups.connect", return_value=conn):
            response = self.client.post(f"/api/groups/{group_id}/join")
        self.assertEqual(response.status_code, 204)
        self.assertIn("FOR UPDATE", conn.calls[0][0])
        self.assertIn("ON CONFLICT DO NOTHING", conn.calls[1][0])
        self.assertEqual(conn.calls[1][1], (group_id, self.sub))


@skipUnless(os.getenv("TOBIISHI_TEST_DATABASE_URL"), "requires disposable PostgreSQL")
class OpenJoinDatabaseTests(TestCase):
    @classmethod
    def setUpClass(cls):
        from tests.graph_support import bootstrap
        cls.database_env = patch.dict(os.environ, {"DATABASE_URL": bootstrap(), "MATERIALS_BUCKET": "test"})
        cls.database_env.start()
        cls.addClassCleanup(cls.database_env.stop)

    def setUp(self):
        self.sub = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def open_group(self, name):
        import psycopg
        group = self.client.post("/api/groups", json={"name": name}).json()
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            conn.execute("UPDATE study_groups SET open_join = true WHERE id = %s", (group["id"],))
        return group["id"]

    def test_discover_join_and_privacy(self):
        owner = self.sub
        open_id = self.open_group("Open synthetic group")
        closed_id = self.client.post("/api/groups", json={"name": "Closed synthetic group"}).json()["id"]
        self.sub = str(uuid4())

        listed = {g["id"]: g for g in self.client.get("/api/groups/public").json()}
        self.assertEqual(listed[open_id]["member_count"], 1)
        self.assertFalse(listed[open_id]["joined"])
        self.assertNotIn(closed_id, listed)
        self.assertEqual(set(listed[open_id]), {"id", "name", "description", "member_count", "joined"})

        self.assertEqual(self.client.get(f"/api/groups/{open_id}/configuration").status_code, 404)
        self.assertEqual(self.client.post(f"/api/groups/{closed_id}/join").status_code, 404)
        self.assertEqual(self.client.post(f"/api/groups/{uuid4()}/join").status_code, 404)
        self.assertEqual(self.client.post(f"/api/groups/{open_id}/join").status_code, 204)
        self.assertEqual(self.client.post(f"/api/groups/{open_id}/join").status_code, 204)

        config = self.client.get(f"/api/groups/{open_id}/configuration")
        self.assertEqual(config.status_code, 200)
        self.assertEqual(config.json()["revision"], 1)
        again = {g["id"]: g for g in self.client.get("/api/groups/public").json()}
        self.assertEqual(again[open_id]["member_count"], 2)
        self.assertTrue(again[open_id]["joined"])
        mine = [g for g in self.client.get("/api/groups").json() if g["id"] == open_id]
        self.assertEqual(mine[0]["owner_sub"], owner)
        self.assertEqual(self.client.get(f"/api/groups/{closed_id}/configuration").status_code, 404)
