# Per-topic reading progress: offline route tests with a fake connection and PostgreSQL-backed tests.
import os
from pathlib import Path
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import access_claims
from app.main import app


class FakeResult:
    def __init__(self, row=None):
        self.row = row

    def fetchone(self):
        return self.row


class FakeConn:
    def __init__(self, member=True, topics=(), progress=None):
        self.member, self.topics, self.progress, self.calls = member, list(topics), progress, []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=()):
        sql = " ".join(sql.split())
        self.calls.append((sql, params))
        if sql.startswith("SELECT topics"):
            return FakeResult({"topics": self.topics})
        if sql.startswith("SELECT 1 FROM study_group_members"):
            return FakeResult({"?column?": 1} if self.member else None)
        if "completed_topic_ids" in sql:
            return FakeResult(self.progress)
        return FakeResult()

    def upserts(self):
        return [call for call in self.calls if call[0].startswith("INSERT INTO study_group_topic_reading")]


class ReadingRouteTests(TestCase):
    def setUp(self):
        self.sub, self.group, self.topic = str(uuid4()), uuid4(), uuid4()
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def put(self, conn, body, topic=None):
        with patch("app.routes.groups.connect", return_value=conn):
            return self.client.put(f"/api/groups/{self.group}/topics/{topic or self.topic}/reading", json=body)

    def test_member_gets_204_and_exactly_one_upsert(self):
        conn = FakeConn(topics=[{"id": str(self.topic)}])
        response = self.put(conn, {"percent": 40})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        upserts = conn.upserts()
        self.assertEqual(len(upserts), 1)
        self.assertEqual(upserts[0][1], (self.group, self.sub, self.topic, 40))
        self.assertIn("r.percent < EXCLUDED.percent", upserts[0][0])

    def test_boundaries_are_accepted(self):
        for percent in (0, 100):
            conn = FakeConn(topics=[{"id": str(self.topic)}])
            self.assertEqual(self.put(conn, {"percent": percent}).status_code, 204)

    def test_non_member_and_unknown_topic_get_404_without_writing(self):
        conn = FakeConn(member=False, topics=[{"id": str(self.topic)}])
        self.assertEqual(self.put(conn, {"percent": 10}).status_code, 404)
        self.assertEqual(conn.upserts(), [])
        conn = FakeConn(topics=[{"id": str(self.topic)}])
        self.assertEqual(self.put(conn, {"percent": 10}, topic=uuid4()).status_code, 404)
        self.assertEqual(conn.upserts(), [])

    def test_invalid_bodies_get_422_without_touching_the_database(self):
        bad = [{}, {"percent": -1}, {"percent": 101}, {"percent": 50.5}, {"percent": 50.0}, {"percent": "50"},
               {"percent": True}, {"percent": None}, {"percent": 10, "extra": 1}, [], 5]
        for body in bad:
            conn = FakeConn(topics=[{"id": str(self.topic)}])
            self.assertEqual(self.put(conn, body).status_code, 422, body)
            self.assertEqual(conn.calls, [], body)

    def test_progress_response_includes_reading(self):
        row = {"completed_topic_ids": [self.topic], "reading": {str(self.topic): 60}}
        with patch("app.routes.groups.connect", return_value=FakeConn(progress=row)):
            response = self.client.get(f"/api/groups/{self.group}/members/{uuid4()}/progress")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"completed_topic_ids": [str(self.topic)], "reading": {str(self.topic): 60}})
        with patch("app.routes.groups.connect", return_value=FakeConn(progress=None)):
            self.assertEqual(self.client.get(f"/api/groups/{self.group}/members/{uuid4()}/progress").status_code, 404)


