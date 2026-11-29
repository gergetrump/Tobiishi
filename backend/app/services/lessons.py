"""Check a generated lesson against the uploaded pages it cites. Nothing here calls a model."""
import re
from uuid import UUID

from app.lesson_schemas import LessonDraft


class LessonRejected(ValueError):
    pass


def _norm(text):
    return re.sub(r'\s+', ' ', text).strip().casefold()


def _citations(lesson):
    for section in lesson.sections:
        yield from section.slide_citations
        for callout in section.callouts:
            yield from callout.citations
        for question in section.questions:
            yield from question.citations
    for question in lesson.assessment:
        yield from question.citations


def validate_lesson(lesson: LessonDraft, pages: dict[UUID, str]) -> LessonDraft:
    """Reject any citation to a source outside the course or a quote not on that page.

    `pages` maps each uploaded page's source UUID to its extracted text, scoped by the caller to
    the group's own course materials. A region-only citation is accepted for known sources.
    """
    haystacks = {}
    for citation in _citations(lesson):
        if citation.source_id not in pages:
            raise LessonRejected('Lesson cites a source that is not an uploaded page of this course.')
        if citation.quote.strip():
            text = haystacks.setdefault(citation.source_id, _norm(pages[citation.source_id]))
            if _norm(citation.quote) not in text:
                raise LessonRejected('Lesson quote does not appear on the cited page.')
    questions = [q for section in lesson.sections for q in section.questions] + lesson.assessment
    for question in questions:
        if question.kind == 'multiple_choice' and _norm(question.answer) not in {_norm(c) for c in question.choices}:
            raise LessonRejected('A multiple-choice answer must be one of its choices.')
    return lesson
