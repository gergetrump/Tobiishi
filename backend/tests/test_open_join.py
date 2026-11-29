# Verify discovery and joining of open groups, offline with a fake connection and against PostgreSQL when available.
import os
from pathlib import Path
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
    def __init__(self, group_row=None, rows=(), member=True):
        self.group_row, self.rows, self.member, self.calls = group_row, rows, member, []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=()):
        self.calls.append((" ".join(sql.split()), params))
        if sql.lstrip().startswith(("SELECT open_join", "SELECT owner_sub")):
            return FakeResult(row=self.group_row)
        if "FROM study_group_members WHERE group_id" in sql and sql.lstrip().startswith("SELECT 1"):
            return FakeResult(row={"?column?": 1} if self.member else None)
        return FakeResult(rows=self.rows)


class RouteCase(TestCase):
    def setUp(self):
        self.sub = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)


class OpenJoinRouteTests(RouteCase):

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


class LeaveRouteTests(RouteCase):
    def leave(self, conn):
        with patch("app.routes.groups.connect", return_value=conn):
            return self.client.post(f"/api/groups/{uuid4()}/leave")

    def deletes(self, conn):
        return [sql for sql, _ in conn.calls if sql.startswith("DELETE")]

    def test_member_leaves(self):
        conn = FakeConn(group_row={"owner_sub": str(uuid4())})
        self.assertEqual(self.leave(conn).status_code, 204)
        self.assertEqual(len(self.deletes(conn)), 1)
        self.assertIn("FOR UPDATE", conn.calls[0][0])

    def test_owner_cannot_leave(self):
        conn = FakeConn(group_row={"owner_sub": self.sub})
        response = self.leave(conn)
        self.assertEqual(response.status_code, 409)
        self.assertIn("owner", response.json()["detail"])
        self.assertEqual(self.deletes(conn), [])

    def test_non_member_or_missing_group_is_404(self):
        for conn in (FakeConn(group_row={"owner_sub": str(uuid4())}, member=False), FakeConn(group_row=None, member=False)):
            self.assertEqual(self.leave(conn).status_code, 404)
            self.assertEqual(self.deletes(conn), [])


