from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.auth import access_claims, identity_claims
from app.db import connect
from app.lesson_import import MAX_BODY_BYTES, LessonRejected, parse_lesson

router = APIRouter(prefix="/api/groups")
invite_router = APIRouter(prefix="/api/invites")
Identity = Annotated[dict, Depends(access_claims)]


class NameInput(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class OpenInput(BaseModel):
    open: bool


class InviteInput(BaseModel):
    user_sub: UUID


class ReadingInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    percent: Annotated[int, Field(strict=True, ge=0, le=100)]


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
            """SELECT g.id, g.name, g.owner_sub, g.open_join FROM study_groups g
               JOIN study_group_members m ON g.id = m.group_id
               WHERE m.user_sub = %s ORDER BY g.name, g.id""",
            (claims["sub"],),
        ).fetchall()


@router.get("/public")
def list_public_groups(claims: Identity):
    with connect() as conn:
        return conn.execute(
            """SELECT g.id::text AS id, g.name, NULLIF(g.description, '') AS description,
                      (SELECT count(*) FROM study_group_members c WHERE c.group_id = g.id)::int AS member_count,
                      EXISTS (SELECT 1 FROM study_group_members me
                              WHERE me.group_id = g.id AND me.user_sub = %s) AS joined
               FROM study_groups g WHERE g.open_join
               ORDER BY g.name, g.id LIMIT 50""",
            (claims["sub"],),
        ).fetchall()


@router.post("", status_code=201)
def create_group(body: NameInput, claims: Identity):
    group_id = uuid4()
    sub = claims["sub"]
    with connect() as conn:
        conn.execute("INSERT INTO study_groups (id, name, owner_sub) VALUES (%s, %s, %s)", (group_id, body.name, sub))
        conn.execute("INSERT INTO study_group_members VALUES (%s, %s)", (group_id, sub))
    return {"id": group_id, "name": body.name, "owner_sub": sub}


class TopicInput(NameInput):
    id: UUID


class GroupConfigurationInput(NameInput):
    description: str = Field(max_length=4000)
    topics: list[TopicInput] = Field(max_length=100)
    revision: int = Field(ge=1, lt=2**63 - 1)

    @field_validator("topics")
    @classmethod
    def unique_topic_ids(cls, topics: list[TopicInput]) -> list[TopicInput]:
        if len({topic.id for topic in topics}) != len(topics):
            raise ValueError("Topic IDs must be unique.")
        return topics


@router.get("/{group_id}/configuration")
def get_configuration(group_id: UUID, claims: Identity):
    with connect() as conn:
        configuration = conn.execute(
            """SELECT g.name, g.description, g.topics, g.configuration_revision AS revision
               FROM study_groups g JOIN study_group_members m ON m.group_id = g.id
               WHERE g.id = %s AND m.user_sub = %s""",
            (group_id, claims["sub"]),
        ).fetchone()
        if configuration is None:
            raise HTTPException(status_code=404, detail="Study group not found.")
        return configuration


@router.put("/{group_id}/configuration")
def update_configuration(group_id: UUID, body: GroupConfigurationInput, claims: Identity):
    with connect() as conn:
        require_owner(conn, group_id, claims["sub"])
        saved_topics = conn.execute(
            "SELECT topics FROM study_groups WHERE id = %s", (group_id,),
        ).fetchone()["topics"]
        lessons = {topic["id"]: topic["lesson"] for topic in saved_topics if "lesson" in topic}
        topics = []
        for topic in body.topics:
            item = topic.model_dump(mode="json")
            if item["id"] in lessons:
                item["lesson"] = lessons[item["id"]]
            topics.append(item)
        configuration = conn.execute(
            """UPDATE study_groups
               SET name = %s, description = %s, topics = %s, configuration_revision = configuration_revision + 1
               WHERE id = %s AND configuration_revision = %s
               RETURNING name, description, topics, configuration_revision AS revision""",
            (body.name, body.description.strip(), Jsonb(topics),
             group_id, body.revision),
        ).fetchone()
        if configuration is None:
            raise HTTPException(status_code=409, detail="Group configuration changed. Reload before saving.")
        return configuration


