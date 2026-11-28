import os
from unittest import TestCase,skipUnless
from unittest.mock import patch
from uuid import UUID

from app.bedrock import Budget
from app.schemas import Match,Proposal
from app.services.deduplication import compare
from app.services.publication import validate_proposal
from app.worker import _coalesce_draft
from tests.graph_support import GraphFixture,VECTOR


@skipUnless(os.getenv('TOBIISHI_TEST_DATABASE_URL'),'requires disposable pgvector PostgreSQL')
class DeduplicationTests(GraphFixture,TestCase):
    def test_earlier_draft_candidates_are_compared_by_content_and_citations_retained(self):
        first=self.proposed()
        second=self.proposed(title='Probability given evidence',content='The conditional likelihood uses P(A and B)/P(B).')
        proposal=self.save([first,second])
        with self.conn() as conn,patch('app.services.deduplication.hybrid_search',return_value=[]),\
             patch('app.services.deduplication.structured',return_value=Match(target_id=first['id'],reason='Same definition.')) as model:
            result=compare(conn,self.group,self.course,self.sub,{'id':self.batch},proposal,1,VECTOR,Budget())
        self.assertEqual(result.items[1].action,'reject')
        self.assertIn(second['content'],result.items[0].content)
        candidates=model.call_args.args[2]['candidates']
        self.assertEqual(str(candidates[0]['id']),first['id'])

    def test_equal_titles_with_distinct_claims_are_not_blindly_merged(self):
        first=Proposal.model_validate({'items':[self.proposed(content='Independent claim one.')]})
        second=Proposal.model_validate({'items':[self.proposed(content='Independent claim two.')]})
        self.assertEqual(len(_coalesce_draft(first,second).items),2)

    def test_generation_scope_validation_defers_stale_revision_until_review(self):
        original=self.proposed();self.save([original]);self.assertEqual(self.publish().status_code,200)
        update=self.proposed(action='merge',target_id=original['id'],expected_revision=1)
        proposal=Proposal.model_validate({'items':[update]})
        with self.conn() as conn:
            conn.execute('UPDATE knowledge_items SET revision=2 WHERE id=%s',(original['id'],))
            validate_proposal(conn,self.group,self.course,proposal,check_revisions=False)
            with self.assertRaises(Exception):validate_proposal(conn,self.group,self.course,proposal)

    def test_exercises_are_not_semantic_merge_candidates(self):
        first=self.proposed(kind='exercise',title='Task 1',content='Calculate A.')
        second=self.proposed(kind='exercise',title='Task 2',content='Calculate B.')
        proposal=self.save([first,second])
        with self.conn() as conn,patch('app.services.deduplication.structured') as model:
            result=compare(conn,self.group,self.course,self.sub,{'id':self.batch},proposal,1,VECTOR,Budget())
        model.assert_not_called()
        self.assertEqual(result.items[1].action,'create')
