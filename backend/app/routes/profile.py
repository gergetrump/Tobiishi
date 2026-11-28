import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field, JsonValue

from app.auth import access_claims
from app.db import connect

router = APIRouter(prefix="/api/me/documents")
Identity = Annotated[dict, Depends(access_claims)]
DocumentKind = Literal["profile", "learning-personality", "knowledge-graph"]


class DocumentUpdate(BaseModel):
    revision: int = Field(ge=0, lt=2**63 - 1)
    document: dict[str, JsonValue]


@router.get("/{kind}")
def get_document(kind: DocumentKind, claims: Identity):
    with connect() as conn:
        row = conn.execute(
            "SELECT revision, document FROM user_documents WHERE user_sub = %s AND kind = %s",
            (claims["sub"], kind),
        ).fetchone()
    if row is not None:
        return row
    document = {"nodes": [], "edges": []} if kind == "knowledge-graph" else {}
    return {"revision": 0, "document": document}


@router.put("/{kind}")
def put_document(kind: DocumentKind, body: DocumentUpdate, claims: Identity):
    try:
        encoded = json.dumps(body.document, ensure_ascii=True, allow_nan=False).encode()
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="The document must contain valid JSON values.") from exc
    if len(encoded) > 262_144:
        raise HTTPException(status_code=413, detail="The document exceeds 256 KiB.")

    document = Jsonb(body.document)
    sub = claims["sub"]
    with connect() as conn:
        if body.revision == 0:
            row = conn.execute(
                """INSERT INTO user_documents VALUES (%s, %s, 1, %s)
                   ON CONFLICT DO NOTHING RETURNING revision, document""",
                (sub, kind, document),
            ).fetchone()
        else:
            row = conn.execute(
                """UPDATE user_documents SET document = %s, revision = revision + 1
                   WHERE user_sub = %s AND kind = %s AND revision = %s
                   RETURNING revision, document""",
                (document, sub, kind, body.revision),
            ).fetchone()
        if row is None:
            raise HTTPException(status_code=409, detail="The document changed. Reload before saving.")
    return row
