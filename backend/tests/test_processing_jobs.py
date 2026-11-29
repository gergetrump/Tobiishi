import os
from io import BytesIO
from unittest import TestCase, skipUnless
from unittest.mock import Mock, patch
from uuid import UUID, uuid4

import pymupdf
from pydantic import ValidationError

from app.bedrock import Budget
from app.schemas import GeneratedPage, Proposal
from app.services.ingestion import page_input
from app.worker import claim, failure_reason, fence, process_material, release
from tests.graph_support import GraphFixture, VECTOR


def synthetic_pdf(scanned=False):
    document = pymupdf.open()
    page = document.new_page()
    page.insert_text((40,60),'Conditional probability P(A|B)=P(A and B)/P(B).')
    page.draw_rect((40,90,200,160))
    page.insert_text((55,120),'A -> B')
    if scanned:
        image = page.get_pixmap().tobytes('png')
        scanned_doc = pymupdf.open()
        scanned_doc.new_page().insert_image(page.rect,stream=image)
        document.close()
        document = scanned_doc
    data = document.tobytes()
    document.close()
    return data


class PDFInputTests(TestCase):
    def test_native_and_scan_pages_are_rendered_for_equations_diagrams(self):
        for scanned in (False,True):
            with pymupdf.open(stream=synthetic_pdf(scanned),filetype='pdf') as document:
                text,image = page_input(document,1)
                self.assertEqual(bool(text.strip()),not scanned)
                self.assertTrue(image.startswith(b'\x89PNG'))

    def test_validation_failure_reports_field_without_model_content(self):
        try:
            GeneratedPage.model_validate({'transcription': 'private course text',
                                          'classification': 'substantive',
                                          'items': [{'temp_id': 'item'}],
                                          'links': [], 'notices': []})
        except ValidationError as validation:
            try:
                raise ValueError('Model response included private course text') from validation
            except ValueError as wrapped:
                reason = failure_reason(wrapped)
        self.assertIn('items_0_', reason)
        self.assertNotIn('private', reason)
        self.assertRegex(reason, r'^[A-Za-z][A-Za-z0-9_]{0,63}$')


