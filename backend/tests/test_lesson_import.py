# Owner-only lesson import: validation, ownership, atomic replacement. Offline and PostgreSQL-backed.
import json
import os
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import access_claims
from app.lesson_import import MAX_BODY_BYTES, LessonRejected, parse_lesson
from app.main import app


def lesson(**changes):
    base = {
        "summary": "Dummy summary.",
        "sections": [{"title": "First", "body": "Dummy body with \\(x^2\\)."}, {"title": "Second", "body": "More."}],
        "questions": [
            {"id": "q1", "prompt": "Pick one.", "options": ["a", "b", "c"], "correctIndex": 1},
            {"id": "q2", "prompt": "Compute.", "kind": "num", "answer": 2.5, "tol": 0.1, "unit": "m"},
        ],
    }
    base.update(changes)
    return base


class FakeResult:
    def __init__(self, row=None):
        self.row = row

    def fetchone(self):
        return self.row


class FakeConn:
    def __init__(self, owner, member=True, topics=()):
        self.owner, self.member, self.topics, self.calls = owner, member, list(topics), []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=()):
        sql = " ".join(sql.split())
        self.calls.append((sql, params))
        if sql.startswith("SELECT owner_sub"):
            return FakeResult({"owner_sub": self.owner})
        if sql.startswith("SELECT 1 FROM study_group_members"):
            return FakeResult({"?column?": 1} if self.member else None)
        if sql.startswith("SELECT topics"):
            return FakeResult({"topics": self.topics})
        return FakeResult()

    def writes(self):
        return [call for call in self.calls if call[0].startswith("UPDATE")]


class LessonValidationTests(TestCase):
    def rejects(self, body, fragment):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        with self.assertRaises(LessonRejected) as ctx:
            parse_lesson(raw)
        self.assertIn(fragment, str(ctx.exception))

    def test_valid_lessons_are_returned_unchanged(self):
        data = lesson(goalMinutes=20, keyFormulas=["E=mc^2"], glossary={"term": {"text": "Meaning."}},
                      sourceMaterialId=str(uuid4()), sourcePage=3)
        data["sections"][0].update(gist="g", why="w", pages="3-5, 8", callouts=[{"kind": "trap", "body": "b"}])
        data["questions"][0].update(wrong=[{"index": 0, "msg": "No."}], hints=["h"])
        self.assertEqual(parse_lesson(json.dumps(data).encode()), data)

    def test_previously_seeded_shape_validates_unchanged(self):
        seeded = {"summary": "Linear dynamics", "sections": [{"title": "Stability", "body": "A mode decays."}]}
        self.assertEqual(parse_lesson(json.dumps(seeded).encode()), seeded)

    def test_rejections_name_the_problem(self):
        dup = lesson(sections=[{"title": "Same", "body": "a"}, {"title": "Same", "body": "b"}])
        self.rejects(dup, "Section titles must be unique")
        self.rejects(lesson(questions=[{"id": "x", "prompt": "p", "options": ["a", "b"], "correctIndex": 2}]),
                     "correctIndex must point")
        self.rejects(lesson(extra=1), "extra")
        self.rejects(lesson(sections=[]), "sections")
        self.rejects(lesson(summary="x" * 2001), "summary")
        self.rejects(lesson(questions=[lesson()["questions"][0]] * 2), "Question ids must be unique")
        self.rejects(lesson(questions=[{"id": "n", "prompt": "p", "kind": "num"}]), "numeric answer")
        self.rejects(lesson(questions=[{"id": "n", "prompt": "p", "kind": "num", "answer": 1, "options": ["a", "b"]}]),
                     "only for multiple-choice")
        self.rejects(lesson(questions=[{"id": "n", "prompt": "p", "options": ["a", "b"], "correctIndex": 0,
                                        "wrong": [{"index": 0, "msg": "m"}]}]), "wrong needs")
        self.rejects(lesson(sourceMaterialId="not-a-uuid"), "UUID")
        self.rejects(lesson(goalMinutes=True), "goalMinutes")
        self.rejects(lesson(glossary={"t": {"text": "a", "x": 1}}), "glossary")
        self.rejects(lesson(summary="a\x00b"), "NUL")
        self.rejects(b'{"summary": "a\\u0000"}', "NUL")
        self.rejects(b'{"summary": NaN}', "valid JSON")
        self.rejects(b"[]", "JSON object")
        self.rejects(b"nope", "valid JSON")

    def test_oversized_is_rejected(self):
        self.rejects(b" " * (MAX_BODY_BYTES + 1), "larger than")