@router.get("/{group_id}/members")
def list_members(group_id: UUID, claims: Identity, after: UUID | None = None):
    with connect() as conn:
        require_member(conn, group_id, claims["sub"])
        rows = conn.execute(
            """SELECT target.user_sub AS id,
                      target.user_sub = g.owner_sub AS is_owner,
                      left(profile.document ->> 'displayName', 120) AS display_name,
                      CASE WHEN profile.document ->> 'picture' LIKE 'data:image/jpeg;base64,%%'
                                AND length(profile.document ->> 'picture') <= 120000
                           THEN profile.document ->> 'picture' END AS picture,
                      latest.topic_id AS last_topic_id
               FROM study_group_members target
               JOIN study_groups g ON g.id = target.group_id
               JOIN study_group_members viewer ON viewer.group_id = g.id
               LEFT JOIN user_documents profile ON profile.user_sub = target.user_sub AND profile.kind = 'profile'
               LEFT JOIN LATERAL (
                   SELECT progress.topic_id FROM study_group_topic_progress progress
                   WHERE progress.group_id = target.group_id AND progress.user_sub = target.user_sub
                     AND g.topics @> jsonb_build_array(jsonb_build_object('id', progress.topic_id::text))
                   ORDER BY progress.completed_at DESC, progress.topic_id LIMIT 1
               ) latest ON true
               WHERE target.group_id = %s AND viewer.user_sub = %s AND target.user_sub > %s
               ORDER BY target.user_sub LIMIT 21""",
            (group_id, claims["sub"], str(after) if after else ""),
        ).fetchall()
    return {"members": rows[:20], "next_cursor": rows[19]["id"] if len(rows) > 20 else None}


@router.get("/{group_id}/members/{user_sub}/progress")
def member_progress(group_id: UUID, user_sub: UUID, claims: Identity):
    with connect() as conn:
        progress = conn.execute(
            """SELECT ARRAY(
                   SELECT p.topic_id FROM study_group_topic_progress p
                   WHERE p.group_id = target.group_id AND p.user_sub = target.user_sub
                     AND g.topics @> jsonb_build_array(jsonb_build_object('id', p.topic_id::text))
               ) AS completed_topic_ids,
               (SELECT COALESCE(jsonb_object_agg(r.topic_id::text, r.percent), '{}'::jsonb)
                FROM study_group_topic_reading r
                WHERE r.group_id = target.group_id AND r.user_sub = target.user_sub AND r.percent > 0
                  AND g.topics @> jsonb_build_array(jsonb_build_object('id', r.topic_id::text))
               ) AS reading
               FROM study_group_members target
               JOIN study_groups g ON g.id = target.group_id
               JOIN study_group_members viewer ON viewer.group_id = g.id
               WHERE target.group_id = %s AND target.user_sub = %s AND viewer.user_sub = %s""",
            (group_id, str(user_sub), claims["sub"]),
        ).fetchone()
        if not progress:
            raise HTTPException(status_code=404, detail="Study group member not found.")
        return progress


def require_topic_member(conn, group_id: UUID, topic_id: UUID, sub: str):
    # Serialize with configuration edits and membership removal.
    group = conn.execute(
        "SELECT topics FROM study_groups WHERE id = %s FOR SHARE", (group_id,),
    ).fetchone()
    require_member(conn, group_id, sub)
    if not group or not any(topic["id"] == str(topic_id) for topic in group["topics"]):
        raise HTTPException(status_code=404, detail="Topic not found.")


@router.put("/{group_id}/topics/{topic_id}/completion", status_code=204)
def complete_topic(group_id: UUID, topic_id: UUID, claims: Identity):
    sub = claims["sub"]
    with connect() as conn:
        require_topic_member(conn, group_id, topic_id, sub)
        conn.execute(
            """INSERT INTO study_group_topic_progress (group_id, user_sub, topic_id)
               VALUES (%s, %s, %s) ON CONFLICT DO NOTHING""",
            (group_id, sub, topic_id),
        )
    return Response(status_code=204)


