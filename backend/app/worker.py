"""Scheduled durable PG dispatcher. Checkpoint every page and embedding, fence stale leases."""
import time
import logging
import re
from urllib.parse import unquote_plus
from uuid import UUID, uuid4, uuid5

from fastapi import HTTPException
from pydantic import ValidationError
from psycopg.types.json import Jsonb

from app.bedrock import Budget, LimitReached, embed
from app.db import connect
from app.schemas import Proposal, ResearchRequest
from app.services.generation import draft_references, generate_page
from app.services.ingestion import load_pdf, page_input
from app.services.publication import content_hash, normalized, validate_proposal
from app.services.queries import hybrid_search, vector_literal

LEASE_SECONDS = 300
MAX_ATTEMPTS = 3
PIPELINES = {'lecture': 'lecture', 'exercise': 'exercises-and-solutions', 'exam': 'exam'}


def failure_reason(exc):
    validation = exc if isinstance(exc, ValidationError) else exc.__cause__
    if isinstance(validation, ValidationError):
        first = validation.errors(include_input=False, include_url=False)[0]
        path = '_'.join(str(part) for part in first['loc'])
        return re.sub(r'[^A-Za-z0-9_]', '_',
                      f'{validation.title}_{path}_{first["type"]}')[:63]
    return type(exc).__name__


def material_pipelines(event):
    routed = []
    for record in event.get('Records', []):
        key = record.get('s3', {}).get('object', {}).get('key', '')
        parts = unquote_plus(key).split('/')
        if len(parts) == 4 and parts[0] == 'materials' and parts[2] in PIPELINES:
            pipeline = PIPELINES[parts[2]]
            logging.getLogger(__name__).info('Material pipeline selected: %s', pipeline)
            routed.append(pipeline)
    return routed


def claim(table):
    if table not in ('processing_jobs', 'research_jobs'):
        raise ValueError('Unknown job table.')
    key = 'material_id' if table == 'processing_jobs' else 'id'
    join = 'JOIN materials m ON m.id=j.material_id' if table == 'processing_jobs' else ''
    eligible = 'AND m.course_id IS NOT NULL AND m.deleted_at IS NULL' if table == 'processing_jobs' else ''
    with connect() as conn:
        conn.execute('DELETE FROM research_jobs WHERE expires_at<=now()')
        # A killed worker is retried after its lease; exhaustion remains visible.
        conn.execute(f'''UPDATE {table} SET status='failed',error='Worker retry limit reached.'
            WHERE status='processing' AND lease_until<now() AND attempts >= %s''', (MAX_ATTEMPTS,))
        row = conn.execute(f'''SELECT j.* FROM {table} j {join}
            WHERE j.attempts<%s AND j.available_at<=now()
              AND (j.status='queued' OR (j.status='processing' AND j.lease_until<now())) {eligible}
            ORDER BY j.available_at,j.{key} FOR UPDATE OF j SKIP LOCKED LIMIT 1''', (MAX_ATTEMPTS,)).fetchone()
        if not row:
            return None
        lease = uuid4()
        conn.execute(f'''UPDATE {table} SET status='processing',lease_id=%s,
            lease_until=now()+interval '300 seconds',attempts=attempts+1 WHERE {key}=%s''', (lease, row[key]))
        return {**row, 'lease_id': lease, 'attempts': row['attempts'] + 1}


def fence(conn, table, key, value, lease):
    row = conn.execute(f'SELECT * FROM {table} WHERE {key}=%s FOR UPDATE', (value,)).fetchone()
    if row['lease_id'] != lease or row['status'] != 'processing':
        raise LimitReached('Job lease no longer belongs to this worker.')
    return row


