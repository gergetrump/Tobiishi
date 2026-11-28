"""Course-scoped read-only graph and original passage APIs."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Query

from app.db import connect
from app.routes.groups import Identity
from app.services.queries import graph_snapshot, get_item, get_source, hybrid_search, neighbors, require_course

router = APIRouter(prefix='/api/groups/{group_id}/courses/{course_id}')


@router.get('/knowledge/search')
def search(group_id: UUID, course_id: UUID, claims: Identity,
           q: str = Query(min_length=1, max_length=1000), limit: int = Query(default=10, ge=1, le=40)):
    return {'items': hybrid_search(group_id, course_id, claims['sub'], q, limit=limit)}


@router.get('/knowledge/graph')
def graph(group_id: UUID, course_id: UUID, claims: Identity):
    with connect() as conn:
        course = require_course(conn, group_id, course_id, claims['sub'])
        return {'revision': course['graph_revision'], **graph_snapshot(conn, group_id, course_id)}


@router.get('/knowledge/{item_id}')
def item(group_id: UUID, course_id: UUID, item_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        return get_item(conn, group_id, course_id, item_id)


@router.get('/knowledge/{item_id}/neighbors')
def links(group_id: UUID, course_id: UUID, item_id: UUID, claims: Identity,
          type: Literal['requires', 'related_to'] | None = None,
          direction: Literal['both', 'incoming', 'outgoing'] = 'both',
          limit: int = Query(default=20, ge=1, le=80)):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        get_item(conn, group_id, course_id, item_id)
        rows = neighbors(conn, group_id, course_id, item_id, type, direction, limit+1)
        return {'links': rows[:limit], 'truncated': len(rows)>limit}


@router.get('/sources/search')
def source_search(group_id: UUID, course_id: UUID, claims: Identity,
                  q: str = Query(min_length=1, max_length=1000), limit: int = Query(default=10, ge=1, le=40)):
    return {'sources': hybrid_search(group_id, course_id, claims['sub'], q, limit=limit, sources=True)}


@router.get('/sources/{source_id}')
def source(group_id: UUID, course_id: UUID, source_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        return get_source(conn, group_id, course_id, source_id)
