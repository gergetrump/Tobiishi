from unittest import TestCase
from unittest.mock import patch

from app.worker import handler


class PipelineTests(TestCase):
    def test_s3_notifications_choose_the_material_pipeline(self):
        keys = [f"materials/group/{kind}/material.pdf" for kind in ("lecture", "exercise", "exam")]
        event = {"Records": [{"s3": {"object": {"key": key}}} for key in keys]}
        with patch('app.worker.dispatch', return_value={'status': 'idle'}) as dispatch:
            output = handler(event, None)
            dispatch.assert_called_once_with(None)
        self.assertEqual(output["pipelines"], ["lecture", "exercises-and-solutions", "exam"])
        self.assertEqual(output["status"], "idle")
