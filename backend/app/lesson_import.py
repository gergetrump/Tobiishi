"""Strict schema ("lesson/2") for lessons written through the owner import API.

The shape is what the lesson reader already renders plus additive optional fields, so lessons
seeded earlier stay valid. Text is rendered as text by the reader, never as HTML; only types,
lengths and structure are enforced. Nothing is stripped or rewritten: the validated input is
stored as sent.
"""
import json
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictStr, StringConstraints, ValidationError, model_validator

MAX_BODY_BYTES = 400 * 1024


def text(max_length: int, min_length: int = 0):
    return Annotated[StrictStr, StringConstraints(min_length=min_length, max_length=max_length)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


Page = Annotated[int, Field(strict=True, ge=1, le=100000)]


class Callout(Strict):
    kind: Literal["example", "trap", "deeper", "steps"]
    title: text(120) | None = None
    body: text(4000)


class Section(Strict):
    title: text(160, 1)
    pages: text(100) | None = None
    body: text(8000)
    takeaway: text(600) | None = None
    equation: text(2000) | None = None
    sourcePage: Page | None = None
    gist: text(400) | None = None
    why: text(1200) | None = None
    callouts: list[Callout] = Field(default_factory=list, max_length=12)


class Check(Strict):
    question: text(2000)
    answer: text(2000)


class WrongOption(Strict):
    index: Annotated[int, Field(strict=True, ge=0, le=5)]
    msg: text(400, 1)


class Question(Strict):
    id: text(40, 1)
    prompt: text(2000)
    explanation: text(2000) | None = None
    kind: Literal["mcq", "num"] = "mcq"
    hints: list[text(400)] = Field(default_factory=list, max_length=3)
    # mcq
    options: list[text(500)] | None = Field(default=None, min_length=2, max_length=6)
    correctIndex: Annotated[int, Field(strict=True, ge=0)] | None = None
    wrong: list[WrongOption] | None = Field(default=None, max_length=5)
    # num
    answer: float | None = None
    tol: Annotated[float, Field(ge=0)] | None = None
    unit: text(20) | None = None

    @model_validator(mode="after")
    def fields_match_kind(self):
        mcq_only = {"options": self.options, "correctIndex": self.correctIndex, "wrong": self.wrong}
        num_only = {"answer": self.answer, "tol": self.tol, "unit": self.unit}
        if self.kind == "mcq":
            if self.options is None or self.correctIndex is None:
                raise ValueError("A multiple-choice question needs options and correctIndex.")
            if self.correctIndex >= len(self.options):
                raise ValueError("correctIndex must point at one of the options.")
            seen = set()
            for item in self.wrong or []:
                if item.index >= len(self.options) or item.index == self.correctIndex or item.index in seen:
                    raise ValueError("wrong needs distinct indexes of incorrect options.")
                seen.add(item.index)
            extra = [k for k, v in num_only.items() if v is not None]
            if extra:
                raise ValueError(f"Fields only for numeric questions: {', '.join(extra)}.")
        else:
            if self.answer is None:
                raise ValueError("A numeric question needs a numeric answer.")
            extra = [k for k, v in mcq_only.items() if v is not None]
            if extra:
                raise ValueError(f"Fields only for multiple-choice questions: {', '.join(extra)}.")
        return self


class GlossaryEntry(Strict):
    text: text(600)


class Lesson(Strict):
    summary: text(2000)
    sourceMaterialId: str | None = None
    sourcePage: Page | None = None
    sections: list[Section] = Field(min_length=1, max_length=60)
    check: Check | None = None
    questions: list[Question] = Field(default_factory=list, max_length=60)
    goalMinutes: Annotated[int, Field(strict=True, ge=1, le=600)] | None = None
    keyFormulas: list[text(500)] | None = Field(default=None, max_length=20)
    glossary: dict[text(100, 1), GlossaryEntry] | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def check_uniqueness_and_ids(self):
        titles = [section.title for section in self.sections]
        duplicates = sorted({t for t in titles if titles.count(t) > 1})
        if duplicates:
            raise ValueError(f"Section titles must be unique; repeated: {duplicates}.")
        ids = [question.id for question in self.questions]
        duplicates = sorted({i for i in ids if ids.count(i) > 1})
        if duplicates:
            raise ValueError(f"Question ids must be unique; repeated: {duplicates}.")
        if self.sourceMaterialId is not None:
            try:
                UUID(self.sourceMaterialId)
            except ValueError:
                raise ValueError("sourceMaterialId must be a UUID.") from None
        return self


def contains_nul(value) -> bool:
    if isinstance(value, str):
        return "\x00" in value
    if isinstance(value, list):
        return any(contains_nul(item) for item in value)
    if isinstance(value, dict):
        return any(contains_nul(k) or contains_nul(v) for k, v in value.items())
    return False


def _no_constant(name):
    raise ValueError(f"{name} is not valid JSON.")


def parse_lesson(raw: bytes) -> dict:
    """Return the validated lesson object, exactly as sent. Raises ValueError with a list of problems."""
    if len(raw) > MAX_BODY_BYTES:
        raise LessonRejected([f"Lesson is larger than {MAX_BODY_BYTES // 1024} KB."])
    try:
        data = json.loads(raw, parse_constant=_no_constant)
    except ValueError as exc:
        raise LessonRejected([f"Body is not valid JSON: {exc}"]) from None
    if not isinstance(data, dict):
        raise LessonRejected(["Body must be a JSON object."])
    if contains_nul(data):
        raise LessonRejected(["Text must not contain NUL characters."])
    try:
        Lesson.model_validate(data)
    except ValidationError as exc:
        raise LessonRejected([
            f"{'.'.join(str(p) for p in e['loc']) or 'lesson'}: {e['msg']}"
            for e in exc.errors(include_url=False, include_context=False, include_input=False)
        ]) from None
    return data


class LessonRejected(ValueError):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems))
        self.problems = problems[:20]
