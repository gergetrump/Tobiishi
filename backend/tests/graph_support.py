import os
from pathlib import Path
from uuid import uuid4
from unittest.mock import patch

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from fastapi.testclient import TestClient

from app.auth import access_claims
from app.main import app
from app.schemas import Proposal
from app.services.publication import content_hash
from app.services.queries import vector_literal

VECTOR = [1.0] + [0.0] * 1023


def bootstrap():
    url = os.environ['TOBIISHI_TEST_DATABASE_URL']
    with psycopg.connect(url) as conn:
        if conn.execute('SELECT current_database()').fetchone()[0] != 'tobiishi_test':
            raise RuntimeError('Use a disposable database named tobiishi_test.')
        conn.execute("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='tobiishi_app') THEN CREATE ROLE tobiishi_app; END IF; END $$")
        conn.execute('CREATE TABLE IF NOT EXISTS schema_revisions(revision integer PRIMARY KEY)')
        current = conn.execute('SELECT COALESCE(max(revision),0) FROM schema_revisions').fetchone()[0]
        for script in sorted(Path(__file__).parents[1].joinpath('app/sql').glob('*.sql')):
            if int(script.name.split('_')[0]) > current:
                conn.execute(script.read_text())
    return url


class GraphFixture:
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {'DATABASE_URL': bootstrap(), 'MATERIALS_BUCKET': 'synthetic',
                                         'BEDROCK_MODEL_ID': 'synthetic-model', 'EMBEDDING_MODEL_ID': 'synthetic-embedding'})
        cls.env.start()
        cls.addClassCleanup(cls.env.stop)

    def setUp(self):
        self.sub = str(uuid4())
        app.dependency_overrides[access_claims] = lambda: {'sub': self.sub}
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.group = self.client.post('/api/groups', json={'name': 'Synthetic knowledge group'}).json()['id']
        self.course = self.client.post(f'/api/groups/{self.group}/courses', json={'name': 'Synthetic course'}).json()['id']
        self.path = f'/api/groups/{self.group}/courses/{self.course}'
        self.material, self.source, self.batch = uuid4(), uuid4(), uuid4()
        with self.conn() as conn:
            conn.execute('''INSERT INTO materials(id,group_id,uploader_sub,object_key,sha256,course_id,origin)
                            VALUES (%s,%s,%s,%s,'checksum',%s,'official')''',
                         (self.material,self.group,self.sub,'synthetic/'+str(self.material),self.course))
            conn.execute("INSERT INTO processing_jobs(material_id,status,total_pages,next_page) VALUES (%s,'succeeded',1,2)",
                         (self.material,))
            conn.execute('''INSERT INTO source_chunks(id,material_id,course_id,group_id,page,text,extraction,embedding)
                VALUES (%s,%s,%s,%s,1,%s,'native',%s::vector)''',
                (self.source,self.material,self.course,self.group,'Conditional probability P(A|B)=P(A and B)/P(B). Task 1: calculate P(A). Official solution: 0.5.',vector_literal(VECTOR)))
            conn.execute("""INSERT INTO proposal_batches(id,material_id,course_id,group_id,status,base_graph_revision)
                            VALUES (%s,%s,%s,%s,'review',0)""", (self.batch,self.material,self.course,self.group))

    def conn(self):
        return psycopg.connect(os.environ['DATABASE_URL'], row_factory=dict_row)

    def proposed(self, **changes):
        item = {'id': str(uuid4()), 'kind':'definition','title':'Conditional probability',
                'content':'Conditional probability P(A|B)=P(A and B)/P(B).',
                'citations':[{'source_id':str(self.source),'quote':'P(A|B)=P(A and B)/P(B).'}]}
        item.update(changes)
        return item

    def save(self, items=None, links=None, revision=1, base=0):
        proposal = Proposal.model_validate({'items':items or [],'links':links or [],'notices':[]})
        with self.conn() as conn:
            conn.execute("UPDATE proposal_batches SET proposal=%s,status='review',revision=%s,base_graph_revision=%s WHERE id=%s",
                         (Jsonb(proposal.model_dump(mode='json')),revision,base,self.batch))
            for item in proposal.items:
                conn.execute('INSERT INTO proposal_embeddings VALUES (%s,%s,%s,%s::vector) ON CONFLICT DO NOTHING',
                             (self.batch,item.id,content_hash(item),vector_literal(VECTOR)))
        return proposal

    def publish(self, revision=1):
        return self.client.post(f'{self.path}/batches/{self.batch}/publish',json={'revision':revision})
