"""Validate source provenance and publish one reviewed batch atomically."""
import hashlib
import json
import re
from uuid import UUID

from fastapi import HTTPException
from psycopg.types.json import Jsonb

from app.schemas import Proposal
from app.services.queries import require_course, vector_literal


def normalized(text):
    return re.sub(r'\s+', ' ', text).strip().casefold()


def content_hash(item):
    return hashlib.sha256((item.title + '\n' + item.content + '\n' + (item.solution or '')).encode()).hexdigest()


def check_citation(conn, group_id, course_id, citation, sources=None):
    source = sources.get(citation.source_id) if sources is not None else conn.execute('''SELECT text FROM source_chunks WHERE id=%s AND group_id=%s AND course_id=%s''',
                          (citation.source_id, group_id, course_id)).fetchone()
    if not source:
        raise HTTPException(422, 'Citation is not a source in this course.')
    if citation.quote and normalized(citation.quote) not in normalized(source['text']):
        raise HTTPException(422, 'Citation quote is not present in the extracted source passage.')


def validate_proposal(conn, group_id, course_id, proposal, check_revisions=True):
    ids = [item.id for item in proposal.items]
    if len(ids) != len(set(ids)):
        raise HTTPException(422, 'Duplicate proposal item identifiers.')
    existing = {row['id']: row for row in conn.execute(
        'SELECT id, kind, title, content, revision FROM knowledge_items WHERE group_id=%s AND course_id=%s',
        (group_id, course_id)).fetchall()}
    active = {item.id: item for item in proposal.items if item.action != 'reject'}
    rejected = {item.id for item in proposal.items if item.action == 'reject'}
    targets = [i.target_id for i in active.values() if i.action in ('update', 'merge')]
    if len(targets) != len(set(targets)):
        raise HTTPException(422, 'Consolidate multiple proposals for the same target into one reviewed item.')
    referenced = {c.source_id for item in active.values() for c in item.citations + item.solution_citations}
    referenced.update(c.source_id for link in proposal.links if not link.rejected for c in link.citations)
    sources = {r['id']: r for r in conn.execute(
        'SELECT id,text,material_id FROM source_chunks WHERE group_id=%s AND course_id=%s AND id=ANY(%s)',
        (group_id,course_id,list(referenced))).fetchall()}
    for item in active.values():
        if item.action in ('update', 'merge'):
            target = existing.get(item.target_id)
            if not target:
                raise HTTPException(422, 'Target item is not published in this course.')
            if check_revisions and target['revision'] != item.expected_revision:
                raise HTTPException(409, 'A target item changed; review the batch against its current revision.')
            if target['kind'] == 'exercise' or item.kind == 'exercise':
                # Assigned tasks retain separate identities; only the same source
                # task can enrich the published task with additional official solution.
                if target['kind'] != item.kind or normalized(target['content']) != normalized(item.content):
                    raise HTTPException(422, 'Distinct exercise tasks cannot be merged or overwritten.')
                new_materials = {r['material_id'] for c in item.citations for r in conn.execute(
                    'SELECT material_id FROM source_chunks WHERE id=%s', (c.source_id,)).fetchall()}
                old_materials = {r['material_id'] for r in conn.execute(
                    'SELECT s.material_id FROM item_citations c JOIN source_chunks s ON s.id=c.source_id WHERE c.item_id=%s',
                    (item.target_id,)).fetchall()}
                if not new_materials.intersection(old_materials):
                    raise HTTPException(422, 'Separately assigned exercise sources retain their own task identities.')
        elif item.id in existing:
            raise HTTPException(409, 'A new item identifier is already published.')
        for citation in item.citations + item.solution_citations:
            check_citation(conn, group_id, course_id, citation, sources)
        if item.solution and not any(c.region or normalized(item.solution) in normalized(c.quote)
                                     for c in item.solution_citations):
            raise HTTPException(422, 'A stored solution must be quoted from the uploaded solution or cite its image region.')
    for link in proposal.links:
        if link.rejected:
            continue
        for endpoint in (link.source_id, link.target_id):
            if endpoint in rejected or (endpoint not in active and endpoint not in existing):
                raise HTTPException(422, 'A relationship refers to a missing or rejected item.')
        if link.source_id == link.target_id:
            raise HTTPException(422, 'Self relationships are not supported.')
        for citation in link.citations:
            check_citation(conn, group_id, course_id, citation, sources)
    return existing


def get_batch(conn, group_id, course_id, batch_id, lock=False):
    row = conn.execute('''SELECT * FROM proposal_batches WHERE id=%s AND group_id=%s AND course_id=%s'''
                       + (' FOR UPDATE' if lock else ''), (batch_id, group_id, course_id)).fetchone()
    if not row:
        raise HTTPException(404, 'Proposal batch not found.')
    return row