def release(table, job, failed=False, reason=None):
    key = 'material_id' if table == 'processing_jobs' else 'id'
    with connect() as conn:
        # Only the exception class and saved page number are exposed. Exception
        # messages can contain document text or model output and stay private.
        safe_reason = reason if isinstance(reason, str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9_]{0,63}', reason) else 'WorkerError'
        error = None
        if failed:
            if table == 'processing_jobs':
                current = conn.execute('SELECT next_page FROM processing_jobs WHERE material_id=%s', (job[key],)).fetchone()
                error = f'Page {current["next_page"]}: {safe_reason}. Retry from the saved checkpoint.' if current else 'Processing failed.'
            else:
                error = 'Research processing failed; retry is scheduled or available after the retry limit.'
        conn.execute(f'''UPDATE {table} SET status=CASE WHEN %s AND attempts>=3 THEN 'failed' ELSE 'queued' END,error=%s,lease_id=NULL,lease_until=NULL,
            available_at=now()+interval '30 seconds' WHERE {key}=%s AND lease_id=%s AND status='processing' ''',
            (failed, error, job[key], job['lease_id']))
        if table == 'research_jobs':
            conn.execute("UPDATE research_jobs SET request='{}' WHERE id=%s AND status='failed'", (job[key],))


def _coalesce_draft(existing, incoming):
    """Exact repeated concepts on later pages enrich one draft without task dedup."""
    remap = {}
    for item in incoming.items:
        duplicate = next((old for old in existing.items if old.action != 'reject' and old.kind != 'exercise'
                          and old.kind == item.kind
                          and ((old.target_id is not None and old.target_id == item.target_id) or
                               (old.target_id is None and item.target_id is None and normalized(old.content) == normalized(item.content)))), None)
        if duplicate:
            remap[item.id] = duplicate.id
            for citation in item.citations:
                if citation not in duplicate.citations:
                    duplicate.citations.append(citation)
            # Retain both independently supported passages when wording differs;
            # members can review a concise replacement before publication.
            if normalized(item.content) not in normalized(duplicate.content):
                combined = duplicate.content + '\n\n' + item.content
                if len(combined) > 12000:
                    existing.notices.append(f'Repeated item {duplicate.title} needs manual consolidation; content limit reached.')
                else:
                    duplicate.content = combined
            duplicate.conflicts.extend(c for c in item.conflicts if c not in duplicate.conflicts)
        else:
            existing.items.append(item)
    for link in incoming.links:
        link.source_id = remap.get(link.source_id, link.source_id)
        link.target_id = remap.get(link.target_id, link.target_id)
        if link.source_id != link.target_id:
            existing.links.append(link)
    existing.notices.extend(incoming.notices)
    return existing


