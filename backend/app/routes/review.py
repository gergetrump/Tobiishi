from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from pydantic import Field
from psycopg.types.json import Jsonb

from app.db import connect
from app.routes.groups import Identity
from app.schemas import Closed, Proposal
from app.services.publication import get_batch, publish, validate_proposal
from app.services.queries import require_course

router = APIRouter(prefix='/api/groups/{group_id}/courses/{course_id}/batches')


class Revision(Closed):
    revision: int = Field(ge=1)


class Edit(Revision):
    base_graph_revision: int = Field(ge=0)
    proposal: Proposal


@router.get('')
def batches(group_id: UUID, course_id: UUID, claims: Identity,
            after: UUID | None = None, limit: int = Query(default=20, ge=1, le=50)):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        rows = conn.execute('''SELECT id,material_id,status,revision,base_graph_revision FROM proposal_batches
            WHERE group_id=%s AND course_id=%s AND (%s::uuid IS NULL OR id>%s) ORDER BY id LIMIT %s''',
            (group_id, course_id, after, after, limit + 1)).fetchall()
    return {'batches': rows[:limit], 'next_cursor': rows[limit - 1]['id'] if len(rows) > limit else None}


@router.get('/{batch_id}')
def batch(group_id: UUID, course_id: UUID, batch_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        return get_batch(conn, group_id, course_id, batch_id)


@router.put('/{batch_id}')
def edit(group_id: UUID, course_id: UUID, batch_id: UUID, body: Edit, claims: Identity):
    with connect() as conn:
        course = require_course(conn, group_id, course_id, claims['sub'])
        row = get_batch(conn, group_id, course_id, batch_id, lock=True)
        if row['status'] != 'review' or row['revision'] != body.revision:
            raise HTTPException(409, 'Batch changed or is not reviewable.')
        if body.base_graph_revision != course['graph_revision']:
            raise HTTPException(409, 'Refresh the current graph before rebasing the batch.')
        validate_proposal(conn, group_id, course_id, body.proposal)
        # Member edits may replace/reject proposals, never introduce arbitrary IDs
        # that could collide with another batch.
        old_ids = {i['id'] for i in row['proposal']['items']}
        if any(str(i.id) not in old_ids for i in body.proposal.items):
            raise HTTPException(422, 'Edits must retain server-assigned proposal identifiers.')
        conn.execute("""UPDATE proposal_batches SET proposal=%s,revision=revision+1,base_graph_revision=%s,
                           status='generating',dedup_index=%s WHERE id=%s""",
                     (Jsonb(body.proposal.model_dump(mode='json')), body.base_graph_revision, len(body.proposal.items), batch_id))
        conn.execute("""UPDATE processing_jobs SET status='queued',attempts=0,error=NULL,available_at=now(),
                         lease_id=NULL,lease_until=NULL WHERE material_id=%s""", (row['material_id'],))
    return {'id': batch_id, 'revision': body.revision + 1, 'status': 'generating'}


@router.post('/{batch_id}/publish')
def publication(group_id: UUID, course_id: UUID, batch_id: UUID, body: Revision, claims: Identity):
    with connect() as conn:
        return publish(conn, group_id, course_id, batch_id, claims['sub'], body.revision)


@router.post('/{batch_id}/reject')
def reject(group_id: UUID, course_id: UUID, batch_id: UUID, body: Revision, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        row = get_batch(conn, group_id, course_id, batch_id, lock=True)
        if row['status'] != 'review' or row['revision'] != body.revision:
            raise HTTPException(409, 'Batch changed or is not reviewable.')
        conn.execute("UPDATE proposal_batches SET status='rejected',revision=revision+1 WHERE id=%s", (batch_id,))
    return {'id': batch_id, 'status': 'rejected'}