def publish(conn, group_id, course_id, batch_id, sub, revision):
    # Course lock serializes all publications. The graph revision also detects a
    # batch reviewed before another batch changed any deduplication candidates.
    conn.execute('SELECT id FROM study_groups WHERE id=%s FOR KEY SHARE', (group_id,))
    require_course(conn, group_id, course_id, sub)
    course = conn.execute('SELECT graph_revision FROM courses WHERE id=%s AND group_id=%s FOR UPDATE',
                          (course_id, group_id)).fetchone()
    batch = get_batch(conn, group_id, course_id, batch_id, lock=True)
    if batch['status'] == 'published':
        return {'id': batch_id, 'status': 'published', 'graph_revision': conn.execute(
            'SELECT graph_revision FROM publications WHERE batch_id=%s', (batch_id,)).fetchone()['graph_revision']}
    if batch['status'] != 'review' or batch['revision'] != revision:
        raise HTTPException(409, 'Batch is not ready or its revision changed.')
    if batch['base_graph_revision'] != course['graph_revision']:
        raise HTTPException(409, 'Published graph changed; refresh candidates and explicitly rebase the reviewed batch.')
    proposal = Proposal.model_validate(batch['proposal'])
    existing = validate_proposal(conn, group_id, course_id, proposal)
    id_map = {}
    embedding_rows = {(r['item_id'],r['content_hash']): r['embedding'] for r in conn.execute(
        'SELECT item_id,content_hash,embedding::text AS embedding FROM proposal_embeddings WHERE batch_id=%s',
        (batch_id,)).fetchall()}
    creates, updates, citation_rows, link_rows = [], [], [], []
    for item in proposal.items:
        if item.action == 'reject':
            continue
        target_id = item.target_id if item.action in ('update', 'merge') else item.id
        id_map[item.id] = target_id
        if item.action == 'create' and item.kind != 'exercise':
            duplicate = next((r for r in existing.values()
                              if r['kind'] == item.kind and normalized(r['title']) == normalized(item.title)), None)
            if duplicate:
                raise HTTPException(409, 'A matching concept exists; review an explicit merge instead of duplicating it.')
        embedding = embedding_rows.get((item.id, content_hash(item)))
        if not embedding:
            raise HTTPException(409, 'Edited items are still being indexed.')
        if item.action == 'create':
            creates.append((target_id, course_id, group_id, item.kind, item.title, item.content, item.solution,
                            Jsonb(item.conflicts), embedding))
            existing[target_id] = {'id': target_id, 'kind': item.kind, 'title': item.title, 'revision': 1}
        else:
            # Merge and update both retain every existing citation; reviewed text
            # is the complete replacement, not an unreviewed concatenation.
            updates.append((item.kind, item.title, item.content, item.solution, Jsonb(item.conflicts),
                            embedding, target_id, course_id, group_id))
        for citation in item.citations + item.solution_citations:
            data = citation.model_dump(mode='json')
            fingerprint = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
            citation_rows.append((target_id, citation.source_id, course_id, group_id, citation.quote,
                                  Jsonb(citation.region), fingerprint))
    with conn.cursor() as cursor:
        cursor.executemany('''INSERT INTO knowledge_items
            (id,course_id,group_id,kind,title,content,solution,conflicts,embedding)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s::vector)''', creates)
        cursor.executemany('''UPDATE knowledge_items SET kind=%s,title=%s,content=%s,solution=%s,conflicts=%s,
            revision=revision+1,embedding=%s::vector WHERE id=%s AND course_id=%s AND group_id=%s''', updates)
        cursor.executemany('''INSERT INTO item_citations(item_id,source_id,course_id,group_id,quote,region,fingerprint)
            VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING''', citation_rows)
    existing_links = {(r['source_id'],r['target_id'],r['type']):r['citations'] for r in conn.execute(
        'SELECT source_id,target_id,type,citations FROM knowledge_links WHERE course_id=%s AND group_id=%s',
        (course_id,group_id)).fetchall()}
    for link in proposal.links:
        if link.rejected:
            continue
        source = id_map.get(link.source_id, link.source_id)
        target = id_map.get(link.target_id, link.target_id)
        if source == target:
            raise HTTPException(422, 'A merge would collapse a relationship into a self link; remove it first.')
        # Citation evidence is deduplicated when repeated source coverage enriches an edge.
        citations = existing_links.setdefault((source,target,link.type), [])
        for citation in link.citations:
            data = citation.model_dump(mode='json')
            if data not in citations:
                citations.append(data)
        link_rows.append((source, target, course_id, group_id, link.type, link.inferred, link.rationale, Jsonb(citations)))
    with conn.cursor() as cursor:
        cursor.executemany('''INSERT INTO knowledge_links
            (source_id,target_id,course_id,group_id,type,inferred,rationale,citations) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
            ON CONFLICT (source_id,target_id,type) DO UPDATE SET
            inferred=EXCLUDED.inferred,rationale=EXCLUDED.rationale,citations=EXCLUDED.citations''', link_rows)
    graph_revision = course['graph_revision'] + 1
    conn.execute('UPDATE courses SET graph_revision=%s WHERE id=%s', (graph_revision, course_id))
    conn.execute('''INSERT INTO publications(batch_id,course_id,group_id,graph_revision,actor_sub,proposal)
                    VALUES (%s,%s,%s,%s,%s,%s)''',
                 (batch_id, course_id, group_id, graph_revision, sub, Jsonb(batch['proposal'])))
    conn.execute("UPDATE proposal_batches SET status='published', published_by=%s,published_at=now() WHERE id=%s",
                 (sub, batch_id))
    return {'id': batch_id, 'status': 'published', 'graph_revision': graph_revision}