def process_material(job, budget):
    material_id, lease = job['material_id'], job['lease_id']
    with connect() as conn:
        material = conn.execute('SELECT * FROM materials WHERE id=%s', (material_id,)).fetchone()
        group, course = material['group_id'], material['course_id']
        graph_revision = conn.execute('SELECT graph_revision FROM courses WHERE id=%s', (course,)).fetchone()['graph_revision']
        fence(conn, 'processing_jobs', 'material_id', material_id, lease)
        conn.execute('''INSERT INTO proposal_batches(id,material_id,course_id,group_id,base_graph_revision)
                        VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING''',
                     (material_id, material_id, course, group, graph_revision))
    document = None
    try:
        while budget.remaining() > 3:
            with connect() as conn:
                state = fence(conn, 'processing_jobs', 'material_id', material_id, lease)
                batch = conn.execute('SELECT * FROM proposal_batches WHERE material_id=%s', (material_id,)).fetchone()
                if batch['status'] != 'generating':
                    conn.execute("UPDATE processing_jobs SET status='succeeded',lease_id=NULL,lease_until=NULL WHERE material_id=%s",
                                 (material_id,))
                    return
                proposal = Proposal.model_validate(batch['proposal'])
                source = conn.execute('''SELECT id,text FROM source_chunks WHERE material_id=%s AND embedding IS NULL
                                         ORDER BY page LIMIT 1''', (material_id,)).fetchone()
                pending_item = next((i for i in proposal.items if i.action != 'reject' and not conn.execute(
                    'SELECT 1 FROM proposal_embeddings WHERE batch_id=%s AND item_id=%s AND content_hash=%s',
                    (batch['id'], i.id, content_hash(i))).fetchone()), None)
            if source:
                vector = embed(source['text'] or 'Unreadable or administrative PDF page.', budget)
                with connect() as conn:
                    fence(conn, 'processing_jobs', 'material_id', material_id, lease)
                    conn.execute('UPDATE source_chunks SET embedding=%s::vector WHERE id=%s',
                                 (vector_literal(vector), source['id']))
                    conn.execute('UPDATE processing_jobs SET attempts=0 WHERE material_id=%s', (material_id,))
                continue
            if pending_item:
                vector = embed(pending_item.title + '\n' + pending_item.content + '\n' + (pending_item.solution or ''), budget)
                with connect() as conn:
                    fence(conn, 'processing_jobs', 'material_id', material_id, lease)
                    conn.execute('''INSERT INTO proposal_embeddings VALUES (%s,%s,%s,%s::vector) ON CONFLICT DO NOTHING''',
                                 (batch['id'], pending_item.id, content_hash(pending_item), vector_literal(vector)))
                    conn.execute('UPDATE processing_jobs SET attempts=0 WHERE material_id=%s', (material_id,))
                continue
            if state['total_pages'] is not None and state['next_page'] > state['total_pages']:
                if batch['dedup_index'] < len(proposal.items):
                    from app.services.deduplication import compare
                    index = batch['dedup_index']
                    current = proposal.items[index]
                    with connect() as conn:
                        member = conn.execute('SELECT user_sub FROM study_group_members WHERE group_id=%s LIMIT 1', (group,)).fetchone()
                        vector_row = conn.execute('''SELECT embedding::text AS embedding FROM proposal_embeddings
                            WHERE batch_id=%s AND item_id=%s AND content_hash=%s''',
                            (batch['id'], current.id, content_hash(current))).fetchone()
                        import json
                        vector = json.loads(vector_row['embedding']) if vector_row else None
                        complete = compare(conn, group, course, member['user_sub'], batch, proposal, index, vector, budget)
                    with connect() as conn:
                        fence(conn, 'processing_jobs', 'material_id', material_id, lease)
                        validate_proposal(conn, group, course, complete, check_revisions=False)
                        conn.execute('UPDATE proposal_batches SET proposal=%s,dedup_index=%s WHERE id=%s',
                                     (Jsonb(complete.model_dump(mode='json')), index + 1, batch['id']))
                        conn.execute('UPDATE processing_jobs SET attempts=0 WHERE material_id=%s', (material_id,))
                    continue
                with connect() as conn:
                    fence(conn, 'processing_jobs', 'material_id', material_id, lease)
                    conn.execute("UPDATE proposal_batches SET status='review' WHERE id=%s", (batch['id'],))
                    conn.execute("""UPDATE processing_jobs SET status='succeeded',attempts=0,lease_id=NULL,lease_until=NULL,
                                     updated_at=now(),error=NULL WHERE material_id=%s""", (material_id,))
                return
            if document is None:
                document = load_pdf(material['object_key'])
            number = state['next_page']
            text, image = page_input(document, number)
            with connect() as conn:
                member = conn.execute('SELECT user_sub FROM study_group_members WHERE group_id=%s LIMIT 1', (group,)).fetchone()
            if not member:
                raise ValueError('Course has no members.')
            # Candidate discovery is source scoped; never uses web evidence.
            query = text[:1500] or material['filename']
            query_vector = embed(query, budget)
            candidates = hybrid_search(group, course, member['user_sub'], query,
                                       embedding=query_vector, limit=15, budget=budget)
            from app.services.queries import get_item
            with connect() as conn:
                candidates = [get_item(conn, group, course, candidate['id']) for candidate in candidates]
                references = draft_references(conn, batch['id'], proposal, query_vector)
            source_id = uuid5(material_id, f'page/{number}')
            generated, additions = generate_page(material_id, number, source_id, text, image, candidates, budget,
                source_labels={k:material[k] for k in ('origin','document_type','filename')},
                draft_references=references)
            with connect() as conn:
                fence(conn, 'processing_jobs', 'material_id', material_id, lease)
                batch = conn.execute('SELECT * FROM proposal_batches WHERE material_id=%s FOR UPDATE', (material_id,)).fetchone()
                # Save visual transcription beside native text to support scans and diagrams.
                combined_text = text + ('\n' + generated.transcription if generated.transcription else '')
                conn.execute('''INSERT INTO source_chunks(id,material_id,course_id,group_id,page,text,extraction,notices)
                                VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING''',
                             (source_id, material_id, course, group, number, combined_text,
                              'native' if text.strip() else 'visual', Jsonb(generated.notices)))
                complete = _coalesce_draft(Proposal.model_validate(batch['proposal']), additions)
                validate_proposal(conn, group, course, complete, check_revisions=False)
                conn.execute('UPDATE proposal_batches SET proposal=%s WHERE id=%s',
                             (Jsonb(complete.model_dump(mode='json')), batch['id']))
                conn.execute('''UPDATE processing_jobs SET next_page=%s,total_pages=%s,attempts=0,updated_at=now()
                                WHERE material_id=%s''', (number + 1, len(document), material_id))
    finally:
        if document is not None:
            document.close()
    raise LimitReached('Worker unit budget reached.')