@skipUnless(os.getenv('TOBIISHI_TEST_DATABASE_URL'), 'requires disposable pgvector PostgreSQL')
class ProcessingTests(GraphFixture, TestCase):
    def queued(self):
        with self.conn() as conn:
            conn.execute("UPDATE processing_jobs SET status='failed' WHERE material_id<>%s AND status IN ('queued','processing')", (self.material,))
            conn.execute('DELETE FROM proposal_embeddings WHERE batch_id=%s',(self.batch,))
            conn.execute('DELETE FROM proposal_batches WHERE id=%s',(self.batch,))
            conn.execute('DELETE FROM source_chunks WHERE material_id=%s',(self.material,))
            conn.execute("UPDATE processing_jobs SET status='queued',next_page=1,total_pages=NULL,attempts=0 WHERE material_id=%s",(self.material,))

    def test_claim_excludes_unlabelled_legacy_jobs_and_fences_expired_worker(self):
        self.queued()
        first = claim('processing_jobs')
        self.assertEqual(first['material_id'],self.material)
        with self.conn() as conn:
            conn.execute("UPDATE processing_jobs SET lease_until=now()-interval '1 second' WHERE material_id=%s",(self.material,))
        second = claim('processing_jobs')
        self.assertNotEqual(first['lease_id'],second['lease_id'])
        with self.conn() as conn:
            with self.assertRaises(Exception):
                fence(conn,'processing_jobs','material_id',self.material,first['lease_id'])
        release('processing_jobs',second,failed=True)

    def test_pdf_checkpoint_embeddings_retry_and_no_duplicate_proposals(self):
        self.queued()
        def generation(material_id,number,source_id,text,image,candidates,budget):
            item = self.proposed(citations=[{'source_id':str(source_id),'quote':'P(A|B)=P(A and B)/P(B).'}])
            result = Mock(transcription=text,notices=[])
            return result,Proposal.model_validate({'items':[item]})
        document = lambda _:pymupdf.open(stream=synthetic_pdf(True),filetype='pdf')
        # A scan has no native text. Generation supplies source transcription.
        def scanned_generation(material_id,number,source_id,text,image,candidates,budget,**kwargs):
            result,proposal = generation(material_id,number,source_id,text,image,candidates,budget)
            result.transcription = 'Conditional probability P(A|B)=P(A and B)/P(B).'
            return result,proposal
        with patch('app.worker.load_pdf',side_effect=document),patch('app.worker.hybrid_search',return_value=[]),\
             patch('app.worker.generate_page',side_effect=scanned_generation) as generate,\
             patch('app.worker.embed',side_effect=[VECTOR, RuntimeError('transient')]):
            first = claim('processing_jobs')
            with self.assertRaises(RuntimeError):
                process_material(first,Budget(seconds=20,calls=50,tokens=100000))
            release('processing_jobs',first,failed=True,reason='RuntimeError')
            self.assertEqual(generate.call_count,1)
        with self.conn() as conn:
            error = conn.execute('SELECT error FROM processing_jobs WHERE material_id=%s',(self.material,)).fetchone()['error']
            self.assertEqual(error,'Page 2: RuntimeError. Retry from the saved checkpoint.')
            conn.execute('UPDATE processing_jobs SET available_at=now() WHERE material_id=%s',(self.material,))
        with patch('app.worker.load_pdf',side_effect=AssertionError('checkpoint should avoid PDF reload')),\
             patch('app.worker.embed',return_value=VECTOR),patch('app.services.deduplication.hybrid_search',return_value=[]):
            second = claim('processing_jobs')
            process_material(second,Budget(seconds=20,calls=50,tokens=100000))
        with self.conn() as conn:
            status = conn.execute('SELECT status,next_page FROM processing_jobs WHERE material_id=%s',(self.material,)).fetchone()
            self.assertEqual(status,{'status':'succeeded','next_page':2})
            self.assertEqual(conn.execute('SELECT count(*) AS n FROM source_chunks WHERE material_id=%s',(self.material,)).fetchone()['n'],1)
            proposal = conn.execute('SELECT status,proposal FROM proposal_batches WHERE material_id=%s',(self.material,)).fetchone()
            self.assertEqual(proposal['status'],'review')
            self.assertEqual(len(proposal['proposal']['items']),1)

    def test_first_upload_links_to_unpublished_items_from_earlier_pages(self):
        self.queued()
        texts = ['Conditional probability P(A|B)=P(A and B)/P(B).',
                 "Bayes' theorem uses conditional probability."]
        document = pymupdf.open()
        for text in texts:
            document.new_page().insert_text((40, 60), text)
        pdf = document.tobytes()
        document.close()
        earlier_id = None

        def generated(schema, instructions, payload, **kwargs):
            nonlocal earlier_id
            page = payload['page']
            citation = {'source_id': payload['source_id'], 'quote': texts[page-1]}
            if page == 1:
                self.assertEqual(payload['draft_references'], [])
                from uuid import uuid5
                earlier_id = uuid5(self.material, '1/probability')
                items = [{'temp_id': 'probability', 'kind': 'definition', 'title': 'Conditional probability',
                          'content': texts[0], 'citations': [citation]}]
                links = []
            else:
                self.assertIn(str(earlier_id), {str(row['id']) for row in payload['draft_references']})
                items = [{'temp_id': 'bayes', 'kind': 'theorem', 'title': "Bayes' theorem",
                          'content': texts[1], 'citations': [citation]}]
                links = [{'source': 'bayes', 'target': str(earlier_id), 'type': 'requires', 'inferred': True,
                          'rationale': 'The theorem uses the earlier definition.', 'citations': [citation]}]
            return GeneratedPage.model_validate({'transcription': texts[page-1], 'classification': 'substantive',
                                                  'items': items, 'links': links, 'notices': []})

        with patch('app.worker.load_pdf', side_effect=lambda _: pymupdf.open(stream=pdf, filetype='pdf')),\
             patch('app.worker.hybrid_search', return_value=[]), patch('app.worker.embed', return_value=VECTOR),\
             patch('app.services.generation.structured', side_effect=generated),\
             patch('app.services.deduplication.hybrid_search', return_value=[]):
            process_material(claim('processing_jobs'), Budget(seconds=20, calls=50, tokens=100000))
        response = self.client.post(f'{self.path}/batches/{self.material}/publish', json={'revision': 1})
        self.assertEqual(response.status_code, 200, response.text)
        with self.conn() as conn:
            link = conn.execute('SELECT target_id,type FROM knowledge_links WHERE course_id=%s',
                                (self.course,)).fetchone()
        self.assertEqual(link, {'target_id': earlier_id, 'type': 'requires'})

    def test_retry_limit_and_manual_retry(self):
        self.queued()
        for attempt in range(3):
            job = claim('processing_jobs')
            release('processing_jobs',job,failed=True)
            with self.conn() as conn:
                conn.execute('UPDATE processing_jobs SET available_at=now() WHERE material_id=%s',(self.material,))
        response = self.client.post(f'{self.path}/materials/{self.material}/retry')
        self.assertEqual(response.status_code,202,response.text)
        with self.conn() as conn:
            self.assertEqual(conn.execute('SELECT attempts FROM processing_jobs WHERE material_id=%s',(self.material,)).fetchone()['attempts'],0)

    def test_upload_checksum_idempotency_and_original_precondition(self):
        import base64,hashlib
        body={'document_type':'lecture','origin':'official','filename':'synthetic.pdf',
              'byte_size':4000000,'sha256':base64.b64encode(hashlib.sha256(b'synthetic').digest()).decode()}
        s3=Mock()
        s3.generate_presigned_url.return_value='https://synthetic.invalid/upload'
        key=str(uuid4())
        with patch('app.routes.course_materials.aws_client',return_value=s3):
            response=self.client.post(f'{self.path}/materials/uploads',json=body,headers={'Idempotency-Key':key})
            self.assertEqual(response.status_code,201,response.text)
            repeat=self.client.post(f'{self.path}/materials/uploads',json=body,headers={'Idempotency-Key':key})
            self.assertEqual(response.json()['id'],repeat.json()['id'])
            self.assertEqual(s3.generate_presigned_url.call_args.kwargs['Params']['IfNoneMatch'],'*')
            s3.head_object.return_value={'ContentLength':body['byte_size'],'ChecksumSHA256':body['sha256']}
            complete=f"{self.path}/materials/{response.json()['id']}/complete"
            self.assertEqual(self.client.post(complete).json()['status'],'queued')
            self.assertEqual(self.client.post(complete).json()['status'],'queued')
            body['origin']='supplementary'
            self.assertEqual(self.client.post(f'{self.path}/materials/uploads',json=body,headers={'Idempotency-Key':key}).status_code,409)

    def test_group_explorer_upload_can_be_assigned_and_its_source_is_retained(self):
        import base64, hashlib
        pdf = synthetic_pdf()
        group_path = f'/api/groups/{self.group}/materials'
        s3 = Mock()
        s3.generate_presigned_post.return_value = {'url': 'https://synthetic.invalid/upload', 'fields': {}}
        s3.head_object.return_value = {'ContentLength': len(pdf), 'ETag': 'synthetic-etag'}
        s3.get_object.return_value = {'Body': BytesIO(b'%PDF-')}
        s3.copy_object.return_value = {'CopyObjectResult': {
            'ChecksumSHA256': base64.b64encode(hashlib.sha256(pdf).digest()).decode()}}
        with patch('app.routes.material_uploads.aws_client', return_value=s3):
            started = self.client.post(group_path+'/uploads', json={
                'request_id': str(uuid4()), 'filename': 'Lecture.pdf', 'kind': 'lecture', 'size_bytes': len(pdf)})
            self.assertEqual(started.status_code, 200, started.text)
            material_id = started.json()['id']
            completed = self.client.post(f'{group_path}/uploads/{material_id}/complete')
            self.assertEqual(completed.status_code, 200, completed.text)
        assigned = self.client.post(f'{self.path}/materials/{material_id}/assign', json={
            'filename': 'Lecture.pdf', 'document_type': 'lecture', 'origin': 'official'})
        self.assertEqual(assigned.status_code, 202, assigned.text)
        with self.conn() as conn:
            row = conn.execute('SELECT course_id,document_type,origin FROM materials WHERE id=%s',
                               (material_id,)).fetchone()
        self.assertEqual(row, {'course_id': UUID(self.course), 'document_type': 'lecture', 'origin': 'official'})
        with patch('app.routes.materials.aws_client') as service:
            deleted = self.client.delete(f'{group_path}/{material_id}')
            self.assertEqual(deleted.status_code, 409, deleted.text)
            service.assert_not_called()

    def test_deleted_explorer_material_cannot_be_assigned_to_the_graph(self):
        path = f'/api/groups/{self.group}/materials'
        with patch('app.routes.materials.aws_client', return_value=Mock()):
            response = self.client.post(path, content=b'%PDF-1.7 synthetic', headers={
                'Idempotency-Key': str(uuid4()), 'Content-Type': 'application/pdf'})
            self.assertEqual(response.status_code, 201, response.text)
            material_id = response.json()['id']
            self.assertEqual(self.client.delete(f'{path}/{material_id}').status_code, 204)
        response = self.client.post(f'{self.path}/materials/{material_id}/assign', json={
            'filename': 'Deleted.pdf', 'document_type': 'lecture', 'origin': 'official'})
        self.assertEqual(response.status_code, 404, response.text)
