"""Convert a validated LessonDraft into the frontend's `lesson/1` shape (frontend/src/prototype/api/types.ts).

The lesson view treats block HTML as trusted, so every piece of model text is escaped here and only
fixed markup is produced. Math written as $tex$ survives escaping and is typeset by the view.
"""
import re
from dataclasses import dataclass
from html import escape
from uuid import UUID

from app.lesson_schemas import LessonDraft, Question


@dataclass(frozen=True)
class PageRef:
    label: str  # e.g. 'CV3 Lecture 2'
    page: int


_LEVEL = {1: 1, 2: 3, 3: 5}  # three generated difficulties onto the view's 1..5 scale
_BULLET = re.compile(r'^\s*[-*]\s+')
_NUMBERED = re.compile(r'^\s*\d+[.)]\s+')


def _esc(text):
    return escape(text.strip(), quote=False)


def _multiline(text):
    """Question text is rendered as HTML, so keep the author's line breaks (tables, grids) as <br>."""
    return _esc(text).replace('\n', '<br>')


def _html(body):
    """Paragraphs, bullet lists and numbered steps from plain text; nothing else."""
    out = []
    for block in re.split(r'\n\s*\n', body.strip()):
        lines = [line for line in block.split('\n') if line.strip()]
        if lines and all(_NUMBERED.match(line) for line in lines):
            out.append("<ol class='steps'>" + ''.join(f'<li>{_esc(_NUMBERED.sub("", l))}</li>' for l in lines) + '</ol>')
        elif lines and all(_BULLET.match(line) for line in lines):
            out.append('<ul>' + ''.join(f'<li>{_esc(_BULLET.sub("", l))}</li>' for l in lines) + '</ul>')
        elif lines:
            out.append('<p>' + _esc(' '.join(lines)) + '</p>')
    return '\n'.join(out)


def _source(citations, pages):
    refs = []
    for citation in citations:
        ref = pages.get(citation.source_id)
        if ref and ref not in refs:
            refs.append(ref)
    if not refs:
        return None
    first = refs[0]
    label = ' · '.join([first.label] + [f'p.{r.page}' for r in refs if r.label == first.label][:6])
    return {'img': '', 'page': first.page, 'label': label, 'kind': 'slide'}


def _item(question: Question, item_id, uses):
    # The view renders question text as HTML too, so all of it is escaped here.
    base = {'id': item_id, 'lvl': _LEVEL[question.difficulty], 'title': _esc(question.prompt.strip()[:60]), 'uses': uses}
    if question.kind == 'multiple_choice':
        wanted = question.answer.strip().casefold()
        correct = next(i for i, c in enumerate(question.choices) if c.strip().casefold() == wanted)
        return {**base, 'type': 'mcq', 'q': {'type': 'mcq', 'q': _multiline(question.prompt),
                                            'options': [_esc(c) for c in question.choices], 'correct': correct,
                                            'hints': [], 'sol': _multiline(question.explanation), 'wrong': []}}
    # Free-answer questions use the view's self-graded "blurt" type: the model answer is revealed after an attempt.
    model = f'{_multiline(question.answer)}<br><br>{_multiline(question.explanation)}'
    return {**base, 'type': 'reveal', 'q': {'type': 'blurt', 'q': _multiline(question.prompt), 'mode': 'exam',
                                           'rubric': [_multiline(question.answer)], 'model': model}}


def to_lesson_v1(draft: LessonDraft, lesson_id: str, pages: dict[UUID, PageRef], course_label: str) -> dict:
    """`lesson_id` must match [a-z0-9-]+; question text stays plain text (the view escapes and typesets it)."""
    if not re.fullmatch(r'[a-z0-9-]{1,60}', lesson_id):
        raise ValueError('Lesson id must be lowercase letters, digits and hyphens.')
    glossary, chapters, previous = {}, [], []
    for number, section in enumerate(draft.sections, 1):
        cid = f's{number}'
        for term in section.terms:
            glossary.setdefault(term.term, {'kind': 'term', 'text': _esc(term.meaning)})
        html = _html(section.body)
        why = ' '.join(_esc(c.text) for c in section.callouts if c.kind == 'why') or None
        for c in section.callouts:
            if c.kind == 'watch_out':
                html += f"\n<aside class='trap'><p><b>Watch out.</b> {_esc(c.text)}</p></aside>"
            elif c.kind == 'exam_link':
                html += f"\n<aside class='examlink'><p><b>In the exams.</b> {_esc(c.text)}</p></aside>"
        block_id = f'{cid}.b1'
        blocks = [{'kind': 'lesson', 'id': block_id, 'title': _esc(section.title), 'html': html, 'gist': None,
                   'why': why, 'source': _source(section.slide_citations, pages), 'uses': previous, 'lvl': 1}]
        if section.questions:
            items = [_item(q, f'{cid}.c{i}', [block_id]) for i, q in enumerate(section.questions, 1)]
            blocks.append({'kind': 'qset', 'id': f'{cid}.q1', 'title': f'Check · {_esc(section.title)}'[:80],
                           'minutes': max(2, len(items)), 'items': items})
        chapters.append({'id': cid, 'n': number, 'h': _esc(section.title), 'plannedMin': 3 + len(section.questions),
                         'topics': [_esc(t.term) for t in section.terms][:4], 'keyFormulas': [], 'blocks': blocks})
        previous = [block_id]
    items = [_item(q, f'a.c{i}', []) for i, q in enumerate(draft.assessment, 1)]
    chapters.append({'id': 'a', 'n': len(chapters) + 1, 'h': 'Assessment', 'plannedMin': 2 * len(items),
                     'topics': [], 'keyFormulas': [], 'blocks': [
                         {'kind': 'qset', 'id': 'a.q1', 'title': 'Assessment', 'minutes': 2 * len(items), 'items': items}]})
    core = sum(c['plannedMin'] for c in chapters)
    return {'schema': 'lesson/1', 'id': lesson_id, 'title': _esc(draft.title),
            'goal': {'label': f'{course_label} · {_esc(draft.title)}', 'coreMinutes': core, 'optionalMinutes': 0},
            'glossary': glossary, 'concepts': {}, 'chapters': chapters}