def process_research(job):
    from app.services.research import research
    request = ResearchRequest.model_validate(job['request'])
    result = research(job['group_id'], job['course_id'], job['requester_sub'], request)
    with connect() as conn:
        fence(conn, 'research_jobs', 'id', job['id'], job['lease_id'])
        # Recheck membership in research(); no saved conversation history, only
        # the explicitly requested job's bounded request/result for polling.
        conn.execute("""UPDATE research_jobs SET status='succeeded',result=%s,request='{}',lease_id=NULL,lease_until=NULL,error=NULL
                         WHERE id=%s""", (Jsonb(result), job['id']))


def dispatch(context):
    remaining = min(240, (context.get_remaining_time_in_millis() / 1000 - 15) if context else 240)
    # Research jobs get one fair opportunity each tick; large PDFs remain resumable.
    with connect() as conn:
        oldest = conn.execute('''SELECT kind FROM (
            SELECT 'research_jobs' AS kind,available_at FROM research_jobs
             WHERE attempts<3 AND available_at<=now() AND (status='queued' OR (status='processing' AND lease_until<now()))
            UNION ALL
            SELECT 'processing_jobs',j.available_at FROM processing_jobs j JOIN materials m ON m.id=j.material_id
             WHERE m.course_id IS NOT NULL AND m.deleted_at IS NULL AND j.attempts<3 AND j.available_at<=now()
               AND (j.status='queued' OR (j.status='processing' AND j.lease_until<now()))
            ) eligible ORDER BY available_at,kind LIMIT 1''').fetchone()
    kind = oldest['kind'] if oldest else 'processing_jobs'
    job = claim(kind)
    if job and kind == 'research_jobs':
        try:
            process_research(job)
        except Exception:
            release('research_jobs', job, failed=True)
        return {'status': 'dispatched', 'kind': 'research'}
    if not job and kind == 'research_jobs':
        job = claim('processing_jobs')
    if not job:
        return {'status': 'idle'}
    try:
        process_material(job, Budget(seconds=remaining, calls=100, tokens=500000))
    except LimitReached:
        release('processing_jobs', job)
    except Exception as exc:
        release('processing_jobs', job, failed=True, reason=failure_reason(exc))
    return {'status': 'dispatched', 'kind': 'material'}


def handler(event, context):
    # Preserve the existing S3 category routing; DB leases and the scheduled
    # dispatcher remain authoritative if an object event precedes finalization.
    pipelines = material_pipelines(event) if 'Records' in event else None
    if pipelines == []:
        return {'status': 'ignored', 'pipelines': []}
    result = dispatch(context)
    if pipelines is not None:
        result['pipelines'] = pipelines
    return result
