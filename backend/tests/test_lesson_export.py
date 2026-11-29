import json
from unittest import TestCase
from uuid import uuid4

from app.lesson_schemas import LessonDraft
from app.services.lesson_export import PageRef, to_lesson_v1

PAGE = uuid4()
PAGES = {PAGE: PageRef('Synthetic course L1', 7)}
EVIL = '<img src=x onerror=alert(1)>'


def cite():
    return {'source_id': str(PAGE), 'quote': 'overlap'}


def question(**overrides):
    base = {'prompt': f'Boxes with IoU < 0.5 {EVIL}: what is it?', 'kind': 'calculation', 'difficulty': 2,
            'answer': f'0.25 {EVIL}', 'explanation': f'2 / 8 {EVIL}', 'citations': [cite()]}
    return {**base, **overrides}


def draft():
    return LessonDraft.model_validate({
        'title': f'Evaluating {EVIL}',
        'sections': [{
            'title': 'IoU', 'slide_citations': [cite()],
            'body': f'Intro with $x<y$ {EVIL}.\n\n- first point\n- second point\n\n1. step one\n2. step two',
            'terms': [{'term': 'IoU', 'meaning': f'overlap over union {EVIL}'}],
            'callouts': [{'kind': 'why', 'text': f'Why {EVIL}', 'citations': [cite()]},
                         {'kind': 'watch_out', 'text': f'Careful {EVIL}', 'citations': [cite()]},
                         {'kind': 'exam_link', 'text': 'E20 p7', 'citations': [cite()]}],
            'questions': [question(), question(kind='multiple_choice', choices=['0.25', '0.5'], answer='0.25')]}],
        'assessment': [question(difficulty=3)]})


class ExportTests(TestCase):
    def test_shape_matches_lesson_v1(self):
        lesson = to_lesson_v1(draft(), 'cv3-l1', PAGES, 'Synthetic')
        self.assertEqual((lesson['schema'], lesson['id']), ('lesson/1', 'cv3-l1'))
        self.assertEqual([c['id'] for c in lesson['chapters']], ['s1', 'a'])
        block, qset = lesson['chapters'][0]['blocks']
        self.assertEqual((block['kind'], qset['kind']), ('lesson', 'qset'))
        self.assertEqual(block['source'], {'img': '', 'page': 7, 'label': 'Synthetic course L1 · p.7', 'kind': 'slide'})
        self.assertIn('<ul><li>first point</li>', block['html'])
        self.assertIn("<ol class='steps'>", block['html'])
        self.assertIn("<aside class='trap'>", block['html'])
        free, mcq = qset['items']
        self.assertEqual((free['type'], free['q']['type'], mcq['type'], mcq['q']['correct']), ('reveal', 'blurt', 'mcq', 0))
        self.assertEqual((free['lvl'], lesson['chapters'][1]['blocks'][0]['items'][0]['lvl']), (3, 5))
        self.assertEqual(lesson['goal']['coreMinutes'], sum(c['plannedMin'] for c in lesson['chapters']))

    def test_no_model_text_reaches_the_page_as_markup(self):
        text = json.dumps(to_lesson_v1(draft(), 'cv3-l1', PAGES, 'Synthetic'))
        self.assertNotIn('<img', text)
        self.assertIn('&lt;img src=x onerror=alert(1)&gt;', text)
        self.assertIn('x&lt;y', text)  # math with < is escaped but intact for the typesetter

    def test_line_breaks_in_questions_survive_as_html_breaks(self):
        grid = LessonDraft.model_validate({
            'title': 'Grid', 'sections': [{'title': 'Pooling', 'slide_citations': [cite()], 'body': 'Text.',
                                           'questions': [question(prompt='Pool this:\nRow1: 1 2\nRow2: 3 4')]}],
            'assessment': [question()]})
        item = to_lesson_v1(grid, 'grid', PAGES, 'Synthetic')['chapters'][0]['blocks'][1]['items'][0]
        self.assertEqual(item['q']['q'], 'Pool this:<br>Row1: 1 2<br>Row2: 3 4')

    def test_unknown_source_has_no_slide_reference_and_bad_id_is_rejected(self):
        lesson = to_lesson_v1(draft(), 'cv3-l1', {}, 'Synthetic')
        self.assertIsNone(lesson['chapters'][0]['blocks'][0]['source'])
        with self.assertRaises(ValueError):
            to_lesson_v1(draft(), '../etc', PAGES, 'Synthetic')