@skipUnless(os.getenv("TOBIISHI_TEST_DATABASE_URL"), "requires disposable PostgreSQL")
class ReadingDatabaseTests(TestCase):
    @classmethod
    def setUpClass(cls):
        from tests.graph_support import bootstrap
        cls.database_env = patch.dict(os.environ, {"DATABASE_URL": bootstrap(), "MATERIALS_BUCKET": "test"})
        cls.database_env.start()
        cls.addClassCleanup(cls.database_env.stop)

    def setUp(self):
        self.owner = self.sub = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def make_group(self, topics=2):
        group = self.client.post("/api/groups", json={"name": "Reading synthetic group"}).json()["id"]
        ids = [str(uuid4()) for _ in range(topics)]
        response = self.client.put(f"/api/groups/{group}/configuration", json={
            "name": "Reading synthetic group", "description": "", "revision": 1,
            "topics": [{"id": t, "name": f"Topic {i}"} for i, t in enumerate(ids)]})
        self.assertEqual(response.status_code, 200)
        return group, ids

    def read(self, group, topic, percent):
        return self.client.put(f"/api/groups/{group}/topics/{topic}/reading", json={"percent": percent})

    def progress(self, group, sub=None):
        return self.client.get(f"/api/groups/{group}/members/{sub or self.sub}/progress").json()

    def rows(self, query, params):
        import psycopg
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            return conn.execute(query, params).fetchall()

    def test_percent_is_monotonic_and_updated_at_moves_only_on_increase(self):
        group, (topic, _) = self.make_group()
        query = "SELECT percent, updated_at FROM study_group_topic_reading WHERE group_id = %s AND user_sub = %s"
        self.assertEqual(self.read(group, topic, 40).status_code, 204)
        (first,) = self.rows(query, (group, self.sub))
        self.assertEqual(self.read(group, topic, 10).status_code, 204)
        self.assertEqual(self.read(group, topic, 40).status_code, 204)
        self.assertEqual(self.rows(query, (group, self.sub)), [first])
        self.assertEqual(self.progress(group)["reading"], {topic: 40})
        self.assertEqual(self.read(group, topic, 75).status_code, 204)
        (later,) = self.rows(query, (group, self.sub))
        self.assertEqual(later[0], 75)
        self.assertGreater(later[1], first[1])
        self.assertEqual(self.progress(group)["reading"], {topic: 75})

    def test_completion_and_reading_are_independent(self):
        group, (a, b) = self.make_group()
        self.assertEqual(self.client.put(f"/api/groups/{group}/topics/{a}/completion").status_code, 204)
        self.assertEqual(self.rows("SELECT count(*) FROM study_group_topic_reading WHERE group_id = %s", (group,)), [(0,)])
        self.read(group, b, 30)
        self.assertEqual(self.progress(group), {"completed_topic_ids": [a], "reading": {b: 30}})
        self.read(group, a, 100)
        self.assertEqual(self.progress(group), {"completed_topic_ids": [a], "reading": {a: 100, b: 30}})

    def test_progress_shape_hides_zero_removed_topics_and_is_member_scoped(self):
        group, (a, b) = self.make_group()
        self.assertEqual(self.progress(group), {"completed_topic_ids": [], "reading": {}})
        self.read(group, a, 0)
        self.assertEqual(self.progress(group)["reading"], {})
        self.read(group, a, 20)
        self.read(group, b, 50)
        self.assertEqual(self.progress(group)["reading"], {a: 20, b: 50})
        other = str(uuid4())
        self.client.post(f"/api/groups/{group}/invites", json={"user_sub": other})
        self.sub = other
        self.client.post(f"/api/groups/{group}/invites/accept")
        self.assertEqual(self.progress(group, self.owner)["reading"], {a: 20, b: 50})
        self.assertEqual(self.progress(group)["reading"], {})
        self.assertEqual(self.read(group, uuid4(), 10).status_code, 404)
        self.sub = self.owner
        config = self.client.get(f"/api/groups/{group}/configuration").json()
        config["topics"] = config["topics"][:1]
        self.assertEqual(self.client.put(f"/api/groups/{group}/configuration", json=config).status_code, 200)
        self.assertEqual(self.progress(group)["reading"], {a: 20})
        self.sub = str(uuid4())
        self.assertEqual(self.read(group, a, 10).status_code, 404)
        self.assertEqual(self.client.get(f"/api/groups/{group}/members/{self.owner}/progress").status_code, 404)

    def test_leave_and_group_delete_cascade_the_rows(self):
        group, (topic, _) = self.make_group()
        count = "SELECT count(*) FROM study_group_topic_reading WHERE group_id = %s"
        self.read(group, topic, 50)
        member = str(uuid4())
        self.client.post(f"/api/groups/{group}/invites", json={"user_sub": member})
        self.sub = member
        self.client.post(f"/api/groups/{group}/invites/accept")
        self.read(group, topic, 60)
        self.assertEqual(self.rows(count, (group,)), [(2,)])
        self.assertEqual(self.client.post(f"/api/groups/{group}/leave").status_code, 204)
        self.assertEqual(self.rows(count, (group,)), [(1,)])
        self.sub = self.owner
        self.assertEqual(self.client.delete(f"/api/groups/{group}").status_code, 204)
        self.assertEqual(self.rows(count, (group,)), [(0,)])

    def test_migration_014_reruns_from_a_013_database(self):
        import psycopg
        sql = (Path(__file__).parents[1] / "app/sql/014_topic_reading.sql").read_text()
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            try:
                conn.execute("DROP TABLE study_group_topic_reading")
                conn.execute("DELETE FROM schema_revisions WHERE revision = 14")
                conn.execute(sql)
                conn.execute(sql)
                self.assertEqual(conn.execute("SELECT count(*) FROM schema_revisions WHERE revision = 14").fetchone()[0], 1)
                self.assertEqual(conn.execute("SELECT count(*) FROM study_group_topic_reading").fetchone()[0], 0)
            finally:
                conn.rollback()  # leave the shared test database as bootstrapped