@router.put("/{group_id}/topics/{topic_id}/reading", status_code=204)
def record_reading(group_id: UUID, topic_id: UUID, body: ReadingInput, claims: Identity):
    """Monotonic: the stored percent is GREATEST(existing, new); updated_at moves only on an increase."""
    sub = claims["sub"]
    with connect() as conn:
        require_topic_member(conn, group_id, topic_id, sub)
        conn.execute(
            """INSERT INTO study_group_topic_reading AS r (group_id, user_sub, topic_id, percent)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (group_id, user_sub, topic_id) DO UPDATE
               SET percent = EXCLUDED.percent, updated_at = clock_timestamp()
               WHERE r.percent < EXCLUDED.percent""",
            (group_id, sub, topic_id, body.percent),
        )
    return Response(status_code=204)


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


@router.post("/{group_id}/join", status_code=204)
def join(group_id: UUID, claims: Identity):
    sub = claims["sub"]
    with connect() as conn:
        # Same lock as invitation acceptance: serialize with membership removal.
        group = conn.execute(
            "SELECT open_join FROM study_groups WHERE id = %s FOR UPDATE", (group_id,),
        ).fetchone()
        if not group or not group["open_join"]:
            raise HTTPException(status_code=404, detail="Study group not found.")
        conn.execute("INSERT INTO study_group_members VALUES (%s, %s) ON CONFLICT DO NOTHING", (group_id, sub))
    return Response(status_code=204)


@router.post("/{group_id}/leave", status_code=204)
def leave(group_id: UUID, claims: Identity):
    sub = claims["sub"]
    with connect() as conn:
        # Same lock as invitation acceptance and member removal.
        group = conn.execute(
            "SELECT owner_sub FROM study_groups WHERE id = %s FOR UPDATE", (group_id,),
        ).fetchone()
        require_member(conn, group_id, sub)
        if group["owner_sub"] == sub:
            raise HTTPException(status_code=409, detail="The owner cannot leave the study group.")
        conn.execute("DELETE FROM study_group_members WHERE group_id = %s AND user_sub = %s", (group_id, sub))
    return Response(status_code=204)


def lock_group_as_owner(conn, group_id: UUID, sub: str, action: str):
    group = conn.execute("SELECT owner_sub FROM study_groups WHERE id = %s FOR UPDATE", (group_id,)).fetchone()
    require_member(conn, group_id, sub)
    if group["owner_sub"] != sub:
        raise HTTPException(status_code=403, detail=f"Only the owner can {action}.")


async def lesson_body(request: Request) -> bytes:
    """Read the raw body with a hard cap so an oversized upload is rejected before parsing."""
    if int(request.headers.get("content-length") or 0) > MAX_BODY_BYTES:
        raise HTTPException(status_code=422, detail=[f"Lesson is larger than {MAX_BODY_BYTES // 1024} KB."])
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY_BYTES:
            raise HTTPException(status_code=422, detail=[f"Lesson is larger than {MAX_BODY_BYTES // 1024} KB."])
    return bytes(body)


def lock_topics_as_owner(conn, group_id: UUID, sub: str, topic_id: UUID) -> list:
    lock_group_as_owner(conn, group_id, sub, "change a lesson")
    topics = conn.execute("SELECT topics FROM study_groups WHERE id = %s", (group_id,)).fetchone()["topics"]
    if not any(topic["id"] == str(topic_id) for topic in topics):
        raise HTTPException(status_code=404, detail="Topic not found.")
    return topics


def store_lesson(conn, group_id: UUID, topics: list, topic_id: UUID, lesson: dict | None):
    # Deliberately no configuration_revision bump: the lesson is content, not configuration, so an
    # open configuration form (which carries the old revision) can still save and keeps the lesson.
    updated = []
    for topic in topics:
        if topic["id"] == str(topic_id):
            topic = {k: v for k, v in topic.items() if k != "lesson"}
            if lesson is not None:
                topic["lesson"] = lesson
        updated.append(topic)
    conn.execute("UPDATE study_groups SET topics = %s WHERE id = %s", (Jsonb(updated), group_id))


