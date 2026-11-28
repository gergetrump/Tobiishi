import base64
import hashlib
import os
from typing import Annotated
from uuid import UUID, uuid5

from botocore.exceptions import ClientError
from fastapi import APIRouter, Body, Header, HTTPException

from app.db import aws_client, connect
from app.routes.groups import Identity, require_member

router = APIRouter(prefix="/api/groups/{group_id}/materials")
MAX_PDF_SIZE = 3 * 1024 * 1024


@router.post("", status_code=201)
def upload(
    group_id: UUID,
    pdf: Annotated[bytes, Body(media_type="application/pdf")],
    upload_id: Annotated[UUID, Header(alias="Idempotency-Key")],
    claims: Identity,
):
    if len(pdf) > MAX_PDF_SIZE:
        raise HTTPException(status_code=413, detail="PDF exceeds the 3 MiB testing limit.")
    if not pdf.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="Upload a PDF document.")

    sub = claims["sub"]
    material_id = uuid5(group_id, f"{sub}/{upload_id}")
    key = f"materials/{group_id}/{material_id}.pdf"
    checksum = base64.b64encode(hashlib.sha256(pdf).digest()).decode()
    bucket = os.environ["MATERIALS_BUCKET"]
    s3 = aws_client("s3")

    with connect() as conn:
        require_member(conn, group_id, sub)
        conn.execute(
            """INSERT INTO materials (id, group_id, uploader_sub, object_key, sha256) VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT DO NOTHING""",
            (material_id, group_id, sub, key, checksum),
        )
        material = conn.execute("SELECT sha256 FROM materials WHERE id = %s", (material_id,)).fetchone()
        if material["sha256"] != checksum:
            raise HTTPException(status_code=409, detail="That upload key already identifies a different PDF.")
        try:
            s3.put_object(
                Bucket=bucket, Key=key, Body=pdf, ContentType="application/pdf",
                ChecksumSHA256=checksum, IfNoneMatch="*",
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] not in {"PreconditionFailed", "412"}:
                raise
            existing = s3.head_object(Bucket=bucket, Key=key, ChecksumMode="ENABLED")
            if existing.get("ChecksumSHA256") != checksum:
                raise HTTPException(status_code=409, detail="That upload key already identifies a different PDF.") from exc
        conn.execute(
            "INSERT INTO processing_jobs (material_id, status) VALUES (%s, 'queued') ON CONFLICT DO NOTHING",
            (material_id,),
        )
        job = conn.execute(
            "SELECT status FROM processing_jobs WHERE material_id = %s", (material_id,),
        ).fetchone()
    return {"id": material_id, "status": job["status"]}


@router.get("/{material_id}")
def material(group_id: UUID, material_id: UUID, claims: Identity):
    with connect() as conn:
        require_member(conn, group_id, claims["sub"])
        row = conn.execute(
            """SELECT m.object_key, j.status FROM materials m
               JOIN processing_jobs j ON j.material_id = m.id
               JOIN study_group_members member ON member.group_id = m.group_id
               WHERE m.id = %s AND m.group_id = %s AND member.user_sub = %s""",
            (material_id, group_id, claims["sub"]),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Material not found.")
    url = aws_client("s3").generate_presigned_url(
        "get_object", Params={"Bucket": os.environ["MATERIALS_BUCKET"], "Key": row["object_key"]},
        ExpiresIn=60,
    )
    return {"id": material_id, "status": row["status"], "download_url": url}
