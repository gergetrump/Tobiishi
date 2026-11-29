"""Untrusted model output and member edits use the same bounded, closed schemas."""
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=12000)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
Kind = Literal['definition', 'theorem', 'method', 'claim', 'example', 'exercise']


class Closed(BaseModel):
    model_config = ConfigDict(extra='forbid')


class Citation(Closed):
    source_id: UUID
    quote: str = Field(default='', max_length=12000)
    region: list[float] | None = Field(default=None, min_length=4, max_length=4)

    @model_validator(mode='after')
    def location(self):
        if not self.quote.strip() and self.region is None:
            raise ValueError('Citations require an exact supporting quote or normalized image region.')
        if self.region is not None:
            x0, y0, x1, y1 = self.region
            if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
                raise ValueError('Region must be normalized [left,top,right,bottom].')
        return self


class ItemProposal(Closed):
    id: UUID
    action: Literal['create', 'update', 'merge', 'reject'] = 'create'
    target_id: UUID | None = None
    expected_revision: int | None = Field(default=None, ge=1)
    kind: Kind
    title: Title
    content: Text
    solution: Text | None = None
    citations: list[Citation] = Field(min_length=1, max_length=2000)
    solution_citations: list[Citation] = Field(default_factory=list, max_length=2000)
    conflicts: list[str] = Field(default_factory=list, max_length=2000)

    @model_validator(mode='after')
    def revision_and_solution(self):
        if self.action in ('update', 'merge') and (not self.target_id or not self.expected_revision):
            raise ValueError('Updates and merges need a target and its revision.')
        if self.action == 'create' and self.target_id:
            raise ValueError('Create cannot specify a target.')
        if self.solution and (self.kind != 'exercise' or not self.solution_citations):
            raise ValueError('Only source-backed exercise solutions can be stored.')
        return self


class LinkProposal(Closed):
    source_id: UUID
    target_id: UUID
    type: Literal['requires', 'related_to']
    inferred: bool
    rationale: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    citations: list[Citation] = Field(min_length=1, max_length=2000)
    rejected: bool = False


class Proposal(Closed):
    items: list[ItemProposal] = Field(default_factory=list, max_length=20000)
    links: list[LinkProposal] = Field(default_factory=list, max_length=40000)
    notices: list[str] = Field(default_factory=list, max_length=20000)


# The model never chooses database UUIDs for new items. Only server-supplied
# candidate UUIDs and local temporary identifiers are accepted at this boundary.
class GeneratedItem(Closed):
    temp_id: Annotated[str, StringConstraints(pattern=r'^[a-zA-Z0-9_-]{1,50}$')]
    target_id: UUID | None = None
    kind: Kind
    title: Title
    content: Text
    solution: Text | None = None
    citations: list[Citation] = Field(min_length=1, max_length=30)
    solution_citations: list[Citation] = Field(default_factory=list, max_length=30)
    conflicts: list[str] = Field(default_factory=list, max_length=20)

    @field_validator('target_id', mode='before')
    @classmethod
    def absent_target(cls, value):
        # Nova sometimes spells an absent optional UUID as a word. Only these
        # explicit placeholders are equivalent to null; unknown IDs still fail.
        if isinstance(value, str) and value.strip().lower() in ('', 'none', 'null', 'n/a'):
            return None
        return value

    @field_validator('solution', mode='before')
    @classmethod
    def absent_solution(cls, value):
        if isinstance(value, str) and value.strip().lower() in ('', 'none', 'null', 'n/a'):
            return None
        return value


class GeneratedLink(Closed):
    source: str = Field(min_length=1, max_length=50)
    target: str = Field(min_length=1, max_length=50)
    type: Literal['requires', 'related_to']
    inferred: bool
    rationale: str = Field(min_length=1, max_length=2000)
    citations: list[Citation] = Field(min_length=1, max_length=20)


class GeneratedPage(Closed):
    transcription: str = Field(max_length=50000)
    classification: Literal['substantive', 'administrative', 'unreadable']
    items: list[GeneratedItem] = Field(max_length=60)
    links: list[GeneratedLink] = Field(max_length=120)
    notices: list[str] = Field(max_length=30)

    @model_validator(mode='before')
    @classmethod
    def non_substantive_items(cls, value):
        if isinstance(value, dict) and value.get('classification') in ('administrative', 'unreadable') and value.get('items'):
            return {**value, 'items': [], 'links': [],
                    'notices': list(value.get('notices') or [])[:29] +
                    ['The model also suggested items on this non-substantive page; review its classification.']}
        return value

    @model_validator(mode='after')
    def coverage(self):
        if self.classification == 'substantive' and not self.items:
            raise ValueError('A substantive page must include items.')
        if self.classification != 'substantive' and self.items:
            raise ValueError('Non-substantive pages cannot include items.')
        if self.classification == 'unreadable' and not self.notices:
            raise ValueError('Unreadable pages must report the limitation.')
        return self


class Turn(Closed):
    role: Literal['user', 'assistant']
    content: str = Field(min_length=1, max_length=3000)


class ResearchRequest(Closed):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    recent_context: list[Turn] = Field(default_factory=list, max_length=8)
    max_seconds: int = Field(default=20, ge=5, le=240)
    max_calls: int = Field(default=8, ge=2, le=24)
    max_tokens: int = Field(default=60000, ge=2000, le=60000)
    max_items: int = Field(default=24, ge=1, le=80)
    max_hops: int = Field(default=8, ge=0, le=20)


class Plan(Closed):
    sufficient: bool
    follow_ids: list[UUID] = Field(default_factory=list, max_length=20)
    missing: list[str] = Field(default_factory=list, max_length=10)


class AnswerPart(Closed):
    text: str = Field(min_length=1, max_length=4000)
    evidence_ids: list[str] = Field(min_length=1, max_length=20)
    derived: bool = False


class Answer(Closed):
    parts: list[AnswerPart] = Field(max_length=20)
    unresolved: list[str] = Field(max_length=10)


class Match(Closed):
    target_id: UUID | None
    reason: str = Field(min_length=1, max_length=2000)
