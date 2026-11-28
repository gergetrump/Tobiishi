from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, StringConstraints

from app.auth import access_claims
from app.db import connect

router = APIRouter(prefix="/api/groups")
Identity = Annotated[dict, Depends(access_claims)]


class NameInput(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class InviteInput(BaseModel):
    user_sub: UUID


def require_member(conn, group_id: UUID, sub: str):
    if not conn.execute(
        "SELECT 1 FROM study_group_members WHERE group_id = %s AND user_sub = %s",
        (group_id, sub),
    ).fetchone():
        raise HTTPException(status_code=404, detail="Study group not found.")


def require_owner(conn, group_id: UUID, sub: str):
    if not conn.execute(
        "SELECT 1 FROM study_groups WHERE id = %s AND owner_sub = %s FOR UPDATE",
        (group_id, sub),
    ).fetchone():
        raise HTTPException(status_code=404, detail="Study group not found.")


@router.get("")
def list_groups(claims: Identity):
    with connect() as conn:
        return conn.execute(
            """SELECT g.id, g.name, g.owner_sub FROM study_groups g
               JOIN study_group_members m ON g.id = m.group_id
               WHERE m.user_sub = %s ORDER BY g.name, g.id""",
            (claims["sub"],),
        ).fetchall()


@router.post("", status_code=201)
def create_group(body: NameInput, claims: Identity):
    group_id = uuid4()
    sub = claims["sub"]
    with connect() as conn:
        conn.execute("INSERT INTO study_groups VALUES (%s, %s, %s)", (group_id, body.name, sub))
        conn.execute("INSERT INTO study_group_members VALUES (%s, %s)", (group_id, sub))
    return {"id": group_id, "name": body.name, "owner_sub": sub}


@router.post("/{group_id}/invites", status_code=204)
def invite(group_id: UUID, body: InviteInput, claims: Identity):
    with connect() as conn:
        require_owner(conn, group_id, claims["sub"])
        conn.execute(
            """INSERT INTO study_group_invites (group_id, user_sub)
               SELECT %s::uuid, %s WHERE NOT EXISTS (
                   SELECT 1 FROM study_group_members WHERE group_id = %s AND user_sub = %s
               ) ON CONFLICT DO NOTHING""",
            (group_id, str(body.user_sub), group_id, str(body.user_sub)),
        )
    return Response(status_code=204)


@router.post("/{group_id}/invites/accept", status_code=204)
def accept(group_id: UUID, claims: Identity):
    sub = claims["sub"]
    with connect() as conn:
        # Serialize invitation acceptance and membership removal for this group.
        conn.execute("SELECT id FROM study_groups WHERE id = %s FOR UPDATE", (group_id,))
        invite = conn.execute(
            "DELETE FROM study_group_invites WHERE group_id = %s AND user_sub = %s RETURNING user_sub",
            (group_id, sub),
        ).fetchone()
        if invite:
            conn.execute("INSERT INTO study_group_members VALUES (%s, %s) ON CONFLICT DO NOTHING", (group_id, sub))
        else:
            require_member(conn, group_id, sub)
    return Response(status_code=204)


@router.delete("/{group_id}/members/{user_sub}", status_code=204)
def remove_member(group_id: UUID, user_sub: UUID, claims: Identity):
    if str(user_sub) == claims["sub"]:
        raise HTTPException(status_code=409, detail="The owner must remain a member.")
    with connect() as conn:
        require_owner(conn, group_id, claims["sub"])
        params = (group_id, str(user_sub))
        conn.execute("DELETE FROM study_group_invites WHERE group_id = %s AND user_sub = %s", params)
        conn.execute("DELETE FROM study_group_members WHERE group_id = %s AND user_sub = %s", params)
    return Response(status_code=204)


@router.get("/{group_id}/courses")
def list_courses(group_id: UUID, claims: Identity):
    with connect() as conn:
        require_member(conn, group_id, claims["sub"])
        return conn.execute(
            """SELECT c.id, c.name FROM courses c
               JOIN study_group_members m ON m.group_id = c.group_id
               WHERE c.group_id = %s AND m.user_sub = %s ORDER BY c.name, c.id""",
            (group_id, claims["sub"]),
        ).fetchall()


@router.post("/{group_id}/courses", status_code=201)
def create_course(group_id: UUID, body: NameInput, claims: Identity):
    course_id = uuid4()
    with connect() as conn:
        require_owner(conn, group_id, claims["sub"])
        conn.execute("INSERT INTO courses VALUES (%s, %s, %s)", (course_id, group_id, body.name))
    return {"id": course_id, "name": body.name}
