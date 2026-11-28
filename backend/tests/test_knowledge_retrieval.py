import os
from unittest import TestCase,skipUnless
from unittest.mock import patch
from uuid import uuid4

from app.services.queries import hybrid_search,neighbors
from tests.graph_support import GraphFixture,VECTOR


@skipUnless(os.getenv('TOBIISHI_TEST_DATABASE_URL'),'requires disposable pgvector PostgreSQL')
class RetrievalTests(GraphFixture,TestCase):
    def test_published_graph_is_course_scoped_and_excludes_unreviewed_items(self):
        first = self.proposed(title='Conditional probability')
        second = self.proposed(title='Bayes theorem', kind='theorem')
        links = [{'source_id':second['id'],'target_id':first['id'],'type':'requires',
                  'inferred':True,'rationale':'Uses conditional probability.',
                  'citations':first['citations']}]
        self.save([first, second], links)
        self.assertEqual(self.client.get(f'{self.path}/knowledge/graph').json()['nodes'], [])
        self.assertEqual(self.publish().status_code, 200)
        response = self.client.get(f'{self.path}/knowledge/graph')
        self.assertEqual(response.status_code, 200)
        graph = response.json()
        self.assertEqual(graph['revision'], 1)
        self.assertEqual({item['id'] for item in graph['nodes']}, {first['id'], second['id']})
        self.assertEqual(graph['links'][0]['source_id'], second['id'])
        self.assertEqual(graph['links'][0]['target_id'], first['id'])
        self.assertEqual(graph['links'][0]['type'], 'requires')
        self.assertFalse(graph['truncated'])
        self.sub = str(uuid4())
        self.assertEqual(self.client.get(f'{self.path}/knowledge/graph').status_code, 404)

    def test_keyword_and_semantic_candidates_are_merged_and_scoped(self):
        first=self.proposed(title='Rare keyword axiom',content='Rare keyword axiom.')
        second=self.proposed(title='Disease likelihood',content='Conditional probability supports medical testing.')
        self.save([first,second])
        self.assertEqual(self.publish().status_code,200)
        result=hybrid_search(self.group,self.course,self.sub,'Rare keyword',VECTOR,limit=10)
        self.assertEqual(result[0]['id'],__import__('uuid').UUID(first['id']))
        self.assertEqual(len({r['id'] for r in result}),2)
        self.assertEqual(len(result),2)
        with self.assertRaises(Exception):
            hybrid_search(self.group,self.course,str(uuid4()),'Rare keyword',VECTOR)
        result=hybrid_search(self.group,self.course,self.sub,'P(A|B)',VECTOR,sources=True)
        self.assertEqual(result[0]['origin'],'official')
        self.assertEqual(result[0]['page'],1)

    def test_typed_incoming_and_outgoing_links_use_stable_ids(self):
        first,second=self.proposed(),self.proposed(title='Bayes theorem')
        links=[{'source_id':second['id'],'target_id':first['id'],'type':'requires','inferred':True,
                'rationale':'Uses conditional probability.','citations':first['citations']}]
        self.save([first,second],links)
        self.assertEqual(self.publish().status_code,200)
        with self.conn() as conn:
            result=neighbors(conn,self.group,self.course,first['id'],'requires','incoming')
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]['source_title'],'Bayes theorem')
        self.sub=str(uuid4())
        self.assertEqual(self.client.get(f"{self.path}/knowledge/{first['id']}").status_code,404)
        self.assertEqual(self.client.get(f'{self.path}/sources/{self.source}').status_code,404)

    def test_one_new_course_per_group(self):
        response=self.client.post(f'/api/groups/{self.group}/courses',json={'name':'Second'})
        self.assertEqual(response.status_code,409)