class LessonRouteTests(TestCase):
    def setUp(self):
        self.sub = str(uuid4())
        self.topic = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def call(self, conn, method="PUT", topic=None, **kwargs):
        with patch("app.routes.groups.connect", return_value=conn):
            return self.client.request(method, f"/api/groups/{uuid4()}/topics/{topic or self.topic}/lesson", **kwargs)

    def conn(self, **kwargs):
        topics = [{"id": self.topic, "name": "T", "lesson": {"summary": "old"}}, {"id": "other", "name": "O",
                  "lesson": {"summary": "keep"}}]
        return FakeConn(kwargs.pop("owner", self.sub), topics=topics, **kwargs)

    def test_owner_replaces_only_this_topics_lesson_without_touching_the_revision(self):
        conn = self.conn()
        response = self.call(conn, json=lesson())
        self.assertEqual(response.status_code, 204)
        self.assertIn("FOR UPDATE", conn.calls[0][0])
        (sql, params), = conn.writes()
        self.assertNotIn("configuration_revision", sql)
        stored = params[0].obj
        self.assertEqual(stored[0]["lesson"], lesson())
        self.assertEqual(stored[1], {"id": "other", "name": "O", "lesson": {"summary": "keep"}})

    def test_delete_removes_only_this_lesson(self):
        conn = self.conn()
        self.assertEqual(self.call(conn, "DELETE").status_code, 204)
        stored = conn.writes()[0][1][0].obj
        self.assertEqual(stored[0], {"id": self.topic, "name": "T"})
        self.assertIn("lesson", stored[1])

    def test_member_who_is_not_owner_gets_403(self):
        for method, kwargs in (("PUT", {"json": lesson()}), ("DELETE", {})):
            conn = self.conn(owner=str(uuid4()))
            self.assertEqual(self.call(conn, method, **kwargs).status_code, 403)
            self.assertEqual(conn.writes(), [])

    def test_non_member_and_unknown_topic_get_404(self):
        for method, kwargs in (("PUT", {"json": lesson()}), ("DELETE", {})):
            conn = self.conn(member=False)
            self.assertEqual(self.call(conn, method, **kwargs).status_code, 404)
            conn = self.conn()
            self.assertEqual(self.call(conn, method, topic=str(uuid4()), **kwargs).status_code, 404)
            self.assertEqual(conn.writes(), [])

    def test_invalid_bodies_are_422_with_messages_and_no_write(self):
        bodies = [
            lesson(sections=[{"title": "A", "body": "x"}, {"title": "A", "body": "y"}]),
            lesson(questions=[{"id": "q", "prompt": "p", "options": ["a", "b"], "correctIndex": 5}]),
            lesson(unknown="x"),
        ]
        for body in bodies:
            conn = self.conn()
            response = self.call(conn, json=body)
            self.assertEqual(response.status_code, 422)
            self.assertTrue(response.json()["detail"])
            self.assertEqual(conn.writes(), [])
        conn = self.conn()
        response = self.call(conn, content=json.dumps(lesson(summary="x" * 500_000)))
        self.assertEqual(response.status_code, 422)
        self.assertIn("larger than", response.json()["detail"][0])
        self.assertEqual(conn.writes(), [])


@skipUnless(os.getenv("TOBIISHI_TEST_DATABASE_URL"), "requires disposable PostgreSQL")
class LessonDatabaseTests(TestCase):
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

    def test_import_read_configuration_edit_and_delete(self):
        group = self.client.post("/api/groups", json={"name": "Lesson import"}).json()
        root = f"/api/groups/{group['id']}"
        t1, t2 = str(uuid4()), str(uuid4())
        config = {"name": "Lesson import", "description": "", "revision": 1,
                  "topics": [{"id": t1, "name": "One"}, {"id": t2, "name": "Two"}]}
        self.assertEqual(self.client.put(root + "/configuration", json=config).status_code, 200)
        self.assertEqual(self.client.put(f"{root}/topics/{uuid4()}/lesson", json=lesson()).status_code, 404)
        self.assertEqual(self.client.put(f"{root}/topics/{t1}/lesson", json=lesson(unknown=1)).status_code, 422)
        self.assertEqual(self.client.put(f"{root}/topics/{t1}/lesson", json=lesson()).status_code, 204)

        got = self.client.get(root + "/configuration").json()
        self.assertEqual(got["revision"], 2)  # the lesson write did not bump it
        self.assertEqual(got["topics"][0]["lesson"], lesson())
        self.assertNotIn("lesson", got["topics"][1])

        # Replacement is whole, not a merge.
        smaller = {"summary": "Replaced", "sections": [{"title": "Only", "body": "b"}]}
        self.assertEqual(self.client.put(f"{root}/topics/{t1}/lesson", json=smaller).status_code, 204)
        self.assertEqual(self.client.get(root + "/configuration").json()["topics"][0]["lesson"], smaller)

        # A configuration edit saved with the revision loaded earlier still works and keeps the lesson.
        renamed = {**config, "revision": 2, "topics": [{"id": t1, "name": "One renamed"}, {"id": t2, "name": "Two"}]}
        saved = self.client.put(root + "/configuration", json=renamed)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["topics"][0], {"id": t1, "name": "One renamed", "lesson": smaller})

        member = str(uuid4())
        self.assertEqual(self.client.post(root + "/invites", json={"user_sub": member}).status_code, 204)
        owner, self.sub = self.sub, member
        self.assertEqual(self.client.post(root + "/invites/accept").status_code, 204)
        self.assertEqual(self.client.put(f"{root}/topics/{t1}/lesson", json=lesson()).status_code, 403)
        self.assertEqual(self.client.delete(f"{root}/topics/{t1}/lesson").status_code, 403)
        self.sub = owner

        self.assertEqual(self.client.delete(f"{root}/topics/{t1}/lesson").status_code, 204)
        topics = self.client.get(root + "/configuration").json()["topics"]
        self.assertEqual(topics, [{"id": t1, "name": "One renamed"}, {"id": t2, "name": "Two"}])
        self.assertEqual(self.client.delete(f"{root}/topics/{t1}/lesson").status_code, 204)  # idempotent
