import hashlib
import json
import os
from typing import Annotated
from uuid import UUID, uuid5

from fastapi import APIRouter, Header, HTTPException
from psycopg.types.json import Jsonb

from app.db import connect
from app.routes.groups import Identity
from app.schemas import ResearchRequest
from app.services.queries import require_course
from app.services.research import research

router = APIRouter(prefix='/api/groups/{group_id}/courses/{course_id}/chat')


@router.post('/research')
def research_now(group_id: UUID, course_id: UUID, body: ResearchRequest, claims: Identity):
    # The current HTTP API has a 30-second ceiling. Longer research uses jobs;
    # frontend transport is intentionally not selected by this backend API.
    if body.max_seconds > 20:
        raise HTTPException(422, 'Synchronous research is limited to 20 seconds; use a research job for longer budgets.')
    return research(group_id, course_id, claims['sub'], body)


@router.post('/jobs', status_code=202)
def create_job(group_id: UUID, course_id: UUID, body: ResearchRequest, claims: Identity,
               request_id: Annotated[UUID, Header(alias='Idempotency-Key')]):
    job_id = uuid5(course_id, f"{claims['sub']}/{request_id}")
    data = body.model_dump(mode='json')
    digest = hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()
    ttl = max(300,min(86400,int(os.getenv('RESEARCH_JOB_TTL_SECONDS','3600'))))
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        conn.execute('''INSERT INTO research_jobs(id,course_id,group_id,requester_sub,request,request_hash,expires_at)
                        VALUES (%s,%s,%s,%s,%s,%s,now()+(%s * interval '1 second')) ON CONFLICT DO NOTHING''',
                     (job_id, course_id, group_id, claims['sub'], Jsonb(data), digest, ttl))
        row = conn.execute('SELECT request_hash,status FROM research_jobs WHERE id=%s', (job_id,)).fetchone()
        if row['request_hash'] != digest:
            raise HTTPException(409, 'That request key already identifies a different question or budget.')
    return {'id': job_id, 'status': row['status']}


@router.get('/jobs/{job_id}')
def result(group_id: UUID, course_id: UUID, job_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        row = conn.execute('''SELECT id,status,result,error FROM research_jobs
            WHERE id=%s AND course_id=%s AND group_id=%s AND requester_sub=%s AND expires_at>now()''' ,
            (job_id, course_id, group_id, claims['sub'])).fetchone()
        if not row:
            raise HTTPException(404, 'Research job not found.')
    return row