class OwnerRouteTests(RouteCase):
    def call(self, conn, method, suffix="", **kwargs):
        with patch("app.routes.groups.connect", return_value=conn):
            return self.client.request(method, f"/api/groups/{uuid4()}{suffix}", **kwargs)

    def writes(self, conn):
        return [(sql, p) for sql, p in conn.calls if sql.startswith(("DELETE", "UPDATE"))]

    def cases(self):
        return (("DELETE", "", {}), ("PUT", "/open", {"json": {"open": True}}))

    def test_owner_succeeds(self):
        for method, suffix, kwargs in self.cases():
            conn = FakeConn(group_row={"owner_sub": self.sub})
            self.assertEqual(self.call(conn, method, suffix, **kwargs).status_code, 204)
            self.assertIn("FOR UPDATE", conn.calls[0][0])
            self.assertEqual(len(self.writes(conn)), 1)
        conn = FakeConn(group_row={"owner_sub": self.sub})
        self.call(conn, "PUT", "/open", json={"open": False})
        self.assertEqual(self.writes(conn)[0][1][0], False)

    def test_member_who_is_not_owner_gets_403_and_no_write(self):
        for method, suffix, kwargs in self.cases():
            conn = FakeConn(group_row={"owner_sub": str(uuid4())})
            response = self.call(conn, method, suffix, **kwargs)
            self.assertEqual(response.status_code, 403)
            self.assertTrue(response.json()["detail"].startswith("Only the owner can"))
            self.assertEqual(self.writes(conn), [])

    def test_non_member_or_missing_group_gets_404_and_no_write(self):
        for method, suffix, kwargs in self.cases():
            for row in ({"owner_sub": str(uuid4())}, None):
                conn = FakeConn(group_row=row, member=False)
                if row is None:
                    # a missing group has no row to lock; membership check answers 404 first
                    conn.group_row = {"owner_sub": ""}
                self.assertEqual(self.call(conn, method, suffix, **kwargs).status_code, 404)
                self.assertEqual(self.writes(conn), [])

    def test_open_requires_a_boolean_body(self):
        conn = FakeConn(group_row={"owner_sub": self.sub})
        self.assertEqual(self.call(conn, "PUT", "/open", json={}).status_code, 422)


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

    def test_leave_rules_and_progress_removal(self):
        import psycopg
        owner = self.sub
        group_id = self.open_group("Leave synthetic group")
        topic = uuid4()
        self.assertEqual(self.client.put(f"/api/groups/{group_id}/configuration", json={
            "name": "Leave synthetic group", "description": "", "revision": 1,
            "topics": [{"id": str(topic), "name": "Topic"}]}).status_code, 200)
        self.assertEqual(self.client.post(f"/api/groups/{group_id}/leave").status_code, 409)
        self.sub = str(uuid4())
        self.assertEqual(self.client.post(f"/api/groups/{group_id}/leave").status_code, 404)
        self.assertEqual(self.client.post(f"/api/groups/{group_id}/join").status_code, 204)
        self.assertEqual(self.client.put(f"/api/groups/{group_id}/topics/{topic}/completion").status_code, 204)
        self.assertEqual(self.client.post(f"/api/groups/{group_id}/leave").status_code, 204)
        self.assertEqual(self.client.get(f"/api/groups/{group_id}/configuration").status_code, 404)
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            left = conn.execute("SELECT count(*) FROM study_group_topic_progress WHERE group_id = %s AND user_sub = %s",
                                (group_id, self.sub)).fetchone()[0]
        self.assertEqual(left, 0)  # progress rows cascade with the membership row
        self.sub = owner
        self.assertEqual(self.client.get(f"/api/groups/{group_id}/configuration").json()["revision"], 2)


    def test_owner_can_open_close_and_delete(self):
        import psycopg
        group_id = self.client.post("/api/groups", json={"name": "Owner synthetic group"}).json()["id"]
        owner = self.sub
        self.assertFalse(self.mine(group_id)["open_join"])
        self.assertEqual(self.client.put(f"/api/groups/{group_id}/open", json={"open": True}).status_code, 204)
        self.assertTrue(self.mine(group_id)["open_join"])
        self.sub = str(uuid4())
        self.assertIn(group_id, [g["id"] for g in self.client.get("/api/groups/public").json()])
        self.assertEqual(self.client.put(f"/api/groups/{group_id}/open", json={"open": False}).status_code, 404)
        self.assertEqual(self.client.post(f"/api/groups/{group_id}/join").status_code, 204)
        self.assertEqual(self.client.put(f"/api/groups/{group_id}/open", json={"open": False}).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/groups/{group_id}").status_code, 403)
        member = self.sub
        self.sub = owner
        self.assertEqual(self.client.put(f"/api/groups/{group_id}/open", json={"open": False}).status_code, 204)
        self.assertNotIn(group_id, [g["id"] for g in self.client.get("/api/groups/public").json()])
        self.sub = member
        self.assertEqual(self.client.get(f"/api/groups/{group_id}/configuration").status_code, 200)  # members stay
        self.sub = owner
        self.assertEqual(self.client.post(f"/api/groups/{group_id}/courses", json={"name": "Course"}).status_code, 201)
        self.assertEqual(self.client.delete(f"/api/groups/{group_id}").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/groups/{group_id}").status_code, 404)
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            for table in ("study_groups", "study_group_members", "courses"):
                column = "id" if table == "study_groups" else "group_id"
                self.assertEqual(conn.execute(f"SELECT count(*) FROM {table} WHERE {column} = %s", (group_id,)).fetchone()[0], 0)

    def mine(self, group_id):
        return next(g for g in self.client.get("/api/groups").json() if g["id"] == group_id)

    def test_migration_opens_only_advanced_control(self):
        import psycopg
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            owner = str(uuid4())
            ids = {name: uuid4() for name in ("Advanced Control", "advanced control", "Advanced Control 2")}
            for name, gid in ids.items():
                conn.execute("INSERT INTO study_groups (id, name, owner_sub) VALUES (%s, %s, %s)", (gid, name, owner))
            sql = (Path(__file__).parents[1] / "app/sql/012_open_advanced_control.sql").read_text()
            conn.execute(sql.replace("INSERT INTO schema_revisions (revision) VALUES (12);", ""))
            opened = {n: conn.execute("SELECT open_join FROM study_groups WHERE id = %s", (g,)).fetchone()[0] for n, g in ids.items()}
        self.assertEqual(opened, {"Advanced Control": True, "advanced control": False, "Advanced Control 2": False})


@skipUnless(os.getenv("TOBIISHI_TEST_DATABASE_URL"), "requires disposable PostgreSQL")
class GroupCascadeSchemaTests(TestCase):
    def test_every_foreign_key_cascades_so_group_delete_cannot_hit_an_fk_error(self):
        import psycopg
        from tests.graph_support import bootstrap
        with psycopg.connect(bootstrap()) as conn:
            rows = conn.execute(
                "SELECT conrelid::regclass::text, conname FROM pg_constraint WHERE contype = 'f' AND confdeltype <> 'c'"
            ).fetchall()
        self.assertEqual(rows, [])
