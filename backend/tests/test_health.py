from unittest import TestCase

from fastapi.testclient import TestClient

from app.main import app


class HealthTests(TestCase):
    def test_reports_running_api_and_revision(self):
        with TestClient(app) as client:
            response = client.get("/api/healthz")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertTrue(response.json()["revision"])
