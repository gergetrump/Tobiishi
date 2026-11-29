from io import BytesIO
import os
from pathlib import Path
from unittest import TestCase, skipUnless
from unittest.mock import Mock, patch
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from fastapi.testclient import TestClient

from app.auth import access_claims, identity_claims
from app.main import app


@skipUnless(os.getenv("TOBIISHI_TEST_DATABASE_URL"), "requires disposable PostgreSQL")
class BackendIntegrationTests(TestCase):
    @classmethod
    def setUpClass(cls):
        from tests.graph_support import bootstrap
        url = bootstrap()
        cls.database_env = patch.dict(os.environ, {"DATABASE_URL": url, "MATERIALS_BUCKET": "test"})
        cls.database_env.start()
        cls.addClassCleanup(cls.database_env.stop)

    def setUp(self):
        self.sub = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {"sub": self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_group_invite_course_visibility_and_removal(self):
        owner, member, outsider = self.sub, str(uuid4()), str(uuid4())
        created = self.client.post("/api/groups", json={"name": "Synthetic group"})
        self.assertEqual(created.status_code, 201)
        path = "/api/groups/" + created.json()["id"]
        self.assertEqual(self.client.post(path + "/courses", json={"name": "Synthetic course"}).status_code, 201)
        self.assertEqual(self.client.post(path + "/invites", json={"user_sub": member}).status_code, 204)

        self.sub = outsider
        self.assertEqual(self.client.get(path + "/courses").status_code, 404)
        self.assertEqual(self.client.post(path + "/invites/accept").status_code, 404)
        self.sub = member
        self.assertEqual(self.client.post(path + "/invites/accept").status_code, 204)
        self.assertEqual(self.client.get(path + "/courses").json()[0]["name"], "Synthetic course")
        self.assertEqual(self.client.post(path + "/courses", json={"name": "Unauthorized"}).status_code, 404)
        self.sub = owner
        self.assertEqual(self.client.delete(path + "/members/" + member).status_code, 204)
        self.sub = member
        self.assertEqual(self.client.get(path + "/courses").status_code, 404)

    def test_documents_are_private_and_require_matching_revision(self):
        path = "/api/me/documents/knowledge-graph"
        self.assertEqual(self.client.get(path).json(), {"revision": 0, "document": {"nodes": [], "edges": []}})
        data = {"revision": 0, "document": {"nodes": [{"id": "a", "weight": 0.5}], "edges": []}}
        saved = self.client.put(path, json=data)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["revision"], 1)
        self.assertEqual(self.client.put(path, json=data).status_code, 409)
        self.sub = str(uuid4())
        self.assertEqual(self.client.get(path).json()["revision"], 0)

    def test_upload_records_one_job_and_requires_membership(self):
        group = self.client.post("/api/groups", json={"name": "Materials group"}).json()["id"]
        path = f"/api/groups/{group}/materials"
        upload = {"headers": {"Idempotency-Key": str(uuid4()), "Content-Type": "application/pdf"},
                  "content": b"%PDF-1.7 test document"}
        s3 = Mock()
        s3.generate_presigned_url.return_value = "https://example.invalid/synthetic.pdf"
        with patch("app.routes.materials.aws_client", return_value=s3):
            first = self.client.post(path, **upload)
            self.assertEqual(first.status_code, 201)
            self.assertEqual(self.client.post(path, **upload).json(), first.json())
            self.assertEqual(self.client.get(f"{path}/{first.json()['id']}").json()["status"], "queued")
            self.sub = str(uuid4())
            self.assertEqual(self.client.get(f"{path}/{first.json()['id']}").status_code, 404)

    def test_email_invite_and_member_profile_visibility(self):
        group = self.client.post("/api/groups", json={"name": "Invite test"}).json()
        path = f"/api/groups/{group['id']}"
        photo = "data:image/jpeg;base64,fixture"
        self.client.put("/api/me/documents/profile", json={
            "revision": 0, "document": {"displayName": "Owner", "picture": photo, "bio": "Private"},
        })
        response = self.client.post(path + "/invite-links", json={"email": "Member@example.invalid"})
        self.assertEqual(response.status_code, 201)
        payload = {"token": response.json()["token"]}
        app.dependency_overrides[identity_claims] = lambda: {
            "sub": self.sub, "email": self.email, "email_verified": self.verified,
        }
        self.sub = str(uuid4())
        self.email, self.verified = "other@example.invalid", True
        self.assertEqual(self.client.get(path + "/members").status_code, 404)
        self.assertEqual(self.client.post("/api/invites/accept", json=payload).status_code, 403)
        self.email, self.verified = "member@example.invalid", False
        self.assertEqual(self.client.post("/api/invites/accept", json=payload).status_code, 403)
        self.verified = True
        for _ in range(2):
            self.assertEqual(self.client.post("/api/invites/accept", json=payload).status_code, 200)
        roster = self.client.get(path + "/members").json()["members"]
        owner = next(member for member in roster if member["is_owner"])
        self.assertEqual(owner["display_name"], "Owner")
        self.assertEqual(owner["picture"], photo)
        self.assertNotIn("bio", owner)
        self.sub = str(uuid4())
        self.assertEqual(self.client.post("/api/invites/accept", json=payload).status_code, 410)
        self.assertEqual(self.client.get(path + "/members").status_code, 404)

    def test_open_invite_is_single_use_and_non_owners_cannot_create_links(self):
        group = self.client.post("/api/groups", json={"name": "Open link test"}).json()
        path = f"/api/groups/{group['id']}/invite-links"
        response = self.client.post(path, json={})
        self.assertEqual(response.status_code, 201)
        payload = {"token": response.json()["token"]}
        self.sub = str(uuid4())
        app.dependency_overrides[identity_claims] = lambda: {"sub": self.sub}
        self.assertEqual(self.client.post("/api/invites/accept", json=payload).status_code, 200)
        self.assertEqual(self.client.post(path, json={}).status_code, 404)
        self.sub = str(uuid4())
        self.assertEqual(self.client.post("/api/invites/accept", json=payload).status_code, 410)

    def test_group_configuration_requires_owner_and_matching_revision(self):
        group = self.client.post("/api/groups", json={"name": "Configuration test"}).json()
        path = f"/api/groups/{group['id']}"
        member = str(uuid4())
        self.assertEqual(self.client.post(path + "/invites", json={"user_sub": member}).status_code, 204)
        config = self.client.get(path + "/configuration").json()
        self.assertEqual(config, {"name": "Configuration test", "description": "", "topics": [], "revision": 1})
        topic_id = str(uuid4())
        update = {"name": "New group name", "description": "Course description",
                  "topics": [{"id": topic_id, "name": "Topic one"}], "revision": 1}
        updated = self.client.put(path + "/configuration", json=update)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json(), {**update, "revision": 2})
        self.assertEqual(self.client.put(path + "/configuration", json=update).status_code, 409)
        self.sub = member
        self.assertEqual(self.client.post(path + "/invites/accept").status_code, 204)
        self.assertEqual(self.client.get(path + "/configuration").json(), updated.json())
        self.assertEqual(self.client.put(path + "/configuration", json=updated.json()).status_code, 404)
        self.sub = str(uuid4())
        self.assertEqual(self.client.get(path + "/configuration").status_code, 404)

    def test_configuration_edit_preserves_seeded_lesson_by_topic_id(self):
        group = self.client.post("/api/groups", json={"name": "Seeded lesson"}).json()
        path = f"/api/groups/{group['id']}/configuration"
        topic_id = str(uuid4())
        lesson = {"summary": "Seeded reading"}
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            conn.execute("UPDATE study_groups SET topics = %s WHERE id = %s",
                         (Jsonb([{"id": topic_id, "name": "Before", "lesson": lesson}]), group["id"]))
        payload = {"name": group["name"], "description": "", "revision": 1,
                   "topics": [{"id": topic_id, "name": "After"}]}
        response = self.client.put(path, json=payload)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["topics"], [{"id": topic_id, "name": "After", "lesson": lesson}])
        self.sub = str(uuid4())
        self.assertEqual(self.client.get(path).status_code, 404)

    def test_tutor_saves_notes_privately_on_the_selected_lesson(self):
        from app.routes.lesson_insights import InsightAnswer

        group = self.client.post("/api/groups", json={"name": "Tutor test"}).json()
        root = f"/api/groups/{group['id']}"
        topic = str(uuid4())
        lesson = {"summary": "Linear dynamics", "sections": [{"title": "Stability", "body": "A mode decays."}]}
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            conn.execute("UPDATE study_groups SET topics = %s WHERE id = %s",
                         (Jsonb([{"id": topic, "name": "Control", "lesson": lesson}]), group["id"]))
        url = f"{root}/topics/{topic}/insights"
        member = str(uuid4())
        self.assertEqual(self.client.post(root + "/invites", json={"user_sub": member}).status_code, 204)

        payload = {"section": "Stability", "quote": "A mode decays.", "mode": "derive", "question": "Why does it dcay?"}
        self.assertEqual(self.client.get(url).json(), [])
        with patch("app.routes.lesson_insights.structured",
                   return_value=InsightAnswer(heading="Decay", paragraphs=["Start with the mode equation."],
                                              corrected_question="Why does it decay?")) as model:
            result = self.client.post(url, json=payload)
            self.assertEqual(result.status_code, 201)
            self.assertEqual(result.json()["answer"]["corrected_question"], "Why does it decay?")
            self.assertEqual(result.json()["question"], payload["question"])
            self.assertEqual(model.call_args.args[2]["section"]["body"], "A mode decays.")
            self.assertEqual(self.client.get(url).json(), [result.json()])
            self.assertEqual(self.client.post(url, json={**payload, "section": "Missing"}).status_code, 404)
            model.assert_called_once()
        self.sub = member
        self.assertEqual(self.client.post(root + "/invites/accept").status_code, 204)
        self.assertEqual(self.client.get(url).json(), [])
        self.sub = str(uuid4())
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.post(url, json=payload).status_code, 404)

    def test_island_progress_is_member_scoped_and_idempotent(self):
        owner, member = self.sub, str(uuid4())
        group = self.client.post("/api/groups", json={"name": "Topic progress"}).json()
        path = f"/api/groups/{group['id']}"
        first, second = str(uuid4()), str(uuid4())
        configuration = {"name": group["name"], "description": "", "revision": 1,
                         "topics": [{"id": first, "name": "First"}, {"id": second, "name": "Second"}]}
        self.assertEqual(self.client.put(path + "/configuration", json=configuration).status_code, 200)
        self.assertEqual(self.client.post(path + "/invites", json={"user_sub": member}).status_code, 204)

        self.sub = member
        self.assertEqual(self.client.post(path + "/invites/accept").status_code, 204)
        self.assertEqual(self.client.put(f"{path}/topics/{uuid4()}/completion").status_code, 404)
        for topic in (first, second, first):
            self.assertEqual(self.client.put(f"{path}/topics/{topic}/completion").status_code, 204)

        self.sub = owner
        member_progress = f"{path}/members/{member}/progress"
        self.assertCountEqual(self.client.get(member_progress).json()["completed_topic_ids"], [first, second])
        self.assertEqual(self.client.get(f"{path}/members/{owner}/progress").json()["completed_topic_ids"], [])
        roster = self.client.get(path + "/members").json()["members"]
        self.assertEqual(next(row for row in roster if row["id"] == member)["last_topic_id"], second)

        self.sub = str(uuid4())
        self.assertEqual(self.client.get(member_progress).status_code, 404)
        self.assertEqual(self.client.put(f"{path}/topics/{first}/completion").status_code, 404)

        self.sub = owner
        configuration.update(revision=2, topics=configuration["topics"][:1])
        self.assertEqual(self.client.put(path + "/configuration", json=configuration).status_code, 200)
        self.assertEqual(self.client.get(member_progress).json()["completed_topic_ids"], [first])

    def test_categorized_file_list_download_and_uploader_deletion(self):
        group = self.client.post("/api/groups", json={"name": "Explorer test"}).json()["id"]
        base = f"/api/groups/{group}"
        path = base + "/materials"
        uploader, member, outsider = self.sub, str(uuid4()), str(uuid4())
        self.assertEqual(self.client.post(base + "/invites", json={"user_sub": member}).status_code, 204)
        s3 = Mock()
        s3.generate_presigned_url.return_value = "https://example.invalid/synthetic.pdf"
        headers = {"Idempotency-Key": str(uuid4()), "Content-Type": "application/pdf",
                   "X-Material-Type": "lecture", "X-Filename": "Lecture%201.pdf"}
        with patch("app.routes.materials.aws_client", return_value=s3):
            uploaded = self.client.post(path, headers=headers, content=b"%PDF-1.4 test")
            self.assertEqual(uploaded.status_code, 201)
            self.assertEqual(uploaded.json()["filename"], "Lecture 1.pdf")
            resource = path + "/" + uploaded.json()["id"]
            self.sub = outsider
            self.assertEqual(self.client.get(path).status_code, 404)
            self.sub = member
            self.assertEqual(self.client.post(base + "/invites/accept").status_code, 204)
            entry = self.client.get(path).json()[0]
            self.assertEqual(entry["kind"], "lecture")
            self.assertFalse(entry["can_delete"])
            self.assertEqual(self.client.get(resource).status_code, 200)
            self.assertEqual(self.client.delete(resource).status_code, 404)
            s3.delete_object.assert_not_called()
            self.sub = uploader
            self.assertEqual(self.client.delete(resource).status_code, 204)
            self.assertEqual(self.client.delete(resource).status_code, 204)
            self.assertEqual(self.client.post(path, headers=headers, content=b"%PDF-1.4 test").status_code, 409)
            s3.delete_object.assert_called_once()
            self.sub = member
            self.assertEqual(self.client.get(path).json(), [])
            self.assertEqual(self.client.get(resource).status_code, 404)

    def test_direct_upload_size_membership_and_finalization(self):
        group = self.client.post("/api/groups", json={"name": "Direct upload test"}).json()["id"]
        path = f"/api/groups/{group}/materials"
        maximum = 50 * 1024 * 1024
        payload = {"request_id": str(uuid4()), "filename": "Lecture.pdf", "kind": "lecture",
                   "size_bytes": maximum + 1}
        s3 = Mock()
        s3.generate_presigned_post.return_value = {"url": "https://example.invalid", "fields": {"key": "staging"}}
        s3.head_object.return_value = {"ContentLength": maximum, "ETag": '"original"'}
        s3.get_object.return_value = {"Body": BytesIO(b"%PDF-")}
        s3.copy_object.return_value = {"CopyObjectResult": {"ChecksumSHA256": "checksum"}}
        with patch("app.routes.material_uploads.aws_client", return_value=s3):
            rejected = self.client.post(path + "/uploads", json=payload)
            self.assertEqual(rejected.status_code, 413)
            self.assertIn("50 MiB", rejected.json()["detail"])
            s3.generate_presigned_post.assert_not_called()
            payload["size_bytes"] = maximum
            owner = self.sub
            started = self.client.post(path + "/uploads", json=payload)
            self.assertEqual(started.status_code, 200)
            s3_args = s3.generate_presigned_post.call_args.kwargs
            self.assertIn(["content-length-range", maximum, maximum], s3_args["Conditions"])
            self.assertTrue(s3_args["Key"].startswith("uploads/"))
            self.assertEqual(self.client.get(path).json(), [])
            complete = path + "/uploads/" + started.json()["id"] + "/complete"
            self.sub = str(uuid4())
            self.assertEqual(self.client.post(complete).status_code, 404)
            s3.head_object.assert_not_called()
            self.sub = owner
            self.assertEqual(self.client.post(complete).status_code, 200)
            self.assertEqual(self.client.post(complete).status_code, 200)
            s3.copy_object.assert_called_once()
            self.assertEqual(s3.copy_object.call_args.kwargs["CopySourceIfMatch"], '"original"')
            item = self.client.get(path).json()[0]
            self.assertEqual(item["filename"], "Lecture.pdf")
            self.assertEqual(item["kind"], "lecture")
            self.assertIsNone(self.client.post(path + "/uploads", json=payload).json()["upload"])
