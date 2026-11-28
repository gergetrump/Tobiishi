import base64
import hashlib
import os
from typing import Annotated, Literal
from urllib.parse import quote, unquote
from uuid import UUID, uuid5

from botocore.exceptions import ClientError
from fastapi import APIRouter, Body, Header, HTTPException, Response

from app.db import aws_client, connect
from app.routes.groups import Identity, require_member

router = APIRouter(prefix="/api/groups/{group_id}/materials")
MAX_PDF_SIZE = 3 * 1024 * 1024
MaterialKind = Literal["lecture", "exercise", "exam"]


@router.get("")
def list_materials(group_id: UUID, claims: Identity):
    with connect() as conn:
        require_member(conn, group_id, claims["sub"])
        return conn.execute(
            """SELECT m.id, m.filename, m.kind, m.created_at, j.status,
                      m.uploader_sub = %s AS can_delete
               FROM materials m
               JOIN processing_jobs j ON j.material_id = m.id
               JOIN study_group_members viewer ON viewer.group_id = m.group_id AND viewer.user_sub = %s
               WHERE m.group_id = %s AND m.deleted_at IS NULL
               ORDER BY m.created_at DESC, m.id""",
            (claims["sub"], claims["sub"], group_id),
        ).fetchall()


def material_filename(value: str) -> str:
    filename = value.strip() or "document.pdf"
    if len(filename) > 180 or any(char in "/\\" or ord(char) < 32 or ord(char) == 127 for char in filename):
        raise HTTPException(status_code=422, detail="Use a file name of up to 180 characters without slashes.")
    return filename if filename.lower().endswith(".pdf") else filename + ".pdf"


@router.post("", status_code=201)
def upload(
    group_id: UUID,
    pdf: Annotated[bytes, Body(media_type="application/pdf")],
    upload_id: Annotated[UUID, Header(alias="Idempotency-Key")],
    claims: Identity,
    kind: Annotated[MaterialKind, Header(alias="X-Material-Type")] = "lecture",
    encoded_name: Annotated[str, Header(alias="X-Filename", max_length=2048)] = "document.pdf",
):
    if len(pdf) > MAX_PDF_SIZE:
        raise HTTPException(status_code=413, detail="PDF exceeds the 3 MiB testing limit.")
    if not pdf.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="Upload a PDF document.")

    filename = material_filename(unquote(encoded_name))

    sub = claims["sub"]
    material_id = uuid5(group_id, f"{sub}/{upload_id}")
    key = f"materials/{group_id}/{kind}/{material_id}.pdf"
    checksum = base64.b64encode(hashlib.sha256(pdf).digest()).decode()
    bucket = os.environ["MATERIALS_BUCKET"]
    s3 = aws_client("s3")

    with connect() as conn:
        require_member(conn, group_id, sub)
        conn.execute(
            """INSERT INTO materials (id, group_id, uploader_sub, object_key, sha256, filename, kind)
               VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING""",
            (material_id, group_id, sub, key, checksum, filename, kind),
        )
        material = conn.execute(
            "SELECT object_key, sha256, filename, kind, deleted_at FROM materials WHERE id = %s FOR UPDATE", (material_id,),
        ).fetchone()
        if material["deleted_at"] is not None:
            raise HTTPException(status_code=409, detail="That upload key belongs to a deleted file.")
        if (material["sha256"], material["filename"], material["kind"]) != (checksum, filename, kind):
            raise HTTPException(status_code=409, detail="That upload key already identifies a different file.")
        key = material["object_key"]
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
            "INSERT INTO processing_jobs(material_id,status) VALUES (%s, 'queued') ON CONFLICT DO NOTHING",
            (material_id,),
        )
        job = conn.execute(
            "SELECT status FROM processing_jobs WHERE material_id = %s", (material_id,),
        ).fetchone()
    return {"id": material_id, "status": job["status"], "filename": filename, "kind": kind}


@router.get("/{material_id}")
def material(group_id: UUID, material_id: UUID, claims: Identity):
    with connect() as conn:
        require_member(conn, group_id, claims["sub"])
        row = conn.execute(
            """SELECT m.object_key, m.filename, m.kind, j.status FROM materials m
               JOIN processing_jobs j ON j.material_id = m.id
               JOIN study_group_members member ON member.group_id = m.group_id
               WHERE m.id = %s AND m.group_id = %s AND member.user_sub = %s AND m.deleted_at IS NULL""",
            (material_id, group_id, claims["sub"]),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Material not found.")
    url = aws_client("s3").generate_presigned_url(
        "get_object", Params={
            "Bucket": os.environ["MATERIALS_BUCKET"], "Key": row["object_key"],
            "ResponseContentDisposition": f"""attachment; filename="document.pdf"; filename*=UTF-8''{quote(row['filename'], safe='')}""",
        },
        ExpiresIn=60,
    )
    return {"id": material_id, "status": row["status"], "filename": row["filename"], "kind": row["kind"], "download_url": url}


@router.delete("/{material_id}", status_code=204)
def delete_material(group_id: UUID, material_id: UUID, claims: Identity):
    with connect() as conn:
        sub = claims["sub"]
        require_member(conn, group_id, sub)
        row = conn.execute(
            """SELECT object_key, deleted_at, course_id FROM materials
               WHERE id = %s AND group_id = %s AND uploader_sub = %s FOR UPDATE""",
            (material_id, group_id, sub),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Material not found or you are not its uploader.")
        if row['course_id'] is not None:
            raise HTTPException(status_code=409, detail="Course knowledge sources are retained with their citations and cannot be deleted.")
        if row["deleted_at"] is None:
            aws_client("s3").delete_object(Bucket=os.environ["MATERIALS_BUCKET"], Key=row["object_key"])
            conn.execute("UPDATE materials SET deleted_at = now() WHERE id = %s", (material_id,))
            conn.execute(
                "UPDATE processing_jobs SET status = 'cancelled' WHERE material_id = %s AND status = 'queued'",
                (material_id,),
            )
    return Response(status_code=204)
