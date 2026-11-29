"""Closed schema for a generated lecture lesson. Model output is untrusted: see services/lessons.py."""
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from app.schemas import Citation, Closed, Text, Title

Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]


class Term(Closed):
    """A word or symbol defined in plain language before any question uses it."""
    term: Short
    meaning: Short


class Callout(Closed):
    kind: Literal['why', 'watch_out', 'exam_link']
    text: Text
    citations: list[Citation] = Field(min_length=1, max_length=10)


class Question(Closed):
    """Self-contained like an exam item: all data the solver needs is in the prompt."""
    prompt: Text
    kind: Literal['recall', 'calculation', 'explain', 'multiple_choice']
    difficulty: int = Field(ge=1, le=3)
    choices: list[Short] = Field(default_factory=list, max_length=8)
    answer: Text
    explanation: Text
    citations: list[Citation] = Field(min_length=1, max_length=10)

    @model_validator(mode='after')
    def choices_match_kind(self):
        if self.kind == 'multiple_choice' and len(self.choices) < 2:
            raise ValueError('Multiple-choice questions need at least two choices.')
        if self.kind != 'multiple_choice' and self.choices:
            raise ValueError('Only multiple-choice questions have choices.')
        return self


class Section(Closed):
    """Text that adds to the slide (examples, the why), anchored to the slide it explains."""
    title: Title
    slide_citations: list[Citation] = Field(min_length=1, max_length=10)
    body: Text
    terms: list[Term] = Field(default_factory=list, max_length=20)
    callouts: list[Callout] = Field(default_factory=list, max_length=10)
    questions: list[Question] = Field(default_factory=list, max_length=12)


class LessonDraft(Closed):
    title: Title
    sections: list[Section] = Field(min_length=1, max_length=40)
    assessment: list[Question] = Field(min_length=1, max_length=12)
    notices: list[str] = Field(default_factory=list, max_length=30)
