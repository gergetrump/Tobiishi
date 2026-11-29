from unittest import TestCase
from uuid import uuid4

from pydantic import ValidationError

from app.lesson_schemas import LessonDraft
from app.services.lessons import LessonRejected, validate_lesson

PAGE = uuid4()
OTHER = uuid4()
PAGES = {PAGE: 'Intersection over Union\nIoU = area of overlap / area of union.'}


def cite(source=PAGE, quote='area of overlap / area of union'):
    return {'source_id': str(source), 'quote': quote}


def question(**overrides):
    base = {'prompt': 'Box A has area 4, box B has area 6, they overlap in 2. What is the IoU?',
            'kind': 'calculation', 'difficulty': 1, 'answer': '0.25',
            'explanation': 'Union is 4 + 6 - 2 = 8, so 2 / 8.', 'citations': [cite()]}
    return {**base, **overrides}


def lesson(**overrides):
    base = {'title': 'Evaluating detections',
            'sections': [{'title': 'IoU', 'slide_citations': [cite()], 'body': 'IoU compares two boxes.',
                          'terms': [{'term': 'IoU', 'meaning': 'overlap divided by union'}],
                          'callouts': [{'kind': 'why', 'text': 'Why a ratio: it ignores box size.',
                                        'citations': [cite()]}],
                          'questions': [question()]}],
            'assessment': [question()]}
    return LessonDraft.model_validate({**base, **overrides})


class LessonTests(TestCase):
    def test_grounded_lesson_passes_and_ignores_whitespace_and_case(self):
        draft = lesson()
        draft.sections[0].slide_citations[0].quote = 'AREA of overlap  /\narea of union'
        self.assertIs(validate_lesson(draft, PAGES), draft)

    def test_quote_missing_from_cited_page_is_rejected(self):
        with self.assertRaises(LessonRejected):
            validate_lesson(lesson(assessment=[question(citations=[cite(quote='never on the page')])]), PAGES)

    def test_source_outside_the_course_is_rejected(self):
        with self.assertRaises(LessonRejected):
            validate_lesson(lesson(assessment=[question(citations=[cite(source=OTHER)])]), PAGES)

    def test_multiple_choice_answer_must_be_a_choice(self):
        bad = question(kind='multiple_choice', choices=['0.25', '0.5'], answer='0.75')
        with self.assertRaises(LessonRejected):
            validate_lesson(lesson(assessment=[bad]), PAGES)
        good = question(kind='multiple_choice', choices=['0.25', '0.5'], answer='0.25')
        validate_lesson(lesson(assessment=[good]), PAGES)

    def test_schema_rejects_uncited_claims_and_stray_fields(self):
        with self.assertRaises(ValidationError):
            lesson(assessment=[question(citations=[])])
        with self.assertRaises(ValidationError):
            lesson(sections=[{**lesson().sections[0].model_dump(mode='json'), 'slide_citations': []}])
        with self.assertRaises(ValidationError):
            lesson(unexpected='x')
        with self.assertRaises(ValidationError):
            lesson(assessment=[question(kind='calculation', choices=['a', 'b'])])