@router.put("/{group_id}/topics/{topic_id}/lesson", status_code=204)
def put_lesson(group_id: UUID, topic_id: UUID, raw: Annotated[bytes, Depends(lesson_body)], claims: Identity):
    with connect() as conn:
        topics = lock_topics_as_owner(conn, group_id, claims["sub"], topic_id)
        try:
            lesson = parse_lesson(raw)
        except LessonRejected as exc:
            raise HTTPException(status_code=422, detail=exc.problems) from None
        store_lesson(conn, group_id, topics, topic_id, lesson)
    return Response(status_code=204)


@router.delete("/{group_id}/topics/{topic_id}/lesson", status_code=204)
def delete_lesson(group_id: UUID, topic_id: UUID, claims: Identity):
    with connect() as conn:
        topics = lock_topics_as_owner(conn, group_id, claims["sub"], topic_id)
        store_lesson(conn, group_id, topics, topic_id, None)
    return Response(status_code=204)


@router.delete("/{group_id}", status_code=204)
def delete_group(group_id: UUID, claims: Identity):
    with connect() as conn:
        lock_group_as_owner(conn, group_id, claims["sub"], "delete the study group")
        # Foreign keys cascade to members, progress, insights, courses, materials and graph rows.
        # Uploaded S3 objects are not removed here.
        conn.execute("DELETE FROM study_groups WHERE id = %s", (group_id,))
    return Response(status_code=204)


@router.put("/{group_id}/open", status_code=204)
def set_open(group_id: UUID, body: OpenInput, claims: Identity):
    with connect() as conn:
        lock_group_as_owner(conn, group_id, claims["sub"], "open or close the study group")
        conn.execute("UPDATE study_groups SET open_join = %s WHERE id = %s", (body.open, group_id))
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
        if conn.execute("SELECT 1 FROM courses WHERE group_id=%s", (group_id,)).fetchone():
            raise HTTPException(status_code=409, detail="This study group already has a course.")
        conn.execute("INSERT INTO courses (id, group_id, name) VALUES (%s, %s, %s)", (course_id, group_id, body.name))
    return {"id": course_id, "name": body.name}


class LinkInput(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+[.][^@\s]+$")] | None = None


class AcceptLinkInput(BaseModel):
    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


@router.post("/{group_id}/invite-links", status_code=201)
def create_invite_link(group_id: UUID, body: LinkInput, claims: Identity):
    token = token_urlsafe(32)
    digest = sha256(token.encode()).hexdigest()
    email = body.email.casefold() if body.email else None
    with connect() as conn:
        require_owner(conn, group_id, claims["sub"])
        conn.execute(
            """INSERT INTO study_group_invite_links (token_hash, group_id, invited_email, expires_at)
               VALUES (%s, %s, %s, now() + interval '7 days')""",
            (digest, group_id, email),
        )
    return {"token": token}


@invite_router.post("/accept")
def accept_link(body: AcceptLinkInput, claims: Annotated[dict, Depends(identity_claims)]):
    digest = sha256(body.token.encode()).hexdigest()
    sub = claims["sub"]
    with connect() as conn:
        link = conn.execute(
            """SELECT group_id, invited_email, redeemed_by, expires_at > now() AS active
               FROM study_group_invite_links WHERE token_hash = %s FOR UPDATE""",
            (digest,),
        ).fetchone()
        if not link:
            raise HTTPException(status_code=404, detail="Invitation link not found.")
        group_id = link["group_id"]
        conn.execute("SELECT id FROM study_groups WHERE id = %s FOR UPDATE", (group_id,))
        if link["redeemed_by"] == sub:
            require_member(conn, group_id, sub)
        else:
            if not link["active"] or link["redeemed_by"]:
                raise HTTPException(status_code=410, detail="This invitation has expired or was already used.")
            if link["invited_email"]:
                email = claims.get("email", "")
                verified = claims.get("email_verified") in (True, "true")
                if not verified or email.casefold() != link["invited_email"]:
                    raise HTTPException(status_code=403, detail="Sign in with the verified email this invitation was made for.")
            conn.execute(
                "INSERT INTO study_group_members VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (group_id, sub),
            )
            conn.execute(
                "UPDATE study_group_invite_links SET redeemed_by = %s WHERE token_hash = %s",
                (sub, digest),
            )
        return conn.execute("SELECT id, name, owner_sub FROM study_groups WHERE id = %s", (group_id,)).fetchone()
