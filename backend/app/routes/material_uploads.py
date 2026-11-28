import logging
import os
from contextlib import closing
from uuid import UUID, uuid5

from botocore.exceptions import ClientError
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.db import aws_client, connect
from app.routes.groups import Identity, require_member
from app.routes.materials import MaterialKind, material_filename

router = APIRouter(prefix="/api/groups/{group_id}/materials/uploads")
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
logger = logging.getLogger(__name__)


class UploadRequest(BaseModel):
    request_id: UUID
    filename: str
    kind: MaterialKind
    size_bytes: int


@router.post("")
def prepare_upload(group_id: UUID, body: UploadRequest, claims: Identity):
    if body.size_bytes > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="This PDF exceeds the 50 MiB upload limit.")
    if body.size_bytes < 1:
        raise HTTPException(status_code=422, detail="Choose a nonempty PDF.")

    filename = material_filename(body.filename)
    sub = claims["sub"]
    upload_id = uuid5(group_id, f"direct/{sub}/{body.request_id}")
    with connect() as conn:
        require_member(conn, group_id, sub)
        conn.execute(
            """INSERT INTO material_uploads (id, group_id, uploader_sub, filename, kind, size_bytes)
               VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING""",
            (upload_id, group_id, sub, filename, body.kind, body.size_bytes),
        )
        row = conn.execute(
            """SELECT u.filename, u.kind, u.size_bytes, u.expires_at > now() AS active,
                      m.id IS NOT NULL AS published, m.deleted_at
               FROM material_uploads u LEFT JOIN materials m ON m.id = u.id
               WHERE u.id = %s""",
            (upload_id,),
        ).fetchone()
    if (row["filename"], row["kind"], row["size_bytes"]) != (filename, body.kind, body.size_bytes):
        raise HTTPException(status_code=409, detail="That upload key already identifies a different file.")
    if row["deleted_at"] is not None:
        raise HTTPException(status_code=409, detail="That upload key belongs to a deleted file.")
    if row["published"]:
        return {"id": upload_id, "upload": None}
    if not row["active"]:
        raise HTTPException(status_code=410, detail="This upload expired. Select the file again.")

    upload = aws_client("s3").generate_presigned_post(
        Bucket=os.environ["MATERIALS_BUCKET"],
        Key=f"uploads/{group_id}/{upload_id}.pdf",
        Fields={"Content-Type": "application/pdf"},
        Conditions=[{"Content-Type": "application/pdf"},
                    ["content-length-range", body.size_bytes, body.size_bytes]],
        ExpiresIn=900,
    )
    return {"id": upload_id, "upload": upload}


@router.post("/{upload_id}/complete")
def complete_upload(group_id: UUID, upload_id: UUID, claims: Identity):
    bucket = os.environ["MATERIALS_BUCKET"]
    staging_key = f"uploads/{group_id}/{upload_id}.pdf"
    s3 = aws_client("s3")

    with connect() as conn:
        sub = claims["sub"]
        require_member(conn, group_id, sub)
        upload = conn.execute(
            """SELECT filename, kind, size_bytes, expires_at > now() AS active
               FROM material_uploads WHERE id = %s AND group_id = %s AND uploader_sub = %s FOR UPDATE""",
            (upload_id, group_id, sub),
        ).fetchone()
        if upload is None:
            raise HTTPException(status_code=404, detail="Upload not found.")
        material = conn.execute("SELECT deleted_at FROM materials WHERE id = %s", (upload_id,)).fetchone()
        if material:
            if material["deleted_at"] is not None:
                raise HTTPException(status_code=409, detail="This file was deleted.")
            return {"id": upload_id}
        if not upload["active"]:
            raise HTTPException(status_code=410, detail="This upload expired. Select the file again.")

        try:
            source = s3.head_object(Bucket=bucket, Key=staging_key)
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"404", "NoSuchKey", "403", "AccessDenied"}:
                raise HTTPException(status_code=409, detail="S3 has not received the upload. Try uploading again.") from exc
            raise
        if source["ContentLength"] > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="This PDF exceeds the 50 MiB upload limit.")
        if source["ContentLength"] != upload["size_bytes"]:
            raise HTTPException(status_code=409, detail="The uploaded file size changed. Upload the file again.")

        etag = source["ETag"]
        key = f"materials/{group_id}/{upload['kind']}/{upload_id}.pdf"
        try:
            sample = s3.get_object(Bucket=bucket, Key=staging_key, Range="bytes=0-4", IfMatch=etag)
            with closing(sample["Body"]) as stream:
                if stream.read(5) != b"%PDF-":
                    raise HTTPException(status_code=415, detail="The uploaded file is not a PDF.")
            copied = s3.copy_object(
                Bucket=bucket, Key=key, CopySource={"Bucket": bucket, "Key": staging_key},
                CopySourceIfMatch=etag, ChecksumAlgorithm="SHA256",
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"412", "PreconditionFailed"}:
                raise HTTPException(status_code=409, detail="The upload changed during verification. Try again.") from exc
            raise

        conn.execute(
            """INSERT INTO materials (id, group_id, uploader_sub, object_key, sha256, filename, kind)
               VALUES (%s, %s, %s, %s, %s, %s, %s)""",
            (upload_id, group_id, sub, key, copied["CopyObjectResult"]["ChecksumSHA256"],
             upload["filename"], upload["kind"]),
        )
        conn.execute("INSERT INTO processing_jobs VALUES (%s, 'queued')", (upload_id,))

    try:
        s3.delete_object(Bucket=bucket, Key=staging_key)
    except ClientError:
        logger.warning("Staging object cleanup deferred to S3 lifecycle")
    return {"id": upload_id}
