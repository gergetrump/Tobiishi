"""Published graph/source reads. Every entry point is course scoped."""
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID

from fastapi import HTTPException

from app.bedrock import Budget, LimitReached, embed
from app.db import connect
from app.routes.groups import require_member


def require_course(conn, group_id, course_id, sub):
    conn.execute("SET LOCAL statement_timeout='4000ms'")
    require_member(conn, group_id, sub)
    row = conn.execute('SELECT id, graph_revision FROM courses WHERE id=%s AND group_id=%s',
                       (course_id, group_id)).fetchone()
    if not row:
        raise HTTPException(404, 'Course not found.')
    return row


def vector_literal(values):
    import math
    if len(values) != 1024 or not all(math.isfinite(v) for v in values) or not any(values):
        raise ValueError('Invalid embedding vector.')
    return '[' + ','.join(str(float(v)) for v in values) + ']'


def get_source(conn, group_id, course_id, source_id):
    row = conn.execute('''SELECT s.id, s.material_id, s.page, s.text, s.extraction, s.notices,
                            m.filename, m.document_type, m.origin
                         FROM source_chunks s JOIN materials m ON m.id=s.material_id
                         WHERE s.id=%s AND s.group_id=%s AND s.course_id=%s''',
                       (source_id, group_id, course_id)).fetchone()
    if not row:
        raise HTTPException(404, 'Source passage not found.')
    return row


def neighbors(conn, group_id, course_id, item_id, link_type=None, direction='both', limit=20):
    # Typed direct lookup uses relationship indexes; no semantic lookup of IDs.
    return conn.execute('''SELECT l.*, i.title AS source_title, t.title AS target_title
        FROM knowledge_links l JOIN knowledge_items i ON i.id=l.source_id
        JOIN knowledge_items t ON t.id=l.target_id
        WHERE l.group_id=%s AND l.course_id=%s AND (%s::text IS NULL OR l.type=%s)
          AND ((%s IN ('both','outgoing') AND l.source_id=%s)
            OR (%s IN ('both','incoming') AND l.target_id=%s))
        ORDER BY CASE l.type WHEN 'requires' THEN 0 ELSE 1 END, l.source_id, l.target_id LIMIT %s''',
        (group_id, course_id, link_type, link_type, direction, item_id, direction, item_id, limit)).fetchall()


def get_item(conn, group_id, course_id, item_id):
    row = conn.execute('''SELECT id, kind, title, content, solution, conflicts, revision FROM knowledge_items
                         WHERE id=%s AND group_id=%s AND course_id=%s''',
                       (item_id, group_id, course_id)).fetchone()
    if not row:
        raise HTTPException(404, 'Knowledge item not found.')
    row['citations'] = conn.execute('''SELECT c.source_id, c.quote, c.region, s.page, s.material_id,
                                       m.filename, m.origin, m.document_type
        FROM item_citations c JOIN source_chunks s ON s.id=c.source_id JOIN materials m ON m.id=s.material_id
        WHERE c.item_id=%s AND c.group_id=%s AND c.course_id=%s
        ORDER BY CASE m.origin WHEN 'official' THEN 0 ELSE 1 END, s.material_id, s.page''',
        (item_id, group_id, course_id)).fetchall()
    links = neighbors(conn, group_id, course_id, item_id, limit=81)
    row['links'] = links[:80]
    row['links_truncated'] = len(links)>80
    return row


def graph_snapshot(conn, group_id, course_id, limit=150):
    """Return a bounded view of published items and links in one course."""
    nodes = conn.execute('''SELECT id, kind, title FROM knowledge_items
        WHERE group_id=%s AND course_id=%s ORDER BY title, id LIMIT %s''',
        (group_id, course_id, limit + 1)).fetchall()
    truncated = len(nodes) > limit
    nodes = nodes[:limit]
    if not nodes:
        return {'nodes': [], 'links': [], 'truncated': False, 'links_truncated': False}
    ids = [node['id'] for node in nodes]
    links = conn.execute('''SELECT source_id, target_id, type, inferred FROM knowledge_links
        WHERE group_id=%s AND course_id=%s AND source_id=ANY(%s::uuid[])
          AND target_id=ANY(%s::uuid[])
        ORDER BY source_id, target_id, type LIMIT 1001''',
        (group_id, course_id, ids, ids)).fetchall()
    return {'nodes': nodes, 'links': links[:1000], 'truncated': truncated,
            'links_truncated': len(links) > 1000}


def _deadline(conn, budget):
    if budget:
        if budget.remaining()<.5:
            raise LimitReached('Retrieval time budget reached.')
        conn.execute("SELECT set_config('statement_timeout', %s, true)",
                     (str(max(1,min(4000,int(budget.remaining()*1000)))),))


def _candidates(group_id, course_id, sub, query, vector, limit, sources, semantic, budget):
    with connect() as conn:
        conn.execute("SET LOCAL statement_timeout='4000ms'")
        require_course(conn, group_id, course_id, sub)
        _deadline(conn,budget)
        # Only fixed, internal SQL identifiers are selected here.
        table = 'source_chunks' if sources else 'knowledge_items'
        fields = 'id, text AS content, page, material_id' if sources else 'id, title, content, kind, revision'
        scope = (group_id, course_id)
        if semantic:
            return conn.execute(f'''SELECT {fields} FROM {table} WHERE group_id=%s AND course_id=%s
                AND embedding IS NOT NULL ORDER BY embedding <=> %s::vector, id LIMIT %s''',
                (*scope, vector_literal(vector), limit)).fetchall()
        return conn.execute(f'''SELECT {fields} FROM {table} WHERE group_id=%s AND course_id=%s
            AND search @@ websearch_to_tsquery('simple', %s)
            ORDER BY ts_rank_cd(search, websearch_to_tsquery('simple', %s)) DESC, id LIMIT %s''',
            (*scope, query, query, limit)).fetchall()


def hybrid_search(group_id, course_id, sub, query, embedding=None, limit=10, sources=False, budget=None):
    budget = budget or Budget(seconds=15,calls=1,tokens=16000)
    with connect() as conn:
        _deadline(conn,budget)
        require_course(conn, group_id, course_id, sub)
    embedding = embedding if embedding is not None else embed(query, budget)
    limit = max(1, min(limit, 40))
    # Separate candidates and connections; semantic results cannot suppress keyword hits.
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(_candidates, group_id, course_id, sub, query, embedding, limit * 2, sources, mode, budget)
                   for mode in (False, True)]
        rankings = [f.result() for f in futures]
    merged = {}
    for rows in rankings:
        for rank, row in enumerate(rows, 1):
            key = row['id']
            entry = merged.setdefault(key, {**row, 'score': 0.0})
            entry['score'] += 1.0 / (60 + rank)
    result = sorted(merged.values(), key=lambda r: (-r['score'], str(r['id'])))[:limit]
    if sources:
        with connect() as conn:
            require_course(conn, group_id, course_id, sub)
            _deadline(conn,budget)
            rows = conn.execute('''SELECT s.id,s.material_id,s.page,s.text,s.extraction,s.notices,
                                   m.filename,m.document_type,m.origin FROM source_chunks s
                JOIN materials m ON m.id=s.material_id WHERE s.group_id=%s AND s.course_id=%s AND s.id=ANY(%s)''',
                (group_id,course_id,[r['id'] for r in result])).fetchall()
            hydrated = {r['id']:r for r in rows}
            result = [{**hydrated[r['id']], 'score':r['score']} for r in result if r['id'] in hydrated]
    return result
