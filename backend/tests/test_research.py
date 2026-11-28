import os
from unittest import TestCase,skipUnless
from unittest.mock import patch
from uuid import UUID,uuid4

from app.bedrock import LimitReached
from app.schemas import Answer,Plan,ResearchRequest
from app.services.research import research
from tests.graph_support import GraphFixture,VECTOR


@skipUnless(os.getenv('TOBIISHI_TEST_DATABASE_URL'),'requires disposable pgvector PostgreSQL')
class ResearchTests(GraphFixture,TestCase):
    def test_deep_adaptive_graph_traversal_and_no_web_when_supported(self):
        items=[self.proposed(title=f'Method {n}',content=f'Course method stage {n}.') for n in range(5)]
        links=[{'source_id':items[n]['id'],'target_id':items[n+1]['id'],'type':'requires','inferred':True,
                'rationale':'Needs next definition.','citations':items[n]['citations']} for n in range(4)]
        self.save(items,links)
        self.assertEqual(self.publish().status_code,200)
        def model(schema,prompt,payload,**kwargs):
            if schema is Plan:
                neighbors=payload['allowed_neighbors']
                return Plan(sufficient=len(payload['evidence'])==5,follow_ids=[n['id'] for n in neighbors],missing=[])
            return Answer(parts=[{'text':'The method follows five course stages.','evidence_ids':[items[-1]['id']], 'derived':True}],unresolved=[])
        with patch('app.services.research.embed',return_value=VECTOR),\
             patch('app.services.research.hybrid_search',return_value=[{'id':UUID(items[0]['id'])}]),\
             patch('app.services.research.structured',side_effect=model),patch('app.services.research.web_search') as web:
            result=research(self.group,self.course,self.sub,ResearchRequest(question='How does the method work?'))
        self.assertEqual(result['usage']['hops'],4)
        self.assertEqual(result['usage']['items'],5)
        self.assertTrue(result['parts'][0]['derived'])
        web.assert_not_called()

    def test_source_then_web_fallback_retains_evidence_after_long_graph_seeds(self):
        items=[self.proposed(title=f'Long concept {n}',content='Substantive course evidence. '*300) for n in range(5)]
        self.save(items)
        self.assertEqual(self.publish().status_code,200)
        calls=[]
        def search(*args,**kwargs):
            if kwargs.get('sources'):
                calls.append('source')
                return [{'id':self.source,'text':'Original uploaded missing method.','origin':'official','page':1}]
            return [{'id':UUID(i['id'])} for i in items]
        def model(schema,prompt,payload,**kwargs):
            if schema is Plan:return Plan(sufficient=False,follow_ids=[],missing=['External evidence needed'])
            keys=[e['id'] for e in payload['evidence']]
            self.assertTrue(any(k.startswith('source:') for k in keys))
            self.assertTrue(any(k.startswith('external:') for k in keys))
            return Answer(parts=[{'text':'Supported external method.','evidence_ids':['external:1']}],unresolved=[])
        def web(*args):
            calls.append('web')
            return [{'text':'External method.','url':'https://example.invalid/method','origin':'external'}]
        with patch('app.services.research.embed',return_value=VECTOR),\
             patch('app.services.research.hybrid_search',side_effect=search),\
             patch('app.services.research.structured',side_effect=model),patch('app.services.research.web_search',side_effect=web):
            result=research(self.group,self.course,self.sub,ResearchRequest(question='Missing method?'))
        self.assertEqual(calls,['source','web'])
        self.assertEqual(result['parts'][0]['evidence_ids'],['external:1'])

    def test_unknown_answer_citations_are_withheld_and_budget_returns_supported_partial(self):
        item=self.proposed()
        self.save([item]);self.assertEqual(self.publish().status_code,200)
        def model(schema,prompt,payload,**kwargs):
            if schema is Plan:return Plan(sufficient=True,follow_ids=[],missing=[])
            return Answer(parts=[{'text':'Invented answer','evidence_ids':['invented-id']}],unresolved=[])
        with patch('app.services.research.embed',return_value=VECTOR),\
             patch('app.services.research.hybrid_search',return_value=[{'id':UUID(item['id'])}]),\
             patch('app.services.research.structured',side_effect=model):
            result=research(self.group,self.course,self.sub,ResearchRequest(question='Probability?'))
        self.assertFalse(result['parts']);self.assertTrue(result['partial'])
        with patch('app.services.research.embed',return_value=VECTOR),\
             patch('app.services.research.hybrid_search',return_value=[{'id':UUID(item['id'])}]),\
             patch('app.services.research.structured',side_effect=LimitReached):
            result=research(self.group,self.course,self.sub,ResearchRequest(question='Probability?'))
        self.assertEqual(result['parts'][0]['evidence_ids'],[item['id']])
        self.assertTrue(result['unresolved'])
        self.assertIn('remaining course material was not fully assessed',' '.join(result['notices']))

    def test_research_jobs_are_private_idempotent_and_long_sync_rejected(self):
        key=str(uuid4());body={'question':'What is probability?','max_seconds':60}
        response=self.client.post(self.path+'/chat/jobs',json=body,headers={'Idempotency-Key':key})
        self.assertEqual(response.status_code,202,response.text)
        second=self.client.post(self.path+'/chat/jobs',json=body,headers={'Idempotency-Key':key})
        self.assertEqual(response.json(),second.json())
        self.assertEqual(self.client.post(self.path+'/chat/research',json=body).status_code,422)
        body['question']='Different question'
        self.assertEqual(self.client.post(self.path+'/chat/jobs',json=body,headers={'Idempotency-Key':key}).status_code,409)
        member=str(uuid4())
        with self.conn() as conn:conn.execute('INSERT INTO study_group_members VALUES (%s,%s)',(self.group,member))
        self.sub=member
        self.assertEqual(self.client.get(self.path+'/chat/jobs/'+response.json()['id']).status_code,404)

    def test_transient_job_clears_context_and_expires(self):
        from app.worker import process_research
        from psycopg.types.json import Jsonb
        body={'question':'Probability?','recent_context':[{'role':'user','content':'Synthetic previous question'}]}
        response=self.client.post(self.path+'/chat/jobs',json=body,headers={'Idempotency-Key':str(uuid4())})
        job_id=response.json()['id'];lease=uuid4()
        with self.conn() as conn:
            conn.execute("UPDATE research_jobs SET status='processing',lease_id=%s WHERE id=%s",(lease,job_id))
            job=conn.execute('SELECT * FROM research_jobs WHERE id=%s',(job_id,)).fetchone()
        with patch('app.services.research.research',return_value={'parts':[],'unresolved':['No evidence']}):
            process_research(job)
        with self.conn() as conn:
            self.assertEqual(conn.execute('SELECT request FROM research_jobs WHERE id=%s',(job_id,)).fetchone()['request'],{})
            conn.execute("UPDATE research_jobs SET expires_at=now()-interval '1 second' WHERE id=%s",(job_id,))
        self.assertEqual(self.client.get(self.path+'/chat/jobs/'+job_id).status_code,404)
