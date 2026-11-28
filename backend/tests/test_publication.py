import os
from unittest import TestCase, skipUnless
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor

from app.schemas import Proposal
from app.services.publication import publish, validate_proposal
from tests.graph_support import GraphFixture


@skipUnless(os.getenv('TOBIISHI_TEST_DATABASE_URL'), 'requires disposable pgvector PostgreSQL')
class PublicationTests(GraphFixture, TestCase):
    def test_member_can_publish_and_replay_without_duplicate_items_or_citations(self):
        item = self.proposed()
        self.save([item])
        member = str(uuid4())
        with self.conn() as conn:
            conn.execute('INSERT INTO study_group_members VALUES (%s,%s)',(self.group,member))
        self.sub = member
        first = self.publish()
        self.assertEqual(first.status_code,200,first.text)
        self.assertEqual(self.publish().json(),first.json())
        result = self.client.get(f"{self.path}/knowledge/{item['id']}")
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json()['citations'][0]['origin'],'official')
        with self.conn() as conn:
            self.assertEqual(conn.execute('SELECT count(*) AS n FROM publications WHERE batch_id=%s',(self.batch,)).fetchone()['n'],1)
        self.sub = str(uuid4())
        self.assertEqual(self.publish().status_code,404)

    def test_atomic_rollback_on_unresolved_relationship_and_unpublished_visibility(self):
        item = self.proposed()
        self.save([item],[{'source_id':item['id'],'target_id':str(uuid4()),'type':'requires','inferred':True,
                          'rationale':'Requires a definition.','citations':item['citations']}])
        self.assertEqual(self.client.get(f"{self.path}/knowledge/{item['id']}").status_code,404)
        self.assertEqual(self.publish().status_code,422)
        with self.conn() as conn:
            self.assertEqual(conn.execute('SELECT count(*) AS n FROM knowledge_items WHERE course_id=%s',(self.course,)).fetchone()['n'],0)
            self.assertEqual(conn.execute('SELECT graph_revision FROM courses WHERE id=%s',(self.course,)).fetchone()['graph_revision'],0)

    def test_stale_revision_and_graph_revision_fail(self):
        self.save([self.proposed()])
        self.assertEqual(self.publish(2).status_code,409)
        with self.conn() as conn:
            conn.execute('UPDATE courses SET graph_revision=1 WHERE id=%s',(self.course,))
        self.assertEqual(self.publish().status_code,409)

    def test_concurrent_publication_has_one_graph_revision(self):
        self.save([self.proposed()])
        def run():
            with self.conn() as conn:
                return publish(conn,self.group,self.course,self.batch,self.sub,1)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _:run(),range(2)))
        self.assertEqual(results[0],results[1])
        with self.conn() as conn:
            self.assertEqual(conn.execute('SELECT graph_revision FROM courses WHERE id=%s',(self.course,)).fetchone()['graph_revision'],1)

    def test_cross_course_source_and_invented_quote_rejected(self):
        for citation in ({'source_id':str(uuid4()),'quote':'invented'},
                         {'source_id':str(self.source),'quote':'invented statement'}):
            self.save([self.proposed(citations=[citation])])
            self.assertEqual(self.publish().status_code,422)

    def test_same_page_tasks_cannot_be_merged(self):
        original = self.proposed(kind='exercise',title='Task 1',content='Task 1: calculate P(A).')
        self.save([original])
        self.assertEqual(self.publish().status_code,200)
        changed = self.proposed(kind='exercise',title='Task 2',content='Task 2: calculate P(B).',
                                action='merge',target_id=original['id'],expected_revision=1)
        self.save([changed],revision=2,base=1)
        self.assertEqual(self.publish(2).status_code,422)

    def test_multiple_updates_to_one_target_require_consolidation(self):
        original = self.proposed()
        self.save([original])
        self.assertEqual(self.publish().status_code,200)
        updates = [self.proposed(action='merge',target_id=original['id'],expected_revision=1) for _ in range(2)]
        proposal = Proposal.model_validate({'items':updates})
        with self.conn() as conn:
            with self.assertRaisesRegex(Exception,'Consolidate'):
                validate_proposal(conn,self.group,self.course,proposal)

    def test_source_solution_and_citation_dedup(self):
        item = self.proposed(kind='exercise',title='Task 1',content='Task 1: calculate P(A).',solution='0.5.',
                             solution_citations=[{'source_id':str(self.source),'quote':'Official solution: 0.5.'}])
        self.save([item])
        self.assertEqual(self.publish().status_code,200)
        self.assertEqual(self.client.get(f"{self.path}/knowledge/{item['id']}").json()['solution'],'0.5.')

    def test_member_edit_requires_revision_and_triggers_reindex(self):
        item = self.proposed()
        self.save([item])
        item['title'] = 'Edited conditional probability'
        body = {'revision':1,'base_graph_revision':0,'proposal':{'items':[item],'links':[],'notices':[]}}
        response = self.client.put(f'{self.path}/batches/{self.batch}',json=body)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(self.publish(2).status_code,409)
        self.assertEqual(self.client.put(f'{self.path}/batches/{self.batch}',json=body).status_code,409)

    def test_application_role_can_publish(self):
        self.save([self.proposed()])
        with self.conn() as conn:
            conn.execute('SET ROLE tobiishi_app')
            self.assertEqual(publish(conn,self.group,self.course,self.batch,self.sub,1)['status'],'published')
