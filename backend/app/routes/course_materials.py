"""Direct, checksum-bound S3 uploads avoid the API Gateway request body limit."""
import base64
import binascii
import os
from uuid import UUID, uuid5

from fastapi import APIRouter, Header, HTTPException, Query
from botocore.exceptions import ClientError
from pydantic import Field, field_validator
from typing import Annotated, Literal

from app.db import aws_client, connect
from app.routes.groups import Identity
from app.schemas import Closed
from app.services.ingestion import MAX_BYTES
from app.services.queries import require_course

router = APIRouter(prefix='/api/groups/{group_id}/courses/{course_id}/materials')


class Labels(Closed):
    document_type: Literal['lecture', 'exercise_sheet', 'past_exam', 'summary', 'other']
    origin: Literal['official', 'supplementary']
    filename: str = Field(min_length=1, max_length=240)


class Upload(Labels):
    byte_size: int = Field(ge=1, le=MAX_BYTES)
    sha256: str = Field(min_length=44, max_length=44)

    @field_validator('sha256')
    @classmethod
    def checksum(cls, value):
        try:
            data = base64.b64decode(value, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError('Use a base64 SHA256 checksum.') from exc
        if len(data) != 32:
            raise ValueError('Use a base64 SHA256 checksum.')
        return value


def scoped_material(conn, group_id, course_id, material_id):
    row = conn.execute('''SELECT m.*,j.status,j.next_page,j.total_pages,j.attempts,j.error,j.updated_at,
                           b.id AS batch_id,b.status AS batch_status
        FROM materials m JOIN processing_jobs j ON j.material_id=m.id
        LEFT JOIN proposal_batches b ON b.material_id=m.id
        WHERE m.id=%s AND m.group_id=%s AND m.course_id=%s AND m.deleted_at IS NULL''',
        (material_id, group_id, course_id)).fetchone()
    if not row:
        raise HTTPException(404, 'Material not found.')
    return row


@router.post('/uploads', status_code=201)
def start_upload(group_id: UUID, course_id: UUID, body: Upload, claims: Identity,
                 upload_id: Annotated[UUID, Header(alias='Idempotency-Key')]):
    material_id = uuid5(group_id, f"{claims['sub']}/{upload_id}")
    kind = {'exercise_sheet': 'exercise', 'past_exam': 'exam'}.get(body.document_type, 'lecture')
    key = f'materials/{group_id}/{kind}/{material_id}.pdf'
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        conn.execute('''INSERT INTO materials(id,group_id,uploader_sub,object_key,sha256,course_id,
                         document_type,origin,filename,byte_size,kind) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                         ON CONFLICT DO NOTHING''',
                     (material_id, group_id, claims['sub'], key, body.sha256, course_id,
                      body.document_type, body.origin, body.filename, body.byte_size, kind))
        existing = conn.execute('SELECT * FROM materials WHERE id=%s', (material_id,)).fetchone()
        if any(existing[k] != v for k, v in {'course_id': course_id, **body.model_dump()}.items()):
            raise HTTPException(409, 'That upload key already identifies another PDF or label set.')
        conn.execute("INSERT INTO processing_jobs(material_id,status) VALUES (%s,'awaiting_upload') ON CONFLICT DO NOTHING",
                     (material_id,))
        status = scoped_material(conn, group_id, course_id, material_id)['status']
    # Signed PUT prevents replacing an existing original, even with a replayed URL.
    url = aws_client('s3').generate_presigned_url('put_object', Params={
        'Bucket': os.environ['MATERIALS_BUCKET'], 'Key': key, 'ContentType': 'application/pdf',
        'ChecksumSHA256': body.sha256, 'ContentLength': body.byte_size, 'IfNoneMatch': '*'}, ExpiresIn=900)
    return {'id': material_id, 'status': status, 'upload_url': url, 'method': 'PUT', 'expires_in': 900,
            'headers': {'Content-Type': 'application/pdf', 'x-amz-checksum-sha256': body.sha256,
                        'If-None-Match': '*'}, 'byte_size': body.byte_size}


@router.post('/{material_id}/complete', status_code=202)
def complete(group_id: UUID, course_id: UUID, material_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        row = scoped_material(conn, group_id, course_id, material_id)
        try:
            head = aws_client('s3').head_object(Bucket=os.environ['MATERIALS_BUCKET'], Key=row['object_key'], ChecksumMode='ENABLED')
        except ClientError as exc:
            if exc.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):
                raise HTTPException(409,'Upload the authorized PDF before completing it.') from exc
            raise HTTPException(502,'Unable to verify the uploaded PDF right now.') from exc
        if head.get('ContentLength') != row['byte_size'] or head.get('ChecksumSHA256') != row['sha256']:
            raise HTTPException(409, 'Uploaded object size/checksum does not match the authorized PDF.')
        conn.execute("""UPDATE processing_jobs SET status='queued',updated_at=now()
                         WHERE material_id=%s AND status='awaiting_upload'""", (material_id,))
        return {'id': material_id, 'status': scoped_material(conn, group_id, course_id, material_id)['status']}


@router.post('/{material_id}/assign', status_code=202)
def assign_legacy(group_id: UUID, course_id: UUID, material_id: UUID, body: Labels, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        row = conn.execute('SELECT course_id FROM materials WHERE id=%s AND group_id=%s AND deleted_at IS NULL FOR UPDATE',
                           (material_id, group_id)).fetchone()
        if not row:
            raise HTTPException(404, 'Material not found.')
        if row['course_id'] is not None:
            raise HTTPException(409, 'Material already has a course and labels.')
        kind = {'exercise_sheet': 'exercise', 'past_exam': 'exam'}.get(body.document_type, 'lecture')
        conn.execute('UPDATE materials SET course_id=%s,document_type=%s,origin=%s,filename=%s,kind=%s WHERE id=%s',
                     (course_id, body.document_type, body.origin, body.filename, kind, material_id))
        conn.execute("""UPDATE processing_jobs SET status='queued',attempts=0,error=NULL,available_at=now()
                         WHERE material_id=%s""", (material_id,))
    return {'id': material_id, 'status': 'queued'}


@router.get('')
def materials(group_id: UUID, course_id: UUID, claims: Identity, after: UUID | None = None,
              limit: int = Query(default=20, ge=1, le=50)):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        rows = conn.execute('''SELECT m.id,m.filename,m.document_type,m.origin,j.status,j.next_page,j.total_pages,j.attempts,j.error
            FROM materials m JOIN processing_jobs j ON j.material_id=m.id
            WHERE m.group_id=%s AND m.course_id=%s AND m.deleted_at IS NULL
              AND (%s::uuid IS NULL OR m.id>%s) ORDER BY m.id LIMIT %s''',
            (group_id, course_id, after, after, limit + 1)).fetchall()
    return {'materials': rows[:limit], 'next_cursor': rows[limit - 1]['id'] if len(rows) > limit else None}


@router.get('/{material_id}')
def material(group_id: UUID, course_id: UUID, material_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        row = scoped_material(conn, group_id, course_id, material_id)
    row['download_url'] = aws_client('s3').generate_presigned_url('get_object',
        Params={'Bucket': os.environ['MATERIALS_BUCKET'], 'Key': row.pop('object_key')}, ExpiresIn=60)
    return row


@router.post('/{material_id}/retry', status_code=202)
def retry(group_id: UUID, course_id: UUID, material_id: UUID, claims: Identity):
    with connect() as conn:
        require_course(conn, group_id, course_id, claims['sub'])
        row = scoped_material(conn, group_id, course_id, material_id)
        if row['status'] != 'failed':
            raise HTTPException(409, 'Only failed processing can be retried.')
        conn.execute("""UPDATE processing_jobs SET status='queued',attempts=0,error=NULL,available_at=now(),
                         lease_id=NULL,lease_until=NULL WHERE material_id=%s AND status='failed'""", (material_id,))
    return {'id': material_id, 'status': 'queued'}
